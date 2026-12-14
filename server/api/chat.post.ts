import { streamText, tool, convertToModelMessages, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createMCPClient } from '@ai-sdk/mcp'
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import { z } from 'zod'

const ark = createOpenAICompatible({
  name: 'ark',
  apiKey: process.env.ARK_API_KEY,
  baseURL: process.env.ARK_BASE_URL!,
})

export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)

  // 1. 启动免费的天气 MCP 服务（相当于在后台自动帮你运行 npx @dangahagan/weather-mcp）
  const mcpClient = await createMCPClient({
    transport: new StdioMCPTransport({
      command: 'npx',
      args: ['-y', '@dangahagan/weather-mcp'],
      env: {
        ...process.env,
        WEATHER_UNITS: 'metric', // 强制使用摄氏度（默认是华氏度）
      },
    }),
  })

  // 2. 自动获取该 MCP 提供的所有天气工具
  const weatherMcpTools = await mcpClient.tools()

  const result = streamText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: '你是一个得力的智能助手。查询天气后如果用户需要穿衣建议，请继续调用穿衣工具。',
    messages: await convertToModelMessages(messages),
    // 3. 把现成的 MCP 工具和你自己的业务工具合并！
    tools: {
      ...weatherMcpTools,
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
    stopWhen: isStepCount(5),
    onFinish: async () => {
      // 对话结束，关闭 MCP 进程释放内存
      await mcpClient.close()
    },
  })

  return result.toUIMessageStreamResponse()
})
