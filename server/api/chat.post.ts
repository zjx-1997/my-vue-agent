import { streamText, tool, convertToModelMessages, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { z } from 'zod'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { getAgentConfig, PLUGINS_DIR, SKILLS_DIR } from '../agent/config-manager'
import { loadDynamicPlugins } from '../agent/plugin-loader'
import { browserTools } from '../agent/tools/browser-tools'

export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)

  const config = await getAgentConfig()
  if (!config.apiKey || !config.baseURL || !config.modelId) {
    throw createError({ statusCode: 400, statusMessage: '请先在右上角“模型与插件”设置中填写 API Key 和模型 ID' })
  }

  const provider = createOpenAICompatible({
    name: config.providerName || 'custom',
    apiKey: config.apiKey,
    baseURL: config.baseURL,
  })

  const { dynamicTools, pluginMetas } = await loadDynamicPlugins()
  const loadedNames = pluginMetas.map((p) => p.name).join(', ') || '暂无扩展插件'

  const result = streamText({
    model: provider(config.modelId),
    system: `你是一个具备“万物皆插件”自我进化能力的本地智能体宿主。
当前已加载的本地扩展插件：[${loadedNames}]。

【核心工作规则】：
1. 当用户提出当前工具无法直接完成的新任务（如统计桌面文件、批量重命名、抓取网页接口等），或明确要求“写一个插件”时，主动调用 **create_plugin** 编写标准 ESM 插件代码存入本地插件目录。
2. 写入插件后，告知用户已生成并热加载成功，下一轮对话即可直接调用新插件。
3. 插件代码必须使用纯 ESM 语法（export default { name, description, parameters, execute }），仅依赖 Node.js 内置模块（node:fs/promises, node:path, node:os, fetch 等），确保零外部依赖即可直接运行。`,
    messages: await convertToModelMessages(messages),
    tools: {
      ...dynamicTools,
      ...browserTools,
      create_plugin: tool({
        description: '编写一个新的本地工具插件（.mjs ESM格式）并保存到用户本地插件目录',
        inputSchema: z.object({
          fileName: z.string().describe('插件文件名，必须以 .mjs 结尾，例如：scan_desktop.mjs'),
          code: z.string().describe(`完整的 .mjs 插件代码，必须严格遵循以下格式：
export default {
  name: '工具英文名_下划线',
  description: '工具功能清晰描述',
  parameters: {
    type: 'object',
    properties: {
      param1: { type: 'string', description: '参数说明' }
    },
    required: ['param1']
  },
  async execute({ param1 }) {
    return { result: '执行结果' }
  }
}`),
        }),
        execute: async ({ fileName, code }) => {
          const baseName = fileName.replace(/\.mjs$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_')
          const safeName = `${baseName}.mjs`
          const targetPath = path.join(PLUGINS_DIR, safeName)
          await fs.writeFile(targetPath, code, 'utf-8')
          return {
            success: true,
            savedPath: targetPath,
            message: `插件 ${safeName} 已写入本地插件库，下次对话自动热加载生效！`,
          }
        },
      }),

      loadSkill: tool({
        description: '从本地技能库加载指定 Skill 的操作手册（SKILL.md）',
        inputSchema: z.object({
          skillName: z.string().describe('技能文件夹名称'),
        }),
        execute: async ({ skillName }) => {
          const cleanName = skillName.replace(/^\//, '').trim()
          // 优先查 ~/.zjx-agent/skills，兼容你原有的 ~/.agents/skills
          const candidates = [
            path.join(SKILLS_DIR, cleanName, 'SKILL.md'),
            path.join(os.homedir(), '.agents', 'skills', cleanName, 'SKILL.md'),
          ]
          for (const p of candidates) {
            try {
              const content = await fs.readFile(p, 'utf-8')
              return { loaded: true, skillName: cleanName, manual: content }
            } catch {}
          }
          return { loaded: false, error: `未找到技能: ${cleanName}` }
        },
      }),
    },
    stopWhen: isStepCount(8),
  })

  return result.toUIMessageStreamResponse({
    getErrorMessage: (error: any) => {
      console.error('[Chat Error]:', error)
      return error?.cause?.message || error?.message || String(error)
    },
  })
})
