// server/plugins/wecom-bot.ts
import AiBot from '@wecom/aibot-node-sdk'

export default defineNitroPlugin(() => {
  const botId = process.env.WECOM_BOT_ID
  const secret = process.env.WECOM_BOT_SECRET

  // 如果没配长连接凭证，直接跳过，不影响原有网页端功能
  if (!botId || !secret) {
    console.log('⚠️ 未检测到 WECOM_BOT_ID 或 WECOM_BOT_SECRET，跳过企微智能机器人长连接')
    return
  }

  // 1. 初始化长连接客户端（本地主动连腾讯，完全不需要公网域名和内网穿透！）
  const wsClient = new AiBot.WSClient({
    botId,
    secret,
  })

  wsClient.on('authenticated', () => {
    console.log('🚀 [企微智能机器人] WebSocket 长连接已建立并认证成功！')
  })

  wsClient.on('error', (err: any) => {
    console.error('❌ [企微智能机器人] 连接异常：', err)
  })

  // 2. 监听用户发来的文本消息
  wsClient.on('message.text', async (frame: any) => {
    const userText = frame.body?.text?.content?.trim()
    const fromUser = frame.body?.from?.userid || 'default_user'
    const streamId = `stream_${Date.now()}`

    if (!userText) return
    console.log(`📩 [收到企微机器人消息] ${fromUser}: ${userText}`)

    try {
      // 先推送一个流式思考提示，让用户在企微里立刻看到“正在处理”
      await wsClient.replyStream(frame, streamId, '🤔 正在连接本地工作区思考中...', false)

      // 调用你刚才写好的带“白名单 + 自动 Git 备份改源码”的大脑！
      const reply = await askAgentForWecom(fromUser, userText)

      // 推送最终完整结果（finish 设为 true 结束流式卡片）
      await wsClient.replyStream(frame, streamId, reply || '任务已完成。', true)
    } catch (err: any) {
      console.error('❌ 智能体处理失败：', err)
      await wsClient.replyStream(frame, streamId, `抱歉，执行任务时出错：${err.message}`, true)
    }
  })

  // 3. 建立连接
  wsClient.connect()
})
