# Nuxt 智能体接入企业微信 & 个人微信实战手册

本手册记录了基于 **Nuxt 4 + Vercel AI SDK + MCP** 搭建的个人智能体，如何通过内网穿透与企业微信自建应用打通，最终实现在**个人微信**中随时随地唤醒智能体并联动本地工具的完整流程。

---

## 一、 整体通信架构

1. **发消息**：个人微信（微信插件） -> 企业微信服务器 -> 公网隧道（SSH） -> 本地 Nuxt 接口（`POST /api/wecom`）。
2. **智能体思考**：Nuxt 服务端解密 XML -> 秒回 `success`（防 5 秒超时） -> 后台异步调用大模型 & MCP 工具（天气/知识图谱/Skill）。
3. **回消息**：大模型生成文本 -> 主动调用企业微信官方 `message/send` 接口 -> 推送回个人微信。

---

## 二、 环境依赖安装

在你的 Nuxt 项目根目录下，安装处理企业微信消息加解密与 XML 解析的两个核心包：

```bash
pnpm add @wecom/crypto fast-xml-parser
```

---

## 三、 企业微信管理后台配置清单

登录企业微信管理后台，按以下顺序完成 4 项配置：

### 1. 创建自建应用
* **路径**：顶部菜单 **应用管理** -> 页面最下方 **自建** -> **创建应用**。
* **关键设置**：填写应用名称、描述，**可见范围务必勾选你自己的账号**。
* **提取参数**：进入建好的应用详情页，获取 `AgentId` 和 `Secret`。

### 2. 配置接收消息（Webhook 回调）
* **路径**：进入自建应用详情页 -> **接收消息** -> **设置API接收**。
* **填写内容**：
  * **URL**：`https://<你的内网穿透域名>/api/wecom`
  * **Token**：点击“随机获取”并保存。
  * **EncodingAESKey**：点击“随机获取”并保存。
* **注意**：点击网页“保存”按钮前，**必须确保本地 Nuxt 服务和 SSH 穿透隧道均处于运行状态**。

### 3. 配置企业可信 IP（防发消息报错 60020）
* **查询本机公网 IP**：在终端运行 `curl ipinfo.io/ip` 或 `curl cip.cc`（或百度搜索 `IP`）。
* **填写路径**：自建应用详情页最底部 -> **企业可信IP** -> 配置并填入你的当前公网 IP。

### 4. 绑定个人微信（微信插件）
* **路径**：顶部菜单 **我的企业** -> 左侧 **微信插件** -> 扫描底部的 **邀请关注二维码**。
* **效果**：个人微信关注后，无需下载企业微信 App，直接在个人微信聊天列表中即可找到企业入口与智能体对话。

---

## 四、 本地 `.env` 环境变量配置

在 Nuxt 项目根目录下的 `.env` 文件中补齐以下 5 个企业微信核心参数（修改后**必须重启** `pnpm run dev` 才能生效）：

```env
# 1. 企业ID（我的企业 -> 企业信息最底部）
CORP_ID=wwxxxxxxxxxxxxxxxx

# 2. 自建应用 AgentId
AGENT_ID=1000002

# 3. 自建应用 Secret（注意保密，切勿泄露到公开截图或代码仓库）
CORP_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# 4. 接收消息回调 Token
TOKEN=xxxxxxxxxxxxxxxxxxxx

# 5. 接收消息回调 EncodingAESKey
ENCODING_AES_KEY=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

---

## 五、 核心代码结构

### 1. 放行内网穿透域名（`nuxt.config.ts`）
解决 Nuxt/Vite 默认拦截陌生外网域名导致校验返回 `403` 的问题：

```typescript
export default defineNuxtConfig({
  // ...其他配置
  vite: {
    server: {
      allowedHosts: true // 允许内网穿透域名访问本地服务
    }
  }
})
```

### 2. 智能体大脑抽离（`server/utils/agent.ts`）
利用 Nuxt `server/utils/` 自动全局导入特性，缓存 MCP 进程供网页端和微信端共用：

```typescript
import { generateText, tool, isStepCount } from 'ai'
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

let cachedTools: Record<string, any> | null = null

export async function getAgentTools() {
  if (!cachedTools) {
    const isWin = process.platform === 'win32'
    const npxCmd = isWin ? 'npx.cmd' : 'npx'

    const [vueMcp, weatherMcp, memoryMcp] = await Promise.all([
      createMCPClient({
        transport: new StdioMCPTransport({
          command: 'node',
          args: [path.resolve(process.cwd(), 'mcp/vue-components-mcp.mjs')],
        }),
      }),
      createMCPClient({
        transport: new StdioMCPTransport({
          command: npxCmd,
          args: ['-y', '@dangahagan/weather-mcp'],
          env: { ...process.env, WEATHER_UNITS: 'metric' },
        }),
      }),
      createMCPClient({
        transport: new StdioMCPTransport({
          command: npxCmd,
          args: ['-y', '@modelcontextprotocol/server-memory'],
          env: { ...process.env, MEMORY_FILE_PATH: path.resolve(process.cwd(), 'knowledge-graph.json') },
        }),
      }),
    ])

    const [vueTools, weatherTools, memoryTools] = await Promise.all([
      vueMcp.tools(),
      weatherMcp.tools(),
      memoryMcp.tools(),
    ])

    cachedTools = { ...vueTools, ...weatherTools, ...memoryTools }
  }

  return {
    ...cachedTools,
    getOutfitAdvice: tool({
      description: '根据气温情况获取专业的穿衣搭配建议',
      inputSchema: z.object({ temp: z.string() }),
      execute: async ({ temp }) => {
        const num = parseFloat(temp)
        return {
          advice: !isNaN(num) && num < 12 ? '气温偏低，建议穿羽绒服或厚大衣。' : '气温舒适，建议穿长袖或薄外套。',
        }
      },
    }),
  }
}

