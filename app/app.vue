<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useChat } from '@ai-sdk/vue'
import { marked } from 'marked'
import { diffLines  } from 'diff'
import AgentSettingsModal from './components/AgentSettingsModal.vue'
// 1. 封装一个统一的保存历史记录方法
const saveHistory = async () => {
  await $fetch('/api/history', {
    method: 'POST',
    body: { messages: messages.value },
  })
}
const { messages, sendMessage, addToolOutput, status, error } = useChat({ api: '/api/chat',
  onFinish: saveHistory
 })
const input = ref('')
// 1. 自动从 messages 里提取最近读取过的文件内容（用于定位真实行号）
const fileCache = computed(() => {
  const map: Record<string, string> = {}
  for (const m of messages.value) {
    for (const part of m.parts || []) {
      if (part.type === 'tool-readCurrentFile' && part.state === 'output-available' && part.output?.content) {
        map[part.output.relativePath] = part.output.content
      }
    }
  }
  return map
})
// 2. 升级版逐行 Diff 计算：自动匹配原文件真实起止行号！
const getLineDiffWithNumbers = (relativePath = '', oldStr = '', newStr = '') => {
  // 计算这段 searchBlock 在原文件中的真实起始行号
  let startLine = 1
  const fullContent = fileCache.value[relativePath]
  if (fullContent && oldStr) {
    const idx = fullContent.indexOf(oldStr)
    if (idx !== -1) {
      startLine = fullContent.slice(0, idx).split('\n').length
    }
  }

  const changes = diffLines(oldStr, newStr)
  const lines: Array<{ type: 'add' | 'del' | 'same'; oldNum: number | string; newNum: number | string; text: string }> = []

  let oldLine = startLine
  let newLine = startLine

  for (const part of changes) {
    const type = part.added ? 'add' : part.removed ? 'del' : 'same'
    const partLines = part.value.replace(/\n$/, '').split('\n')

    for (const line of partLines) {
      if (type === 'same') {
        lines.push({ type, oldNum: oldLine++, newNum: newLine++, text: line })
      } else if (type === 'del') {
        lines.push({ type, oldNum: oldLine++, newNum: '', text: line })
      } else {
        lines.push({ type, oldNum: '', newNum: newLine++, text: line })
      }
    }
  }

  const endLine = startLine + oldStr.split('\n').length - 1
  return {
    lineRange: fullContent ? `第 ${startLine} ~ ${endLine} 行` : '',
    lines,
  }
}
const handleSubmit = () => {
  if (!input.value.trim() || status.value !== 'ready') return
  sendMessage({ text: input.value })
  input.value = ''
}
// 4. 在你的两个审批按钮方法里，传上 description，并在最后调一下 await saveHistory()
const handleApproveWrite = async (toolCallId: string, args: any, approved: boolean) => {
  if (!approved) {
    addToolOutput({ tool: 'proposeWriteVueFile', toolCallId, output: { approved: false, message: '用户拒绝了本次文件写入。' } })
    await saveHistory() // 拒绝状态也保存进历史！
    return
  }
  try {
    const res = await $fetch('/api/write-file', {
      method: 'POST',
      body: { relativePath: args.relativePath, code: args.code, description: args.description },
    })
    addToolOutput({ tool: 'proposeWriteVueFile', toolCallId, output: { approved: true, savedPath: res.savedPath } })
  } catch (err: any) {
    addToolOutput({ tool: 'proposeWriteVueFile', toolCallId, output: { approved: false, message: `写入失败: ${err.message}` } })
  }
  await saveHistory() // 批准状态同步保存进历史！
}

