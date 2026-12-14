<script setup lang="ts">
import { ref } from 'vue'
import { useChat } from '@ai-sdk/vue'

const input = ref('')
// 一行代码接管多轮对话状态、流式接收、loading 状态（默认请求 /api/chat）
const { messages, sendMessage, status } = useChat()

const isLoading = computed(() => status.value === 'submitted' || status.value === 'streaming')

function handleSend() {
  if (!input.value.trim() || isLoading.value) return
  sendMessage({ text: input.value })
  input.value = ''
}
</script>

<template>
  <div style="max-width: 640px; margin: 40px auto; font-family: sans-serif;">
    <div v-for="m in messages" :key="m.id" style="margin-bottom: 24px; padding: 12px; border-radius: 8px; background: #f9fafb;">
      <strong>{{ m.role === 'user' ? '🧑 我：' : '🤖 豆包 Agent：' }}</strong>

      <!-- 核心：遍历消息的每一个结构化片段 (parts) -->
      <div v-for="(part, idx) in m.parts" :key="idx" style="margin-top: 8px;">

        <!-- 1. 深度思考过程：渲染成可折叠的 <details> 思考框 -->
        <details v-if="part.type === 'reasoning'" open style="background: #eef2ff; padding: 8px 12px; border-radius: 6px; font-size: 13px; color: #4f46e5;">
          <summary style="cursor: pointer; font-weight: bold;">💭 思考过程</summary>
          <div style="white-space: pre-wrap; margin-top: 6px;">{{ part.text }}</div>
        </details>

        <!-- 2. 天气工具调用：根据状态渲染 Loading 或精美的 Vue 天气卡片！ -->
        <div v-else-if="part.type === 'tool-getWeather'" style="margin: 8px 0;">
          <div v-if="part.state !== 'output-available'" style="color: #6b7280; font-size: 13px;">
            ⏳ 正在查询 {{ part.input?.city }} 的实时天气...
          </div>
          <!-- 工具执行完毕，直接渲染结构化天气卡片（这里可以换成你自己的 <WeatherCard /> 组件） -->
          <div v-else style="display: flex; align-items: center; gap: 16px; background: linear-gradient(135deg, #3b82f6, #60a5fa); color: white; padding: 16px; border-radius: 12px; box-shadow: 0 4px 12px rgba(59,130,246,0.2);">
            <span style="font-size: 36px;">{{ part.output.icon }}</span>
            <div>
              <div style="font-size: 18px; font-weight: bold;">{{ part.output.city }} · {{ part.output.weather }}</div>
              <div style="font-size: 24px; font-weight: bold; margin: 4px 0;">{{ part.output.temp }}</div>
              <div style="font-size: 12px; opacity: 0.9;">风力：{{ part.output.wind }}</div>
            </div>
          </div>
        </div>

        <!-- 3. 穿衣建议工具：渲染成提示标签 -->
        <div v-else-if="part.type === 'tool-getOutfitAdvice' && part.state === 'output-available'" style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 8px 12px; font-size: 13px; color: #92400e;">
          👔 <strong>穿衣参考：</strong>{{ part.output.advice }}
        </div>

        <!-- 4. 普通文本回复 -->
        <div v-else-if="part.type === 'text'" style="white-space: pre-wrap; line-height: 1.6;">
          {{ part.text }}
        </div>

      </div>
    </div>

    <!-- 输入框 -->
    <div style="display: flex; gap: 8px; margin-top: 24px;">
      <input
        v-model="input"
        @keyup.enter="handleSend"
        placeholder="试试问：明天去北京和深圳出差，天气怎么样？该穿什么？"
        style="flex: 1; padding: 10px; border: 1px solid #d1d5db; border-radius: 6px;"
      />
      <button @click="handleSend" :disabled="isLoading" style="padding: 10px 20px; background: #2563eb; color: white; border: none; border-radius: 6px; cursor: pointer;">
        {{ isLoading ? '思考中...' : '发送' }}
      </button>
    </div>
  </div>
</template>
