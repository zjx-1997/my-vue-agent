import { generateText } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

export default defineEventHandler(async (event) => {
  const { baseURL, apiKey, modelId, providerName } = await readBody(event)

  if (!baseURL || !apiKey || !modelId) {
    return { success: false, message: '请先完整填写接口地址、API Key 和模型 ID' }
  }

  try {
    const provider = createOpenAICompatible({
      name: providerName || 'test',
      baseURL: baseURL.trim(),
      apiKey: apiKey.trim(),
    })

    const start = Date.now()
    const { text } = await generateText({
      model: provider(modelId.trim()),
      prompt: 'hi',
      maxOutputTokens: 5,
    })

    return {
      success: true,
      latency: Date.now() - start,
      message: `连接成功！模型响应正常（耗时 ${Date.now() - start}ms）`,
      reply: text,
    }
  } catch (err: any) {
    return {
      success: false,
      message: `连接失败：${err?.cause?.message || err?.message || String(err)}`,
    }
  }
})
