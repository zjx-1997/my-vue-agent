import { streamText, tool, convertToModelMessages, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createMCPClient } from '@ai-sdk/mcp'
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import { z } from 'zod'
import fs from 'node:fs/promises'
import path from 'node:path'

const ark = createOpenAICompatible({
  name: 'ark',
  apiKey: process.env.ARK_API_KEY,
  baseURL: process.env.ARK_BASE_URL!,
})

// 本地长期记忆文件路径（自动生成在项目根目录）
const MEMORY_FILE = path.resolve(process.cwd(), 'agent-memory.json')

// 读取本地 JSON 记忆
async function loadMemories(): Promise<string[]> {
  try {
    const data = await fs.readFile(MEMORY_FILE, 'utf-8')
    return JSON.parse(data)
  } catch {
    return []
  }
}

export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)
  const isWin = process.platform === 'win32'
  const npxCmd = isWin ? 'npx.cmd' : 'npx'

  // 1. 每次对话前读取长期记忆，注入系统提示词
  const memories = await loadMemories()
  const memoryContext =
    memories.length > 0
      ? `\n【关于该用户的长期记忆】：\n${memories.map((m, i) => `${i + 1}. ${m}`).join('\n')}`
      : '\n【关于该用户的长期记忆】：暂无记录。'

  // 2. 启动免费的天气 MCP
  const weatherMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: npxCmd,
      args: ['-y', '@dangahagan/weather-mcp'],
      env: { ...process.env, WEATHER_UNITS: 'metric' },
    }),
  })

  const weatherTools = await weatherMcp.tools()

  const result = streamText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: `你是一个拥有长期记忆的智能出行助手。
1. 当用户提到个人习惯、偏好（如"我特别怕冷"、"我不吃辣"、"我常去北京出差"）时，主动调用 saveMemory 工具永久记住它！
2. 给出穿衣或出行建议时，务必结合用户的长期记忆。
3. 调用天气工具需要经纬度时，直接将城市转换为经纬度传入（例如北京：39.9042, 116.4074），不要直接传中文城市名。${memoryContext}`,
    messages: await convertToModelMessages(messages),
    tools: {
      // 外部天气 MCP 工具
      ...weatherTools,

      // 本地长期记忆工具：写入 JSON
      saveMemory: tool({
        description: '永久记住用户的个人偏好、体质特征或常去城市等重要信息',
        inputSchema: z.object({
          fact: z.string().describe('要记住的事实，例如：用户非常怕冷，低于15度就需要穿羽绒服'),
        }),
        execute: async ({ fact }) => {
          const current = await loadMemories()
          if (!current.includes(fact)) {
            current.push(fact)
            await fs.writeFile(MEMORY_FILE, JSON.stringify(current, null, 2), 'utf-8')
          }
          return { saved: true, fact }
        },
      }),

      // 本地业务工具：穿衣建议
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
    stopWhen: isStepCount(6),
    onFinish: async () => {
      await weatherMcp.close()
    },
  })

  return result.toUIMessageStreamResponse()
})
