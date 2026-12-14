<script setup lang="ts">
import { ref } from 'vue'
import { useChat } from '@ai-sdk/vue'
import { marked } from 'marked'

const { messages, sendMessage, status, error } = useChat({ api: '/api/chat' })
const input = ref('')

const handleSubmit = () => {
  if (!input.value.trim() || status.value !== 'ready') return
  sendMessage({ text: input.value })
  input.value = ''
}

const renderMarkdown = (text: string) => marked.parse(text || '', { breaks: true })
</script>

<template>
  <div class="chat-page">
    <header class="header">
      <div class="title">🤖 豆包 + 长记忆 MCP 智能私人助手</div>
      <span class="status-badge" :class="{ busy: status !== 'ready' }">
        {{ status === 'ready' ? '● 就绪' : '● 推理中...' }}
      </span>
    </header>

    <div v-if="messages.length === 0" class="empty-state">
      <p>自然地和我聊天，我会自动记住你的爱好、穿衣风格和体质特征：</p>
      <div class="quick-prompts">
        <button type="button" @click="input = '我平时特别怕冷，穿衣喜欢简约运动风，周末喜欢户外摄影。明天去北京出差，天气怎么样？我该怎么穿？'">
          “我怕冷、喜欢简约运动风和户外摄影，明天去北京出差怎么穿？”
        </button>
        <button type="button" @click="input = '这周末我想去杭州转转，结合我的爱好和当地天气，有什么穿搭和出行建议？'">
          “这周末去杭州转转，结合我的爱好和天气给点建议？”
        </button>
      </div>
    </div>

    <main class="message-list">
      <div v-for="m in messages" :key="m.id" class="message-row" :class="m.role === 'user' ? 'is-user' : 'is-agent'">
        <div class="sender-name">{{ m.role === 'user' ? '我' : '豆包 Agent' }}</div>
        <div class="bubble">
          <template v-if="m.role === 'user'">
            <span v-for="(part, idx) in m.parts" :key="idx">{{ part.type === 'text' ? part.text : '' }}</span>
          </template>

          <div v-else class="agent-parts">
            <template v-for="(part, index) in m.parts" :key="index">
              <!-- 1. 思考过程 -->
              <details v-if="part.type === 'reasoning'" class="reasoning-box">
                <summary>💭 思考过程（点击展开/收起）</summary>
                <div class="reasoning-content">{{ part.text }}</div>
              </details>

              <!-- 2. 长记忆写入/更新卡片 -->
              <div v-else-if="part.type === 'tool-create_entities' || part.type === 'tool-add_observations'" class="card-wrapper">
                <div v-if="part.state !== 'output-available'" class="loading-bar purple">🧠 正在自动提炼并保存你的个人爱好...</div>
                <div v-else class="memory-card">🧠 <strong>已自动提炼并更新你的个人爱好档案</strong></div>
              </div>

              <!-- 3. 长记忆检索提示 -->
              <div v-else-if="part.type === 'tool-read_graph' || part.type === 'tool-search_nodes'" class="card-wrapper">
                <div class="mcp-bar memory-read">
                  🔍 {{ part.state === 'output-available' ? '已检索你的历史爱好与画像记忆' : '正在回忆你的个人偏好...' }}
                </div>
              </div>

              <!-- 4. 穿衣建议卡片 -->
              <div v-else-if="part.type === 'tool-getOutfitAdvice'" class="card-wrapper">
                <div v-if="part.state !== 'output-available'" class="loading-bar amber">👔 正在分析气温并生成穿衣建议...</div>
                <div v-else class="outfit-card">
                  <div class="card-title">💡 穿衣搭配建议</div>
                  <div class="card-body">{{ part.output?.advice }}</div>
                </div>
              </div>

              <!-- 5. 其他外部 MCP 工具通用状态 -->
              <div v-else-if="part.type.startsWith('tool-')" class="card-wrapper">
                <div v-if="part.state === 'output-error'" class="mcp-bar error">⚠️ <strong>MCP 工具 ({{ part.type.replace('tool-', '') }}) 重试中...</strong></div>
                <div v-else-if="part.state !== 'output-available'" class="mcp-bar loading">🔌 正在调用 MCP：<strong>{{ part.type.replace('tool-', '') }}</strong>...</div>
                <div v-else class="mcp-bar success">✅ 已通过 MCP <strong>({{ part.type.replace('tool-', '') }})</strong> 获取实时数据</div>
              </div>

              <!-- 6. Markdown 正文 -->
              <div v-else-if="part.type === 'text'" class="markdown-body" v-html="renderMarkdown(part.text)"></div>
            </template>
          </div>
        </div>
      </div>
    </main>

    <div v-if="error" class="error-toast">❌ 请求出错：{{ error.message }}</div>

    <footer class="input-bar">
      <form @submit.prevent="handleSubmit" class="input-form">
        <input v-model="input" placeholder="自然聊天即可，例如：我喜欢户外摄影和极简穿搭，明天去北京冷不冷？" :disabled="status !== 'ready'" />
        <button type="submit" :disabled="status !== 'ready' || !input.trim()">{{ status === 'ready' ? '发送' : '思考中...' }}</button>
      </form>
    </footer>
  </div>
