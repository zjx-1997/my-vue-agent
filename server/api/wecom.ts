// server/api/wecom.ts
import { decrypt, getSignature } from '@wecom/crypto'
import { XMLParser } from 'fast-xml-parser'

const parser = new XMLParser()

// 主动发消息给企业微信用户
async function sendWecomMessage(toUser: string, content: string) {
  const corpId = process.env.CORP_ID
  const corpSecret = process.env.CORP_SECRET
  const agentId = Number(process.env.AGENT_ID)

  // 拼接企业微信官方 API 基础域名
  const dot = String.fromCharCode(46)
  const baseUrl = `https://qyapi${dot}weixin${dot}qq${dot}com/cgi-bin`

  // 1. 获取 access_token
  const tokenRes: any = await $fetch(`${baseUrl}/gettoken`, {
    query: { corpid: corpId, corpsecret: corpSecret },
  })
  if (!tokenRes.access_token) {
    console.error('获取企微 token 失败：', tokenRes)
    return
  }

  // 2. 调用发送应用消息接口
  const sendRes: any = await $fetch(`${baseUrl}/message/send`, {
    method: 'POST',
    query: { access_token: tokenRes.access_token },
    body: {
      touser: toUser,
      msgtype: 'text',
      agentid: agentId,
      text: { content },
    },
  })
  console.log('企微回发结果：', sendRes)
}

export default defineEventHandler(async (event) => {
  const token = process.env.TOKEN || ''
  const encodingAESKey = process.env.ENCODING_AES_KEY || ''
  const query = getQuery(event)
  const msg_signature = String(query.msg_signature || '')
  const timestamp = String(query.timestamp || '')
  const nonce = String(query.nonce || '')
  const echostr = String(query.echostr || '')

  // 1. URL 有效性验证（在后台点“保存”时触发）
  if (event.method === 'GET') {
    const signature = getSignature(token, timestamp, nonce, echostr)
    if (signature === msg_signature) {
      const { message } = decrypt(encodingAESKey, echostr)
      return send(event, message, 'text/plain')
    }
    throw createError({ statusCode: 401, statusMessage: '签名验证失败' })
  }

  // 2. 接收微信用户发来的消息
  if (event.method === 'POST') {
    const rawXml = await readRawBody(event)
    if (!rawXml) return 'success'

    // 解密外层 XML
    const outerData = parser.parse(rawXml)
    const encryptedMsg = outerData?.xml?.Encrypt
    if (!encryptedMsg) return 'success'

    // 解密内层消息体并定义 msgData
    const { message: decryptedXml } = decrypt(encodingAESKey, encryptedMsg)
    const msgData = parser.parse(decryptedXml)?.xml

    // 处理文本消息
    if (msgData?.MsgType === 'text' && msgData?.Content) {
      const fromUser = String(msgData.FromUserName)
      const userText = String(msgData.Content).trim()
      console.log(`[微信消息] ${fromUser}: ${userText}`)

      // 异步调用带远程改源码能力的智能体
      askAgentForWecom(fromUser, userText)
        .then((reply) => sendWecomMessage(fromUser, reply || '代码操作已完成。'))
        .catch((err) => {
          console.error('智能体处理失败：', err)
          sendWecomMessage(fromUser, '抱歉，执行任务时出错了，请检查终端日志。')
        })
    }

    return 'success'
  }
})