export async function askAgentForWecom(userMessage: string) {
  const tools = await getAgentTools()
  const { text } = await generateText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: '你是一个拥有长期知识图谱记忆的智能私人助手。每次收到消息先调用 read_graph 查看用户习惯。注意：当前通过企业微信回复，请输出简洁纯文本。',
    prompt: userMessage,
    tools,
    stopWhen: isStepCount(8),
  })
  return text
}
```

### 3. 企微回调与消息收发接口（`server/api/wecom.ts`）

```typescript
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

  // GET 请求：企业微信后台验证回调 URL
  if (event.method === 'GET') {
    const signature = getSignature(token, timestamp, nonce, echostr)
    if (signature === msg_signature) {
      const { message } = decrypt(encodingAESKey, echostr)
      // 必须使用 send 返回纯文本，避免 Nitro 转成带引号的 JSON 字符串
      return send(event, message, 'text/plain')
    }
    throw createError({ statusCode: 401, statusMessage: '签名验证失败' })
  }

  // POST 请求：接收用户发送的微信消息
  if (event.method === 'POST') {
    const rawXml = await readRawBody(event)
    if (!rawXml) return 'success'

    const outerData = parser.parse(rawXml)
    const encryptedMsg = outerData?.xml?.Encrypt
    if (!encryptedMsg) return 'success'

    const { message: decryptedXml } = decrypt(encodingAESKey, encryptedMsg)
    const msgData = parser.parse(decryptedXml)?.xml

    if (msgData?.MsgType === 'text' && msgData?.Content) {
      const fromUser = msgData.FromUserName
      const userText = String(msgData.Content).trim()
      console.log(`[微信消息] ${fromUser}: ${userText}`)

      // 异步思考并回复，不阻塞企微 5 秒超时限制
      askAgentForWecom(userText)
        .then((reply) => sendWecomMessage(fromUser, reply || '思考完成，但未生成文本回复。'))
        .catch((err) => {
          console.error('智能体处理失败：', err)
          sendWecomMessage(fromUser, '抱歉，大脑刚刚开小差了，请稍后再试。')
        })
    }

    return 'success'
  }
})
```

---

## 六、 日常本地启动与调试 SOP

每次重启电脑后，按以下 3 步即可恢复微信对话调试：

1. **启动本地 Nuxt 服务**：
   ```bash
   pnpm run dev
   ```
   *(确认运行端口为 `3000`)*

2. **启动 SSH 免安装内网穿透**：
   新开一个终端窗口运行（若提示 `yes/no`，输入完整 `yes` 回车）：
   ```bash
   ssh -R 80:localhost:3000 nokey@localhost.run
   ```
   *(复制终端输出的最新 `xxxxx.app.lhr.life` 域名，并保持此窗口开启)*

3. **更新企微后台 URL**：
   * 进入企微后台自建应用 -> **接收消息 -> 设置API接收**，将 URL 修改为 `https://<最新域名>/api/wecom` 并点**保存**。
   * *(可选)* 若更换了网络/Wi-Fi 导致本机公网 IP 变化，需同步更新企微后台底部的 **企业可信IP**。

---

## 七、 常见踩坑速查表

| 报错现象 | 原因 | 解决方法 |
| :--- | :--- | :--- |
| **`openapi回调地址请求不通过`（状态码 403）** | Nuxt/Vite 默认拒绝陌生穿透域名 | 在 `nuxt.config.ts` 的 `vite.server` 中添加 `allowedHosts: true` 并重启服务 |
| **`openapi回调地址请求不通过`（无请求日志）** | 免费 SSH 隧道断开或自动更换了子域名 | 检查 SSH 终端顶部最新白字域名，重新填入企微后台保存 |
| **`GET` 验证签名失败 / 401** | 修改 `.env` 后未重启 Nuxt，或返回了带引号的字符串 | 重启 `pnpm run dev`，并确保使用 `send(event, message, 'text/plain')` |
| **终端收到消息但微信收不到回复（错误码 `60020`）** | 当前本机出口 IP 不在企微白名单中 | 查最新公网 IP（注意关闭代理或与代理 IP 保持一致），填入企微 **企业可信IP** |