</template>
<style scoped>
.chat-page { max-width: 800px; margin: 0 auto; padding: 24px 20px 100px; font-family: system-ui, sans-serif; color: #1f2937; }
.header { display: flex; justify-content: space-between; align-items: center; padding-bottom: 16px; margin-bottom: 24px; border-bottom: 1px solid #e5e7eb; }
.title { font-size: 20px; font-weight: 700; }
.status-badge { font-size: 12px; padding: 4px 12px; border-radius: 999px; background: #eff6ff; color: #2563eb; font-weight: 500; }
.status-badge.busy { background: #fef3c7; color: #d97706; }

.empty-state { text-align: center; padding: 60px 0; color: #6b7280; font-size: 14px; }
.quick-prompts { display: flex; flex-direction: column; align-items: center; gap: 10px; margin-top: 16px; }
.quick-prompts button { background: #f3f4f6; border: 1px solid #e5e7eb; padding: 10px 18px; border-radius: 20px; font-size: 13px; color: #374151; cursor: pointer; }
.quick-prompts button:hover { background: #e5e7eb; }

.message-list { display: flex; flex-direction: column; gap: 20px; }
.message-row { display: flex; flex-direction: column; }
.message-row.is-user { align-items: flex-end; }
.message-row.is-agent { align-items: flex-start; }
.sender-name { font-size: 12px; color: #9ca3af; margin-bottom: 6px; }

.bubble { padding: 16px; border-radius: 16px; max-width: 90%; line-height: 1.6; font-size: 14px; }
.is-user .bubble { background: #2563eb; color: #fff; border-top-right-radius: 4px; }
.is-agent .bubble { background: #fff; border: 1px solid #e5e7eb; box-shadow: 0 2px 8px rgba(0,0,0,0.04); border-top-left-radius: 4px; width: 100%; box-sizing: border-box; }
.agent-parts { display: flex; flex-direction: column; gap: 12px; }

.reasoning-box { background: #eef2ff; border: 1px solid #e0e7ff; border-radius: 10px; padding: 10px 14px; font-size: 12px; color: #3730a3; }
.reasoning-box summary { cursor: pointer; font-weight: 600; }
.reasoning-content { margin-top: 8px; padding-top: 8px; border-top: 1px solid #c7d2fe; white-space: pre-wrap; color: #4338ca; }

.memory-card, .loading-bar.purple { background: #f5f3ff; border: 1px solid #ddd6fe; color: #5b21b6; padding: 12px 14px; border-radius: 10px; font-size: 13px; }
.mcp-bar.memory-read { background: #faf5ff; border: 1px solid #f3e8ff; color: #7e22ce; }
.outfit-card, .loading-bar.amber { background: #fffbeb; border: 1px solid #fde68a; color: #78350f; padding: 14px 16px; border-radius: 12px; }
.card-title { font-weight: 700; color: #92400e; margin-bottom: 4px; }

.mcp-bar { padding: 10px 14px; border-radius: 10px; font-size: 12px; }
.mcp-bar.loading { background: #eff6ff; border: 1px solid #bfdbfe; color: #1d4ed8; }
.mcp-bar.success { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
.mcp-bar.error { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; }

.markdown-body :deep(h3) { font-size: 16px; font-weight: 700; margin: 14px 0 8px; color: #111827; }
.markdown-body :deep(p) { margin: 0 0 8px; }
.markdown-body :deep(ul), .markdown-body :deep(ol) { padding-left: 20px; margin: 0 0 10px; }

.input-bar { position: fixed; bottom: 0; left: 0; right: 0; background: rgba(255,255,255,0.95); border-top: 1px solid #e5e7eb; padding: 16px 20px; }
.input-form { max-width: 800px; margin: 0 auto; display: flex; gap: 10px; }
.input-form input { flex: 1; padding: 12px 16px; border: 1px solid #d1d5db; border-radius: 12px; font-size: 14px; outline: none; }
.input-form button { padding: 0 24px; background: #2563eb; color: #fff; border: none; border-radius: 12px; font-size: 14px; font-weight: 600; cursor: pointer; }
.input-form button:disabled { opacity: 0.5; cursor: not-allowed; }
.error-toast { position: fixed; bottom: 84px; left: 50%; transform: translateX(-50%); background: #fef2f2; border: 1px solid #fecaca; color: #dc2626; padding: 10px 16px; border-radius: 10px; font-size: 13px; }
</style>
