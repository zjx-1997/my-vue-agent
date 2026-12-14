<script setup lang="ts">
import { ref } from 'vue'
import { useChat } from '@ai-sdk/vue'
import { marked } from 'marked'

const { messages, sendMessage, status, error } = useChat({
  api: '/api/chat',
})

const input = ref('')

const handleSubmit = () => {
  if (!input.value.trim() || status.value !== 'ready') return
  sendMessage({ text: input.value })
  input.value = ''
}

const renderMarkdown = (text: string) => {
  return marked.parse(text || '', { breaks: true })
}
</script>

<template>
  <div class="chat-page">
    <!-- 顶部栏 -->
    <header class="header">
      <div class="title">
        <span>🤖</span>
        <span>豆包 + MCP 智能出行穿衣助手</span>
      </div>
      <span class="status-badge" :class="{ busy: status !== 'ready' }">
        {{ status === 'ready' ? '● 就绪' : '● 推理中...' }}
      </span>
    </header>

    <!-- 空状态快捷词 -->
    <div v-if="messages.length === 0" class="empty-state">
      <p>试试先告诉我你的穿衣偏好，再问我真实城市的天气：</p>
      <div class="quick-prompts">
        <button type="button" @click="input = '记住，我特别怕冷，低于15度就必须穿厚羽绒服。'">
          “记住，我特别怕冷，低于15度就必须穿厚羽绒服。”
        </button>
        <button type="button" @click="input = '明天去福州出差，天气如何？该怎么穿衣服？'">
          “明天去福州出差，天气如何？该怎么穿衣服？”
        </button>
      </div>
    </div>

    <!-- 消息列表区 -->
    <main class="message-list">
      <div
        v-for="m in messages"
        :key="m.id"
        class="message-row"
        :class="m.role === 'user' ? 'is-user' : 'is-agent'"
      >
        <div class="sender-name">{{ m.role === 'user' ? '我' : '豆包 Agent' }}</div>

        <div class="bubble">
          <!-- 用户纯文本 -->
          <template v-if="m.role === 'user'">
            <template v-for="(part, idx) in m.parts" :key="idx">
              <span v-if="part.type === 'text'">{{ part.text }}</span>
            </template>
          </template>

          <!-- Agent 富文本与卡片 -->
          <div v-else class="agent-parts">
            <template v-for="(part, index) in m.parts" :key="index">
              <!-- 1. 思考过程折叠框 -->
              <details v-if="part.type === 'reasoning'" class="reasoning-box">
                <summary>💭 思考过程（点击展开/收起）</summary>
                <div class="reasoning-content">{{ part.text }}</div>
              </details>

              <!-- 2. 专属长期记忆写入卡片 -->
              <div v-else-if="part.type === 'tool-saveMemory'" class="card-wrapper">
                <div v-if="part.state !== 'output-available'" class="loading-bar purple">
                  🧠 正在将你的偏好写入长期记忆...
                </div>
                <div v-else class="memory-card">
                  🧠 <strong>已写入长期记忆：</strong>{{ part.output?.fact }}
                </div>
              </div>

              <!-- 3. 专属穿衣建议卡片 -->
              <div v-else-if="part.type === 'tool-getOutfitAdvice'" class="card-wrapper">
                <div v-if="part.state !== 'output-available'" class="loading-bar amber">
                  👔 正在分析气温并生成穿衣建议...
                </div>
                <div v-else class="outfit-card">
                  <div class="card-title">💡 穿衣搭配建议</div>
                  <div class="card-body">{{ part.output?.advice }}</div>
                </div>
              </div>

              <!-- 4. 外部 MCP 工具通用状态条 (放在具体工具后面兜底) -->
              <div v-else-if="part.type.startsWith('tool-')" class="card-wrapper">
                <div v-if="part.state === 'output-error'" class="mcp-bar error">
                  ⚠️ <strong>MCP 工具 ({{ part.type.replace('tool-', '') }}) 重试中：</strong>正在自动调整参数格式...
                </div>
                <div v-else-if="part.state !== 'output-available'" class="mcp-bar loading">
                  🔌 正在调用外部 MCP 工具：<strong>{{ part.type.replace('tool-', '') }}</strong>...
                </div>
                <div v-else class="mcp-bar success">
                  ✅ 已通过 MCP 工具 <strong>({{ part.type.replace('tool-', '') }})</strong> 获取实时气象数据
                </div>
              </div>

              <!-- 5. Markdown 正文 -->
              <div
                v-else-if="part.type === 'text'"
                class="markdown-body"
                v-html="renderMarkdown(part.text)"
              ></div>
            </template>
          </div>
        </div>
      </div>
    </main>

    <!-- 错误提示 -->
    <div v-if="error" class="error-toast">❌ 请求出错：{{ error.message }}</div>

    <!-- 底部固定输入框 -->
    <footer class="input-bar">
      <form @submit.prevent="handleSubmit" class="input-form">
        <input
          v-model="input"
          placeholder="输入问题，例如：记住我怕冷 / 明天去福州出差天气如何？"
          :disabled="status !== 'ready'"
        />
        <button type="submit" :disabled="status !== 'ready' || !input.trim()">
          {{ status === 'ready' ? '发送' : '思考中...' }}
        </button>
      </form>
    </footer>
  </div>
