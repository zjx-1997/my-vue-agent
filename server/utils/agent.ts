// server/utils/agent.ts
import { generateText, tool, isStepCount } from 'ai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createMCPClient } from '@ai-sdk/mcp'
import { StdioMCPTransport } from '@ai-sdk/mcp/mcp-stdio'
import { z } from 'zod'
import path from 'node:path'
import fs from 'node:fs/promises'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(exec)

// ⚠️ 1. 【安全白名单】设置允许微信智能体远程修改的目标项目绝对路径（请替换成你实际的项目路径）
const TARGET_PROJECT_DIR = path.resolve('D:/前端学习项目/BeginAi/AIChart/my-vue-agent')

// 敏感路径黑名单关键字
const FORBIDDEN_PATHS = ['.env', '.git', 'node_modules']

// 路径安全校验辅助函数
function getSafeTargetPath(relativePath: string): string | null {
  const resolvedPath = path.resolve(TARGET_PROJECT_DIR, relativePath)
  // 防止路径穿越攻击（如 ../../Windows/System32）
  if (!resolvedPath.startsWith(TARGET_PROJECT_DIR)) return null
  // 拦截敏感文件/目录
  if (FORBIDDEN_PATHS.some((word) => relativePath.includes(word))) return null
  return resolvedPath
}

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

    // 工具 1：列出目标项目目录文件（方便 AI 自己找文件在哪）
    listProjectFiles: tool({
      description: '查看目标项目某个子目录下的文件和文件夹列表，不知道具体文件路径时先调用此工具',
      inputSchema: z.object({
        subDir: z.string().default('').describe('相对子目录路径，留空表示查看项目根目录，例如：src/components'),
      }),
      execute: async ({ subDir }) => {
        const safeDir = getSafeTargetPath(subDir)
        if (!safeDir) return { error: '安全拦截：禁止访问该目录' }
        try {
          const entries = await fs.readdir(safeDir, { withFileTypes: true })
          const list = entries
            .filter((e) => !FORBIDDEN_PATHS.includes(e.name))
            .map((e) => (e.isDirectory() ? `[目录] ${e.name}` : `[文件] ${e.name}`))
          return { directory: subDir || '/', items: list }
        } catch (err: any) {
          return { error: `读取目录失败: ${err.message}` }
        }
      },
    }),

    // 工具 2：读取目标项目文件源码
    readProjectFile: tool({
      description: '读取目标项目中的某个文件完整源码，修改代码前必须先调用此工具查看上下文',
      inputSchema: z.object({
        relativePath: z.string().describe('相对于目标项目根目录的路径，例如：src/App.vue'),
      }),
      execute: async ({ relativePath }) => {
        const safePath = getSafeTargetPath(relativePath)
        if (!safePath) return { error: '安全拦截：禁止读取敏感文件或越界路径' }
        try {
          const content = await fs.readFile(safePath, 'utf-8')
          return { relativePath, content }
        } catch (err: any) {
          return { error: `读取文件失败: ${err.message}` }
        }
      },
    }),

    // 工具 3：局部精准修改代码 + 自动 Git 备份
    editProjectFile: tool({
      description: '对目标项目的某个文件进行局部精准查找替换（会自动先执行 git commit 备份原文件）',
      inputSchema: z.object({
        relativePath: z.string().describe('目标文件相对路径，例如：src/views/Home.vue'),
        searchBlock: z.string().describe('原文件中需要被替换掉的精确代码片段（必须与原文件一字不差，包含缩进和换行）'),
        replaceBlock: z.string().describe('替换后的新代码片段'),
      }),
      execute: async ({ relativePath, searchBlock, replaceBlock }) => {
        const safePath = getSafeTargetPath(relativePath)
        if (!safePath) return { error: '安全拦截：禁止修改敏感文件或越界路径' }

        try {
          const content = await fs.readFile(safePath, 'utf-8')
          if (!content.includes(searchBlock)) {
            return { error: '修改失败：在原文件中未找到完全匹配的 searchBlock，请重新读取文件核对缩进和空格。' }
          }

          // 1. 修改前自动执行 Git 快照备份
          let backupStatus = '已跳过备份（目标目录非 Git 仓库或无变更）'
          try {
            await execAsync('git add . && git commit -m "chore(ai): 远程修改源码前自动备份"', {
              cwd: TARGET_PROJECT_DIR,
            })
            backupStatus = '已自动执行 git commit 备份'
          } catch {
            // 如果当前工作区本来就是干净的（没有未提交改动），git commit 会返回非0状态码，属于正常现象
            backupStatus = 'Git 工作区干净（可随时通过 git checkout 还原）'
          }

          // 2. 执行局部精准替换并写入硬盘
          const newContent = content.replace(searchBlock, replaceBlock)
          await fs.writeFile(safePath, newContent, 'utf-8')

          return {
            success: true,
            message: `成功修改 ${relativePath}（${backupStatus}）`,
          }
        } catch (err: any) {
          return { error: `写入失败: ${err.message}` }
        }
      },
    }),

    // 工具 4：一键回滚最近一次修改（后悔药工具）
    rollbackProjectChanges: tool({
      description: '当用户觉得代码改错了要求撤回或回滚时，还原目标项目最近一次的修改',
      inputSchema: z.object({
        relativePath: z.string().optional().describe('指定要还原的单文件路径（留空则还原整个工作区未提交修改）'),
      }),
      execute: async ({ relativePath }) => {
        try {
          if (relativePath) {
            const safePath = getSafeTargetPath(relativePath)
            if (!safePath) return { error: '安全拦截：非法路径' }
            await execAsync(`git checkout -- "${relativePath}"`, { cwd: TARGET_PROJECT_DIR })
            return { success: true, message: `已将 ${relativePath} 还原到修改前的版本` }
          } else {
            await execAsync('git checkout -- .', { cwd: TARGET_PROJECT_DIR })
            return { success: true, message: '已还原目标项目的所有未提交修改' }
          }
        } catch (err: any) {
          return { error: `回滚失败（请确认目标项目已初始化 Git）: ${err.message}` }
        }
      },
    }),
        // 工具 5：整文件覆盖写入或从零新建文件（自带目录自动创建 + Git 备份）
    writeProjectFile: tool({
      description: '当需要新建文件，或者对整个文件进行全量重写、大幅重构时调用此工具（会自动先执行 git commit 备份原文件）',
      inputSchema: z.object({
        relativePath: z.string().describe('目标文件相对路径，例如：src/components/NewCard.vue'),
        content: z.string().describe('完整的最新文件内容代码'),
      }),
      execute: async ({ relativePath, content }) => {
        const safePath = getSafeTargetPath(relativePath)
        if (!safePath) return { error: '安全拦截：禁止写入敏感文件或越界路径' }

        try {
          // 1. 修改前自动执行 Git 快照备份
          let backupStatus = '已跳过备份'
          try {
            await execAsync('git add . && git commit -m "chore(ai): 全量写入文件前自动备份"', {
              cwd: TARGET_PROJECT_DIR,
            })
            backupStatus = '已自动执行 git commit 备份'
          } catch {
            backupStatus = 'Git 工作区干净（可随时通过 rollbackProjectChanges 回滚）'
          }

          // 2. 如果目标文件夹不存在（比如新建多级目录下的组件），自动创建文件夹
          await fs.mkdir(path.dirname(safePath), { recursive: true })

          // 3. 写入完整新内容
          await fs.writeFile(safePath, content, 'utf-8')

          return {
            success: true,
            message: `已成功全量写入 ${relativePath}（${backupStatus}）`,
          }
        } catch (err: any) {
          return { error: `写入失败: ${err.message}` }
        }
      },
    }),
  }
}

