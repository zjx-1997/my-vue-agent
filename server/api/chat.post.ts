import { streamText, tool, convertToModelMessages, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createMCPClient } from '@ai-sdk/mcp'
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import { z } from 'zod'
import path from 'node:path'

const ark = createOpenAICompatible({
  name: 'ark',
  apiKey: process.env.ARK_API_KEY,
  baseURL: process.env.ARK_BASE_URL!,
})

export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)
  const isWin = process.platform === 'win32'
  const npxCmd = isWin ? 'npx.cmd' : 'npx'

  // 1. 启动你自研的 Vue 组件库检索 MCP
  const vueMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: 'node',
      args: [path.resolve(process.cwd(), 'mcp/vue-components-mcp.mjs')],
    }),
  })

  // 2. 启动天气 MCP
  const weatherMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: npxCmd,
      args: ['-y', '@dangahagan/weather-mcp'],
      env: { ...process.env, WEATHER_UNITS: 'metric' },
    }),
  })

  // 3. 启动长记忆 MCP
  const memoryMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: npxCmd,
      args: ['-y', '@modelcontextprotocol/server-memory'],
      env: {
        ...process.env,
        MEMORY_FILE_PATH: path.resolve(process.cwd(), 'knowledge-graph.json'),
      },
    }),
  })

  // 并行拉取三个 MCP 的工具（省时间）
  const [vueTools, weatherTools, memoryTools] = await Promise.all([
    vueMcp.tools(),
    weatherMcp.tools(),
    memoryMcp.tools(),
  ])

  const result = streamText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: `你是一个拥有长期知识图谱记忆、且精通前端开发的智能私人助手。
【核心工作规则】：
1. 每次收到用户消息时，**第一步先调用 read_graph 工具**，查看用户的个人喜好、体质或技术栈习惯。
2. 当用户流露出任何个人习惯、爱好或开发偏好时，主动调用 create_entities 或 add_observations 存入"User"实体。
3. 当用户让你**查找历史组件、参考旧项目代码或编写 Vue 业务组件**时，务必先调用 search_my_components 搜索他的历史组件库，找到匹配项后调用 read_component_code 读取源码再按需求改写。
4. 调用天气工具需要经纬度时，直接将城市转换为经纬度传入，不要直接传中文城市名。`,
    messages: await convertToModelMessages(messages),
    tools: {
      ...vueTools,     // ✅ 挂载你自研的组件库检索工具
      ...weatherTools, // ✅ 挂载天气工具
      ...memoryTools,  // ✅ 挂载长记忆工具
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
    },
    stopWhen: isStepCount(8),
    onFinish: async () => {
      // 对话结束统一释放三个 MCP 进程
      await Promise.all([vueMcp.close(), weatherMcp.close(), memoryMcp.close()])
    },
  })

  return result.toUIMessageStreamResponse()
})