</template>

<style scoped>
/* 全局容器 */
.chat-page {
  max-width: 800px;
  margin: 0 auto;
  padding: 24px 20px 100px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #1f2937;
}

/* 顶部栏 */
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 16px;
  margin-bottom: 24px;
  border-bottom: 1px solid #e5e7eb;
}
.title {
  font-size: 20px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 8px;
}
.status-badge {
  font-size: 12px;
  padding: 4px 12px;
  border-radius: 999px;
  background: #eff6ff;
  color: #2563eb;
  font-weight: 500;
}
.status-badge.busy {
  background: #fef3c7;
  color: #d97706;
}

/* 空状态 */
.empty-state {
  text-align: center;
  padding: 60px 0;
  color: #6b7280;
  font-size: 14px;
}
.quick-prompts {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
}
.quick-prompts button {
  background: #f3f4f6;
  border: 1px solid #e5e7eb;
  padding: 8px 16px;
  border-radius: 20px;
  font-size: 13px;
  color: #374151;
  cursor: pointer;
  transition: all 0.2s;
}
.quick-prompts button:hover {
  background: #e5e7eb;
}

/* 消息列表 */
.message-list {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.message-row {
  display: flex;
  flex-direction: column;
}
.message-row.is-user {
  align-items: flex-end;
}
.message-row.is-agent {
  align-items: flex-start;
}
.sender-name {
  font-size: 12px;
  color: #9ca3af;
  margin-bottom: 6px;
  padding: 0 4px;
}

/* 气泡样式 */
.bubble {
  padding: 16px;
  border-radius: 16px;
  max-width: 90%;
  line-height: 1.6;
  font-size: 14px;
}
.is-user .bubble {
  background: #2563eb;
  color: #ffffff;
  border-top-right-radius: 4px;
}
.is-agent .bubble {
  background: #ffffff;
  border: 1px solid #e5e7eb;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  border-top-left-radius: 4px;
  width: 100%;
  box-sizing: border-box;
}
.agent-parts {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 思考过程折叠框 */
.reasoning-box {
  background: #eef2ff;
  border: 1px solid #e0e7ff;
  border-radius: 10px;
  padding: 10px 14px;
  font-size: 12px;
  color: #3730a3;
}
.reasoning-box summary {
  cursor: pointer;
  font-weight: 600;
  user-select: none;
}
.reasoning-content {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid #c7d2fe;
  white-space: pre-wrap;
  color: #4338ca;
  line-height: 1.5;
}

/* 专属记忆卡片 */
.memory-card {
  background: #f5f3ff;
  border: 1px solid #ddd6fe;
  color: #5b21b6;
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 13px;
}
.loading-bar.purple {
  background: #f5f3ff;
  border: 1px solid #ddd6fe;
  color: #6d28d9;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 12px;
}

/* 专属穿衣卡片 */
.outfit-card {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #78350f;
  padding: 14px 16px;
  border-radius: 12px;
}
.card-title {
  font-weight: 700;
  color: #92400e;
  margin-bottom: 4px;
}
.loading-bar.amber {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #b45309;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 12px;
}

/* MCP 工具状态条 */
.mcp-bar {
  padding: 10px 14px;
  border-radius: 10px;
  font-size: 12px;
}
.mcp-bar.loading {
  background: #eff6ff;
  border: 1px solid #bfdbfe;
  color: #1d4ed8;
}
.mcp-bar.success {
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  color: #065f46;
}
.mcp-bar.error {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
}

/* Markdown 正文排版 */
.markdown-body :deep(h3) {
  font-size: 16px;
  font-weight: 700;
  margin: 14px 0 8px;
  color: #111827;
}
.markdown-body :deep(h3:first-child) {
  margin-top: 0;
}
.markdown-body :deep(p) {
  margin: 0 0 8px;
}
.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  padding-left: 20px;
  margin: 0 0 10px;
}
.markdown-body :deep(li) {
  margin-bottom: 4px;
}

/* 底部输入框 */
.input-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(8px);
  border-top: 1px solid #e5e7eb;
  padding: 16px 20px;
}
.input-form {
  max-width: 800px;
  margin: 0 auto;
  display: flex;
  gap: 10px;
}
.input-form input {
  flex: 1;
  padding: 12px 16px;
  border: 1px solid #d1d5db;
  border-radius: 12px;
  font-size: 14px;
  outline: none;
}
.input-form input:focus {
  border-color: #2563eb;
}
.input-form button {
  padding: 0 24px;
  background: #2563eb;
  color: #ffffff;
  border: none;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}
.input-form button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.error-toast {
  position: fixed;
  bottom: 84px;
  left: 50%;
  transform: translateX(-50%);
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #dc2626;
  padding: 10px 16px;
  border-radius: 10px;
  font-size: 13px;
}
</style>
