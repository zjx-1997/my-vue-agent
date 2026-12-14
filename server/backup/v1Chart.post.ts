import OpenAI from 'openai'

// 1. 准备本地工具函数库
const availableTools: Record<string, Function> = {
  getWeather: ({ city }: { city: string }) => {
    const mockData: Record<string, string> = {
      北京: '晴，气温 -2°C ~ 8°C，北风 4 级，空气干燥',
      上海: '小雨，气温 9°C ~ 14°C，湿冷',
      深圳: '多云，气温 20°C ~ 26°C，微风舒适',
    }
    return mockData[city] || `${city}：晴朗，气温 18°C，适宜出行`
  },
  // 新增第二个工具：让模型体验多步推理串联
  getOutfitAdvice: ({ temp }: { temp: string }) => {
    if (temp.includes('-') || parseInt(temp) < 10) {
      return '建议穿羽绒服或厚大衣，内搭毛衣，注意防风保暖。'
    }
    return '建议穿长袖衬衫或薄外套，早晚温差大注意增减衣物。'
  },
}
// 2. 给大模型看的“工具说明书”
const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'getWeather',
      description: '获取指定城市的实时天气和气温信息',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: '城市名称，例如：北京、上海' },
        },
        required: ['city'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getOutfitAdvice',
      description: '根据气温情况获取专业的穿衣搭配建议',
      parameters: {
        type: 'object',
        properties: {
          temp: { type: 'string', description: '气温描述，例如：-2°C ~ 8°C' },
        },
        required: ['temp'],
      },
    },
  },
]

export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)

  // 关键：告诉 Nuxt/Nitro 不要缓冲响应，立刻建立流式通道！
  setResponseHeaders(event, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  const client = new OpenAI({
    apiKey: process.env.ARK_API_KEY,
    baseURL: process.env.ARK_BASE_URL,
  })

  const encoder = new TextEncoder()

  // 直接返回一个 ReadableStream，在里面运行 Agent 的 ReAct 循环
  return new ReadableStream({
    async start(controller) {
      const sendText = (text: string) => {
        controller.enqueue(encoder.encode(text))
      }

      let step = 0
      const maxSteps = 5 // 防止模型陷入死循环的安全阀

      try {
        // 3. Agent 核心：ReAct 循环（思考 -> 调工具 -> 观察结果 -> 再思考）
        while (step < maxSteps) {
          step++

          const stream = await client.chat.completions.create({
            model: process.env.ARK_MODEL_ID!,
            messages,
            tools,
            stream: true, // 全程开启流式！
          })

          let currentContent = ''
          let isThinking = false
          // 用于在流式接收中拼接模型生成的 tool_calls 片段
          const toolCallsMap: Record<number, any> = {}

          for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta as any
            if (!delta) continue

            // A. 如果模型有深度思考过程 (reasoning_content)，实时吐出来
            if (delta.reasoning_content) {
              if (!isThinking) {
                sendText('💭 **思考中：**\n> ')
                isThinking = true
              }
              // 把换行符替换一下，保持引用块格式美观
              sendText(delta.reasoning_content.replace(/\n/g, '\n> '))
            }

            // B. 如果模型开始输出正式回答文本，逐字吐出
            if (delta.content) {
              if (isThinking) {
                sendText('\n\n')
                isThinking = false
              }
              currentContent += delta.content
              sendText(delta.content)
            }

            // C. 如果模型决定调用工具，流式参数是一块块来的，需要按 index 拼接
            if (delta.tool_calls) {
              if (isThinking) {
                sendText('\n\n')
                isThinking = false
              }
              for (const tc of delta.tool_calls) {
                if (!toolCallsMap[tc.index]) {
                  toolCallsMap[tc.index] = {
                    id: tc.id,
                    type: 'function',
                    function: { name: tc.function?.name || '', arguments: '' },
                  }
                }
                if (tc.function?.arguments) {
                  toolCallsMap[tc.index].function.arguments += tc.function.arguments
                }
              }
            }
          }

          const toolCalls = Object.values(toolCallsMap)

          // 4. 判断本轮结束：如果模型没有调用任何工具，说明任务彻底完成，跳出循环！
          if (toolCalls.length === 0) {
            break
          }

          // 5. 如果模型调用了工具：执行工具并把结果塞回对话历史，进入下一轮循环
          messages.push({
            role: 'assistant',
            content: currentContent || null,
            tool_calls: toolCalls,
          })

          for (const toolCall of toolCalls) {
            const fnName = toolCall.function.name
            const fnArgsStr = toolCall.function.arguments

            // 实时告诉前端：Agent 正在干什么！
            sendText(`\n⚙️ *[Agent 动作] 正在调用工具 \`${fnName}\`，参数：\`${fnArgsStr}\`...*\n`)

            const args = JSON.parse(fnArgsStr)
            const fn = availableTools[fnName]
            const result = fn ? await fn(args) : `未找到工具 ${fnName}`

            sendText(`✅ *[工具返回] ${result}*\n\n`)

            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: String(result),
            })
          }
        }
      } catch (err: any) {
        sendText(`\n❌ 出错了：${err.message}`)
      } finally {
        controller.close()
      }
    },
  })
})
