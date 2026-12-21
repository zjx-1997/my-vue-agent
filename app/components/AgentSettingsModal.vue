<script setup lang="ts">
const emit = defineEmits<{ (e: 'close'): void }>()

const form = reactive({
  providerName: 'DeepSeek',
  baseURL: 'https://deepseek.com',
  apiKey: '',
  modelId: 'deepseek-chat',
})
const plugins = ref<{ fileName: string; name: string; description: string }[]>([])
const saving = ref(false)
const tip = ref('')

const presets = [
  { label: 'DeepSeek 官方', providerName: 'DeepSeek', baseURL: 'https://deepseek.com', modelId: 'deepseek-chat' },
  { label: '火山引擎豆包', providerName: 'Volcengine', baseURL: 'https://volces.com', modelId: 'ep-你的接入点ID' },
  { label: '本地 Ollama', providerName: 'Ollama', baseURL: 'http://127.0.0', modelId: 'qwen2.5:7b' },
]

function applyPreset(p: (typeof presets)[0]) {
  form.providerName = p.providerName
  form.baseURL = p.baseURL
  form.modelId = p.modelId
}

async function loadData() {
  const [cfgRes, pluginRes] = await Promise.all([
    $fetch<any>('/api/settings/config'),
    $fetch<any>('/api/plugins/list'),
  ])
  if (cfgRes) {
    form.providerName = cfgRes.providerName || 'DeepSeek'
    form.baseURL = cfgRes.baseURL || ''
    form.apiKey = cfgRes.apiKey || ''
    form.modelId = cfgRes.modelId || ''
  }
  plugins.value = pluginRes?.plugins || []
}

async function handleSave() {
  saving.value = true
  tip.value = ''
  try {
    await $fetch('/api/settings/config', { method: 'POST', body: form })
    tip.value = '✅ 已保存到本地 ~/.zjx-agent/config.json'
  } finally {
    saving.value = false
  }
}

onMounted(loadData)
</script>

<template>
  <div class="modal-mask" @click.self="emit('close')">
    <div class="modal-card">
      <div class="modal-header">
        <h3>⚙️ 模型配置与本地插件库</h3>
        <button class="close-btn" @click="emit('close')">✕</button>
      </div>

      <div class="section">
        <div class="preset-bar">
          <span>快捷模板：</span>
          <button v-for="p in presets" :key="p.label" type="button" class="preset-btn" @click="applyPreset(p)">
            {{ p.label }}
          </button>
        </div>

        <label>接口地址 (Base URL)</label>
        <input v-model="form.baseURL" placeholder="https://deepseek.com" />

        <label>API Key 密钥</label>
        <input v-model="form.apiKey" type="password" placeholder="sk-xxxxxx（本地 Ollama 可随便填）" />

        <label>模型 ID (Model ID)</label>
        <input v-model="form.modelId" placeholder="deepseek-chat 或 ep-xxxxxx" />

        <div class="action-row">
          <button class="save-btn" :disabled="saving" @click="handleSave">
            {{ saving ? '保存中...' : '保存模型配置' }}
          </button>
          <span v-if="tip" class="tip-text">{{ tip }}</span>
        </div>
      </div>

      <div class="section">
        <h4>🧩 本地已热加载插件 ({{ plugins.length }})</h4>
        <p class="sub-hint">目录：用户主目录/.zjx-agent/plugins/（可直接让 AI 编写新插件）</p>
        <div v-if="plugins.length === 0" class="empty-box">
          暂无插件，试着对 AI 说：“帮我写一个统计我桌面文件数量的插件”
        </div>
        <div v-else class="plugin-list">
          <div v-for="item in plugins" :key="item.fileName" class="plugin-item">
            <div class="plugin-title">{{ item.name }} <span>({{ item.fileName }})</span></div>
            <div class="plugin-desc">{{ item.description }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center; z-index: 999; }
.modal-card { background: #fff; width: 540px; max-width: 92vw; max-height: 85vh; overflow-y: auto; border-radius: 12px; padding: 20px; box-shadow: 0 12px 32px rgba(0,0,0,0.18); }
.modal-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #eee; padding-bottom: 12px; margin-bottom: 16px; }
.close-btn { background: none; border: none; font-size: 18px; cursor: pointer; }
.section { margin-bottom: 20px; }
.preset-bar { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; font-size: 13px; flex-wrap: wrap; }
.preset-btn { padding: 4px 10px; border: 1px solid #d1d5db; border-radius: 6px; background: #f9fafb; cursor: pointer; font-size: 12px; }
label { display: block; font-size: 13px; font-weight: 600; margin: 10px 0 4px; color: #374151; }
input { width: 100%; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 6px; box-sizing: border-box; }
.action-row { display: flex; align-items: center; gap: 12px; margin-top: 14px; }
.save-btn { background: #2563eb; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; }
.tip-text { font-size: 13px; color: #059669; }
.sub-hint { font-size: 12px; color: #6b7280; margin: 4px 0 10px; }
.empty-box { background: #f3f4f6; padding: 12px; border-radius: 8px; font-size: 13px; color: #4b5563; }
.plugin-item { border: 1px solid #e5e7eb; padding: 10px; border-radius: 8px; margin-bottom: 8px; }
.plugin-title { font-weight: 600; font-size: 14px; }
.plugin-title span { font-weight: normal; font-size: 12px; color: #6b7280; }
.plugin-desc { font-size: 13px; color: #4b5563; margin-top: 4px; }
</style>
