<script setup lang="ts">
const emit = defineEmits<{ (e: 'close'): void }>()
const DS_URL = 'https://' + 'https://deepseek.com'
const ARK_URL = 'https://' + 'https://volces.com' + '/api/v3'
const OLLAMA_URL = 'http://' + '127.0.0.1:11434' + '/v1'
const form = reactive({
  providerName: 'DeepSeek',
  baseURL: DS_URL,
  apiKey: '',
  modelId: 'deepseek-chat',
})
const plugins = ref<{ fileName: string; name: string; description: string }[]>([])
const saving = ref(false)
const tip = ref('')
const testing = ref(false)
const testResult = ref<{ success: boolean; message: string } | null>(null)
const showKey = ref(false)
const presets = [
  { label: 'DeepSeek 官方', providerName: 'DeepSeek', baseURL: DS_URL, modelId: 'deepseek-chat' },
  { label: '火山引擎豆包', providerName: 'Volcengine', baseURL: ARK_URL, modelId: 'ep-你的接入点ID' },
  { label: '本地 Ollama', providerName: 'Ollama', baseURL: OLLAMA_URL, modelId: 'qwen2.5:7b' },
]

function applyPreset(p: (typeof presets)[0]) {
  form.providerName = p.providerName
  form.baseURL = p.baseURL
  form.modelId = p.modelId
  testResult.value = null
}

async function handleTest() {
  testing.value = true
  testResult.value = null
  try {
    testResult.value = await $fetch('/api/settings/test', {
      method: 'POST',
      body: form,
    })
  } catch (err: any) {
    testResult.value = { success: false, message: err.message }
  } finally {
    testing.value = false
  }
}

async function loadData() {
  const [cfgRes, pluginRes] = await Promise.all([
    $fetch<any>('/api/settings/config'),
    $fetch<any>('/api/plugins/list'),
  ])
  if (cfgRes) {
    form.providerName = cfgRes.providerName || 'DeepSeek'
    form.baseURL = cfgRes.baseURL || DS_URL
    form.apiKey = cfgRes.apiKey || ''
    form.modelId = cfgRes.modelId || 'deepseek-chat'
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
        <input v-model="form.baseURL" :placeholder="DS_URL" />

        <label>API Key 密钥</label>
        <div class="key-field">
          <input
            v-model="form.apiKey"
            :type="showKey ? 'text' : 'password'"
            placeholder="sk-xxxxxx（本地 Ollama 可随便填）"
          />
          <button type="button" class="eye-btn" @click="showKey = !showKey">
            {{ showKey ? '🙈 隐藏' : '👁️ 查看' }}
          </button>
        </div>

        <label>模型 ID (Model ID)</label>
        <input v-model="form.modelId" placeholder="deepseek-chat 或 ep-xxxxxx" />

        <div class="action-row">
          <button class="test-btn" type="button" :disabled="testing" @click="handleTest">
            {{ testing ? '测试中...' : '🔌 测试连接' }}
          </button>
          <button class="save-btn" :disabled="saving" @click="handleSave">
            {{ saving ? '保存中...' : '保存模型配置' }}
          </button>
        </div>
        <p v-if="testResult" :class="testResult.success ? 'tip-ok' : 'tip-err'">
          {{ testResult.message }}
        </p>
        <p v-if="tip" class="tip-ok">{{ tip }}</p>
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
.test-btn { background: #f3f4f6; color: #1f2937; border: 1px solid #d1d5db; padding: 8px 14px; border-radius: 6px; cursor: pointer; }
.tip-ok { font-size: 13px; color: #059669; margin-top: 8px; }
.tip-err { font-size: 13px; color: #dc2626; margin-top: 8px; word-break: break-all; }
.sub-hint { font-size: 12px; color: #6b7280; margin: 4px 0 10px; }
.empty-box { background: #f3f4f6; padding: 12px; border-radius: 8px; font-size: 13px; color: #4b5563; }
.plugin-item { border: 1px solid #e5e7eb; padding: 10px; border-radius: 8px; margin-bottom: 8px; }
.plugin-title { font-weight: 600; font-size: 14px; }
.plugin-title span { font-weight: normal; font-size: 12px; color: #6b7280; }
.plugin-desc { font-size: 13px; color: #4b5563; margin-top: 4px; }
.key-field { position: relative; display: flex; align-items: center; }
.key-field input { padding-right: 76px; }
.eye-btn { position: absolute; right: 6px; border: 1px solid #d1d5db; background: #f9fafb; border-radius: 4px; padding: 4px 8px; font-size: 12px; cursor: pointer; color: #374151; }

</style>
