import { getAgentConfig, saveAgentConfig } from '../../agent/config-manager'

export default defineEventHandler(async (event) => {
  if (event.method === 'GET') {
    return await getAgentConfig()
  }
  if (event.method === 'POST') {
    const body = await readBody(event)
    await saveAgentConfig({
      providerName: body.providerName || '自定义模型',
      baseURL: body.baseURL?.trim() || '',
      apiKey: body.apiKey?.trim() || '',
      modelId: body.modelId?.trim() || '',
    })
    return { success: true }
  }
})