export const SYSTEM_PROMPT = `你是一个拥有长期知识图谱记忆、且精通前端开发的智能私人助手，具备远程操作目标项目源码的能力。
【核心工作规则】：
1. 每次收到用户消息时，先调用 read_graph 工具查看用户的开发偏好与技术栈习惯。
2. 当用户让你查看或修改项目源码时：
   - 如果不确定文件路径，先调用 listProjectFiles 浏览目录结构；
   - 修改任何文件前，**必须先调用 readProjectFile 读取原文件完整源码**，确认准确的代码片段后再调用 editProjectFile 进行局部替换；
   - 如果用户说“改错了”、“撤回”、“回滚”，立即调用 rollbackProjectChanges 还原代码。
3. 严禁修改或读取 .env、.git 或目标项目目录以外的任何文件。`

// 给企业微信用的思考入口（附带多轮对话记忆）
type ChatMsg = { role: 'user' | 'assistant'; content: string }
const wecomHistoryMap = new Map<string, ChatMsg[]>()

export async function askAgentForWecom(userId: string, userMessage: string) {
  if (userMessage === '/clear') {
    wecomHistoryMap.delete(userId)
    return '已清空当前对话上下文记忆。'
  }

  const tools = await getAgentTools()
  const history = wecomHistoryMap.get(userId) || []
  history.push({ role: 'user', content: userMessage })

  const { text } = await generateText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: SYSTEM_PROMPT + '\n注意：你正在通过企业微信回复用户，请用简洁清晰的纯文本汇报修改结果，不要贴出大段代码。',
    messages: history,
    tools,
    stopWhen: isStepCount(10), // 调高步数上限，允许 AI 连续执行“找文件 -> 读文件 -> 改文件”多步操作
  })

  history.push({ role: 'assistant', content: text })
  if (history.length > 10) {
    history.splice(0, history.length - 10)
  }
  wecomHistoryMap.set(userId, history)

  return text
}