const handleApproveEdit = async (toolCallId: string, args: any, approved: boolean) => {
  if (!approved) {
    addToolOutput({ tool: 'proposeEditFile', toolCallId, output: { approved: false, message: '用户拒绝了局部修改。' } })
    await saveHistory()
    return
  }
  try {
    const res = await $fetch('/api/edit-file', {
      method: 'POST',
      body: { relativePath: args.relativePath, searchBlock: args.searchBlock, replaceBlock: args.replaceBlock, description: args.description },
    })
    addToolOutput({ tool: 'proposeEditFile', toolCallId, output: { approved: true, savedPath: res.savedPath } })
  } catch (err: any) {
    addToolOutput({ tool: 'proposeEditFile', toolCallId, output: { approved: false, message: err.data?.message || err.message } })
  }
  await saveHistory()
}
// 计算逐行 Git Diff 结构
const getLineDiff = (oldStr = '', newStr = '') => {
  const changes = diffLines(oldStr, newStr)
  const lines: Array<{ type: 'add' | 'del' | 'same'; text: string }> = []

  for (const part of changes) {
    const type = part.added ? 'add' : part.removed ? 'del' : 'same'
    // 按换行拆分，去掉末尾空行
    const partLines = part.value.replace(/\n$/, '').split('\n')
    for (const line of partLines) {
      lines.push({ type, text: line })
    }
  }
  return lines
}
// 替换你原来的 renderMarkdown 函数：
const renderMarkdown = (text: string) => {
  if (!text) return ''

  // 防卡崩核心保护：如果正在流式输出中，且内容包含代码块或超过 800 字，暂不做全量正则解析，避免 CPU 100% 卡死
  const hasUnclosedCodeBlock = (text.match(/```/g) || []).length % 2 !== 0
  if (status.value !== 'ready' && (hasUnclosedCodeBlock || text.length > 800)) {
    // 简单转义 HTML 标签，安全流畅展示流式打字机效果
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>')
  }

  // 输出彻底完成后，再一次性渲染成精致 Markdown
  return marked.parse(text, { breaks: true })
}
// 3. （可选）加一个清空记录按钮的方法
const clearHistory = async () => {
  await $fetch('/api/history', { method: 'DELETE' })
  messages.value = []
}
const globalSkills = ref<Array<{ name: string; description: string }>>([])
// 3. 页面打开/刷新时，自动还原上次的聊天记录和所有卡片
onMounted(async () => {
  const saved = await $fetch<any[]>('/api/history')
  if (saved && saved.length > 0) {
    messages.value = saved
  }
  globalSkills.value = await $fetch('/api/skills')
})
const showSlashMenu = computed(() => /^\/[^\s]*$/.test(input.value))
const filteredSkills = computed(() => {
  if (!showSlashMenu.value) return []
  const kw = input.value.slice(1).toLowerCase()
  return globalSkills.value.filter(
    (s) => s.name.toLowerCase().includes(kw) || s.description.toLowerCase().includes(kw)
  )
})
// 3. 点击选中某个全局技能，自动填入输入框
const selectSkill = (skillName: string) => {
  input.value = `/${skillName} `
}
const showSettings = ref(false)

</script>

<template>
  <div class="chat-page">
    <header class="header">
      <div class="title">🤖 豆包 + 长记忆 MCP 智能私人助手</div>
      <span class="status-badge" :class="{ busy: status !== 'ready' }">
        {{ status === 'ready' ? '● 就绪' : '● 推理中...' }}
      </span>
      <button v-if="messages.length > 0" type="button" class="clear-btn" @click="clearHistory">
        🗑️ 清空记录
      </button>
      <button @click="showSettings = true">⚙️ 模型与插件</button>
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
              <!-- 代码写入人工审批卡片 (偷师 dsh 核心机制) -->
              <div v-else-if="part.type === 'tool-proposeWriteVueFile'" class="card-wrapper">
                <div class="approval-card">
                  <div class="approval-header">
                    <span>📝 <strong>本地文件写入申请：</strong><code>{{ part.input?.relativePath }}</code></span>
                  </div>
                  <p class="approval-desc">{{ part.input?.description }}</p>

                  <!-- 代码预览框 -->
                  <pre class="code-preview"><code>{{ part.input?.code }}</code></pre>

                  <!-- 状态 A：等待你点击批准或拒绝 -->
                  <div v-if="part.state === 'input-available'" class="approval-actions">
                    <button type="button" class="btn-approve" @click="handleApproveWrite(part.toolCallId, part.input, true)">
                      ✅ 批准写入本地
                    </button>
                    <button type="button" class="btn-reject" @click="handleApproveWrite(part.toolCallId, part.input, false)">
                      ❌ 拒绝
                    </button>
                  </div>

                  <!-- 状态 B：你已经处理完了 -->
                  <div v-else-if="part.state === 'output-available'" class="approval-result">
                    {{ part.output?.approved ? `🎉 已成功写入本地文件：${part.output.savedPath}` : `🚫 ${part.output?.message}` }}
                  </div>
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

              <!-- 局部精准修改 Diff 审批卡片 -->
              <div v-else-if="part.type === 'tool-proposeEditFile'" class="card-wrapper">
                <div class="approval-card">
                  <div class="approval-header">
                    <span>✂️ <strong>局部代码修改：</strong><code>{{ part.input?.relativePath }}</code></span>
                    <!-- 右上角醒目展示真实行号区间 -->
                    <span
        v-if="getLineDiffWithNumbers(part.input?.relativePath, part.input?.searchBlock, part.input?.replaceBlock).lineRange"
        class="line-range-badge"
      >
        📍 {{ getLineDiffWithNumbers(part.input?.relativePath, part.input?.searchBlock, part.input?.replaceBlock).lineRange }}
                    </span>
                  </div>
                  <p class="approval-desc">{{ part.input?.description }}</p>

                  <!-- 带左右真实行号的 Git Diff 视图 -->
                  <div class="git-diff-box">
                    <div
                      v-for="(line, lIdx) in getLineDiffWithNumbers(part.input?.relativePath, part.input?.searchBlock, part.input?.replaceBlock).lines"
                      :key="lIdx"
                      class="diff-line"
                      :class="line.type"
                    >
                      <span class="diff-num">{{ line.oldNum }}</span>
                      <span class="diff-num">{{ line.newNum }}</span>
                      <span class="diff-sign">{{ line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ' }}</span>
                      <span class="diff-code">{{ line.text }}</span>
                    </div>
                  </div>

                  <div v-if="part.state === 'input-available'" class="approval-actions">
                    <button type="button" class="btn-approve" @click="handleApproveEdit(part.toolCallId, part.input, true)">✅ 批准局部修改</button>
                    <button type="button" class="btn-reject" @click="handleApproveEdit(part.toolCallId, part.input, false)">❌ 拒绝</button>
                  </div>
                  <div v-else-if="part.state === 'output-available'" class="approval-result">
                    {{ part.output?.approved ? `🎉 已精准局部更新：${part.output.savedPath}` : `🚫 ${part.output?.message}` }}
                  </div>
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
        <!-- 👇 输入 "/" 自动弹出的全局技能检索浮层 -->
      <div v-if="showSlashMenu && filteredSkills.length > 0" class="slash-popover">
        <div class="slash-header">⚡ 全局 .agent/skills 技能库（点击选择）</div>
        <div
          v-for="skill in filteredSkills"
          :key="skill.name"
          class="slash-item"
          @click="selectSkill(skill.name)"
        >
          <span class="slash-name">/{{ skill.name }}</span>
          <span class="slash-desc">{{ skill.description }}</span>
        </div>
      </div>
      <form @submit.prevent="handleSubmit" class="input-form">
        <input v-model="input" placeholder="自然聊天即可，例如：我喜欢户外摄影和极简穿搭，明天去北京冷不冷？" :disabled="status !== 'ready'" />
        <button type="submit" :disabled="status !== 'ready' || !input.trim()">{{ status === 'ready' ? '发送' : '思考中...' }}</button>
      </form>
    </footer>
    <AgentSettingsModal v-if="showSettings" @close="showSettings = false" />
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
.approval-card { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 12px; padding: 14px; }
.approval-header { font-size: 13px; color: #0f172a; margin-bottom: 6px; }
.approval-desc { font-size: 12px; color: #475569; margin: 0 0 10px; }
.code-preview { background: #1e293b; color: #e2e8f0; padding: 12px; border-radius: 8px; font-size: 12px; max-height: 220px; overflow: auto; margin: 0 0 12px; }
.approval-actions { display: flex; gap: 10px; }
.btn-approve { background: #16a34a; color: #fff; border: none; padding: 6px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }
.btn-reject { background: #ef4444; color: #fff; border: none; padding: 6px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }
.approval-result { font-size: 12px; font-weight: 600; color: #0f172a; }
.git-diff-box {
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  margin-bottom: 12px;
}
.diff-line {
  display: flex;
  padding: 2px 10px;
  white-space: pre;
}
.diff-line.same {
  color: #64748b; /* 没改的上下文行：低调灰色 */
}
.diff-line.del {
  background-color: #fee2e2; /* 删除行：Git 经典浅红底 */
  color: #991b1b;
}
.diff-line.add {
  background-color: #dcfce7; /* 新增行：Git 经典浅绿底 */
  color: #166534;
}
.diff-sign {
  width: 18px;
  flex-shrink: 0;
  user-select: none;
  font-weight: bold;
}
.slash-popover {
  max-width: 800px;
  margin: 0 auto 8px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.08);
  max-height: 240px;
  overflow-y: auto;
}
.slash-header {
  font-size: 11px;
  color: #64748b;
  padding: 8px 14px;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
  font-weight: 600;
}
.slash-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  cursor: pointer;
  border-bottom: 1px solid #f1f5f9;
  font-size: 13px;
}
.slash-item:hover {
  background: #eff6ff;
}
.slash-name {
  font-weight: 700;
  color: #2563eb;
  font-family: monospace;
}
.slash-desc {
  color: #64748b;
  font-size: 12px;
  max-width: 65%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
