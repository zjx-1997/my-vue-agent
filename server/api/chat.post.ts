import { streamText, tool, convertToModelMessages, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { z } from 'zod'

// 1. 初始化豆包模型提供者（直接复用你原来的环境变量）
const ark = createOpenAICompatible({
  name: 'ark',
  apiKey: process.env.ARK_API_KEY,
  baseURL: process.env.ARK_BASE_URL!,
})

export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)

  // 2. 用 streamText 自动接管 ReAct 循环与流式推送
  const result = streamText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: '你是一个得力的智能助手。查询天气后如果用户需要穿衣建议，请继续调用穿衣工具。',
    messages: await convertToModelMessages(messages),
    // 用 Zod 定义工具，返回结构化 JSON 对象方便前端渲染 Vue 卡片！
    tools: {
      getWeather: tool({
        description: '获取指定城市的实时天气和气温信息',
        inputSchema: z.object({
          city: z.string().describe('城市名称，例如：北京、上海'),
        }),
        execute: async ({ city }) => {
          const mockData: Record<string, any> = {
            北京: { city: '北京', weather: '晴', temp: '-2°C ~ 8°C', wind: '北风 4 级', icon: '☀️' },
            上海: { city: '上海', weather: '小雨', temp: '9°C ~ 14°C', wind: '东风 3 级', icon: '🌧️' },
            深圳: { city: '深圳', weather: '多云', temp: '20°C ~ 26°C', wind: '微风', icon: '⛅' },
          }
          return mockData[city] || { city, weather: '晴朗', temp: '18°C', wind: '微风', icon: '🌤️' }
        },
      }),
      getOutfitAdvice: tool({
        description: '根据气温情况获取专业的穿衣搭配建议',
        inputSchema: z.object({
          temp: z.string().describe('气温描述，例如：-2°C ~ 8°C'),
        }),
        execute: async ({ temp }) => {
          const isCold = temp.includes('-') || parseInt(temp) < 10
          return {
            advice: isCold ? '建议穿羽绒服或厚大衣，内搭毛衣，注意防风保暖。' : '建议穿长袖衬衫或薄外套，早晚温差大。',
          }
        },
      }),
    },
    // 替代你之前的 while 循环，允许模型最多自主推理 5 步
    stopWhen: isStepCount(5),
  })

  // 3. 自动转换成前端 useChat 能识别的 UI 数据流（含文本、思考过程、工具状态）
  return result.toUIMessageStreamResponse()
})
