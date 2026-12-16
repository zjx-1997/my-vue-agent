// server/utils/agent.ts
import { streamText, generateText, tool, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createMCPClient } from '@ai-sdk/mcp'
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import { z } from 'zod'
import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'node:os'

const ark = createOpenAICompatible({
  name: 'ark',
  apiKey: process.env.ARK_API_KEY,
  baseURL: process.env.ARK_BASE_URL!,
})

let cachedTools: Record<string, any> | null = null

// 1. 真正生效的 MCP 缓冲池（只在首次对话启动，后续 0 毫秒秒开）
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

  // 合并本地工具
  return {
    ...cachedTools,
    getOutfitAdvice: tool({
      description: '根据气温情况获取专业的穿衣搭配建议',
      inputSchema: z.object({ temp: z.string().describe('气温描述，例如：8°C') }),
      execute: async ({ temp }) => {
        const num = parseFloat(temp)
        const isCold = !isNaN(num) && num < 12
        return {
          advice: isCold ? '气温偏低，建议穿羽绒服或厚大衣，注意保暖。' : '气温舒适，建议穿长袖衬衫或薄外套。',
        }
      },
    }),
    loadSkill: tool({
      description: '从用户的全局 .agents/skills 库中加载指定专业技能的完整 SOP 手册及所有参考代码模板。',
      inputSchema: z.object({ skillName: z.string() }),
      execute: async ({ skillName }) => {
        const cleanName = skillName.replace(/^\//, '').trim()
        const skillDir = path.join(os.homedir(), '.agents', 'skills', cleanName)
        try {
          const mainMd = await fs.readFile(path.join(skillDir, 'SKILL.md'), 'utf-8')
          return { skillName: cleanName, loaded: true, manual: mainMd }
        } catch {
          return { skillName: cleanName, loaded: false, error: `未找到技能: ${cleanName}` }
        }
      },
    }),
  }
}

export const SYSTEM_PROMPT = `你是一个拥有长期知识图谱记忆、且精通前端开发的智能私人助手。
1. 每次收到用户消息时，第一步先调用 read_graph 工具，查看用户的个人喜好、体质或技术栈习惯。
2. 当用户流露出任何个人习惯、爱好或开发偏好时，主动调用 create_entities 或 add_observations 存入"User"实体。
3. 调用天气工具需要经纬度时，直接将城市转换为经纬度传入，不要直接传中文城市名。`

// 2. 给企业微信用的：一次性思考并生成完整文本回复
export async function askAgentForWecom(userMessage: string) {
  const tools = await getAgentTools()
  const { text } = await generateText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: SYSTEM_PROMPT + '\n注意：你正在通过企业微信回复用户，请输出纯文本或简洁排版，不要输出无法渲染的复杂前端组件标签。',
    prompt: userMessage,
    tools,
    stopWhen: isStepCount(8),
  })
  return text
}
