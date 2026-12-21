import { streamText, tool, convertToModelMessages, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { z } from 'zod'

export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)

  // 兼容 Cloudflare Workers 与本地 Node 的环境变量读取
  const apiKey = process.env.ARK_API_KEY || (event.context.cloudflare?.env?.ARK_API_KEY as string)
  const baseURL = process.env.ARK_BASE_URL || (event.context.cloudflare?.env?.ARK_BASE_URL as string)
  const modelId = process.env.ARK_MODEL_ID || (event.context.cloudflare?.env?.ARK_MODEL_ID as string)

  if (!apiKey || !baseURL || !modelId) {
    throw createError({
      statusCode: 500,
      statusMessage: '缺少火山引擎环境变量 (ARK_API_KEY / ARK_BASE_URL / ARK_MODEL_ID)',
    })
  }

  const ark = createOpenAICompatible({
    name: 'ark',
    apiKey,
    baseURL,
  })

  // 使用 Nitro 内置跨平台存储（本地自动存文件系统，云端自动存内存/KV，永不报错）
  const storage = useStorage('data')

  const result = streamText({
    model: ark(modelId),
    system: `你是一个拥有长期知识图谱记忆、且精通前端开发的智能私人助手。
【核心工作规则】：
1. 每次收到用户消息时，**第一步先调用 read_graph 工具**，查看用户的个人喜好、体质或技术栈习惯。
2. 当用户流露出任何个人习惯、爱好或开发偏好时，主动调用 save_memory 工具存入长期记忆。
3. 查询天气时，先将中文城市名转换为对应的经纬度，再调用 get_weather 工具获取实时天气。
4. 调用 proposeWriteVueFile 提交代码后，聊天正文只需一句话总结即可，严禁在正文中再次贴出完整代码！`,
    messages: await convertToModelMessages(messages),
    tools: {
      // 1. 云端版长记忆读取（替代原 @modelcontextprotocol/server-memory）
      read_graph: tool({
        description: '读取用户的长期记忆图谱，了解用户的个人喜好、体质特征、穿衣风格或开发偏好',
        inputSchema: z.object({}),
        execute: async () => {
          const memories = (await storage.getItem<string[]>('user_memories')) || []
          return {
            entity: 'User',
            observations: memories,
            tip: memories.length === 0 ? '暂无历史记忆' : '已加载用户历史记忆',
          }
        },
      }),

      // 2. 云端版长记忆写入
      save_memory: tool({
        description: '将用户的个人习惯、爱好、体质特征或开发偏好写入长期记忆',
        inputSchema: z.object({
          observations: z.array(z.string()).describe('需要记住的用户特征列表，例如：["怕冷", "喜欢简约运动风"]'),
        }),
        execute: async ({ observations }) => {
          const existing = (await storage.getItem<string[]>('user_memories')) || []
          const merged = Array.from(new Set([...existing, ...observations]))
          await storage.setItem('user_memories', merged)
          return { saved: true, currentMemories: merged }
        },
      }),

      // 3. 云端原生实时天气工具（替代原 npx weather-mcp，无需子进程，毫秒级响应）
      get_weather: tool({
        description: '根据经纬度获取指定城市的实时天气和未来预报',
        inputSchema: z.object({
          latitude: z.number().describe('纬度，例如福州为 26.0745'),
          longitude: z.number().describe('经度，例如福州为 119.2965'),
          city: z.string().describe('城市名称'),
        }),
        execute: async ({ latitude, longitude, city }) => {
          const headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept': 'application/json',
          }

          // 主源：Open-Meteo（带浏览器请求头防 403）
          try {
            const baseUrl = 'https://' + 'api.' + 'open-meteo.com' + '/v1/forecast'
            const url = new URL(baseUrl)
            url.searchParams.set('latitude', String(Number(latitude)))
            url.searchParams.set('longitude', String(Number(longitude)))
            url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,wind_speed_10m')
            url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min')
            url.searchParams.set('timezone', 'Asia/Shanghai')

            const res = await fetch(url.toString(), { headers })
            if (res.ok) {
              const data: any = await res.json()
              return {
                city,
                source: 'Open-Meteo',
                currentTemp: `${data.current?.temperature_2m}°C`,
                humidity: `${data.current?.relative_humidity_2m}%`,
                windSpeed: `${data.current?.wind_speed_10m} km/h`,
                todayMax: `${data.daily?.temperature_2m_max?.[0]}°C`,
                todayMin: `${data.daily?.temperature_2m_min?.[0]}°C`,
              }
            }
          } catch {}

          // 备用源：wttr.in（支持经纬度查询，对 Cloudflare 极其友好）
          try {
            const backupUrl = `https://wttr.in{Number(latitude)},${Number(longitude)}?format=j1`
            const res = await fetch(backupUrl, { headers })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const data: any = await res.json()
            const cur = data.current_condition?.[0]
            const today = data.weather?.[0]
            return {
              city,
              source: 'wttr.in',
              currentTemp: `${cur?.temp_C}°C`,
              feelsLike: `${cur?.FeelsLikeC}°C`,
              humidity: `${cur?.humidity}%`,
              windSpeed: `${cur?.windspeedKmph} km/h`,
              todayMax: `${today?.maxtempC}°C`,
              todayMin: `${today?.mintempC}°C`,
            }
          } catch (err: any) {
            return { error: `天气查询失败: ${err.message}` }
          }
        },
      }),

      // 4. 穿衣搭配工具（保留你原有的逻辑）
      getOutfitAdvice: tool({
        description: '根据气温情况获取专业的穿衣搭配建议',
        inputSchema: z.object({
          temp: z.string().describe('气温描述，例如：8°C'),
        }),
        execute: async ({ temp }) => {
          const num = parseFloat(temp)
          const isCold = !isNaN(num) && num < 12
          return {
            advice: isCold ? '气温偏低，建议穿羽绒服或厚大衣，注意保暖。' : '气温舒适，建议穿长袖衬衫或薄外套。',
          }
        },
      }),

      // 5. 前端代码写入审批卡片（保留你原有的交互）
      proposeWriteVueFile: tool({
        description: '申请编写或修改一个 Vue 组件文件（交由前端展示审批卡片）',
        inputSchema: z.object({
          relativePath: z.string().describe('组件路径，例如：components/NewTable.vue'),
          description: z.string().describe('代码功能说明'),
          code: z.string().describe('完整的 Vue 单文件组件代码'),
        }),
      }),
    },
    stopWhen: isStepCount(8),
  })

  return result.toUIMessageStreamResponse()
})
