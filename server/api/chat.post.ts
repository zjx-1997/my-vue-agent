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

  // 1. 天气 MCP（免安装，自动拉取运行）
  const weatherMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: npxCmd,
      args: ['-y', '@dangahagan/weather-mcp'],
      env: { ...process.env, WEATHER_UNITS: 'metric' },
    }),
  })

  // 2. 长记忆 MCP（同样免安装，自动拉取运行）
  const memoryMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: npxCmd,
      args: ['-y', '@modelcontextprotocol/server-memory'],
      env: {
        ...process.env,
        // 自动在项目根目录生成知识图谱文件，保存你的所有喜好
        MEMORY_FILE_PATH: path.resolve(process.cwd(), 'knowledge-graph.json'),
      },
    }),
  })

  const weatherTools = await weatherMcp.tools()
  const memoryTools = await memoryMcp.tools()

  const result = streamText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: `你是一个拥有长期知识图谱记忆的智能私人助手。
【记忆自动化规则】：
1. 每次收到用户消息时，**第一步必须先调用 read_graph 工具**，查看你之前记住的关于用户的姓名、体质、穿衣偏好、兴趣爱好、饮食习惯或常去城市。
2. 在对话过程中，只要用户无意间透露了任何个人特征、兴趣爱好、穿衣风格或生活习惯（例如："我喜欢摄影"、"我特别怕冷"、"我喜欢极简运动风"、"我不吃辣"），即使他没有说"记住"，你也要**主动调用 create_entities 或 add_observations 工具**，将其归档到"User(用户)"实体下永久保存！
3. 回复用户的天气或穿衣咨询时，必须深度结合记忆里的爱好与体质给出量身定制的建议。
4. 调用天气工具需要经纬度时，直接将城市转换为经纬度传入（例如北京：39.9042, 116.4074），不要直接传中文城市名。`,
    messages: await convertToModelMessages(messages),
    tools: {
      ...weatherTools,
      ...memoryTools,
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
      await Promise.all([weatherMcp.close(), memoryMcp.close()])
    },
  })

  return result.toUIMessageStreamResponse()
})
