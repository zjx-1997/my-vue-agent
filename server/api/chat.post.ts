import { streamText, tool, convertToModelMessages, isStepCount } from 'ai'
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

async function getAllMcpTools() {
  // 如果已经启动过，直接秒级返回缓存的工具，0 毫秒延迟！
  if (cachedTools) return cachedTools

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
  return cachedTools
}
export default defineEventHandler(async (event) => {
  const { messages } = await readBody(event)
  // 2. 这里调用缓冲池方法，直接秒拿所有 MCP 工具！
  const mcpTools = await getAllMcpTools()
  const isWin = process.platform === 'win32'
  const npxCmd = isWin ? 'npx.cmd' : 'npx'
  // 1. 启动你自研的 Vue 组件库检索 MCP
  const vueMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: 'node',
      args: [path.resolve(process.cwd(), 'mcp/vue-components-mcp.mjs')],
    }),
  })

  // 2. 启动天气 MCP
  const weatherMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: npxCmd,
      args: ['-y', '@dangahagan/weather-mcp'],
      env: { ...process.env, WEATHER_UNITS: 'metric' },
    }),
  })

  // 3. 启动长记忆 MCP
  const memoryMcp = await createMCPClient({
    transport: new StdioMCPTransport({
      command: npxCmd,
      args: ['-y', '@modelcontextprotocol/server-memory'],
      env: {
        ...process.env,
        MEMORY_FILE_PATH: path.resolve(process.cwd(), 'knowledge-graph.json'),
      },
    }),
  })

  // 并行拉取三个 MCP 的工具（省时间）
  const [vueTools, weatherTools, memoryTools] = await Promise.all([
    vueMcp.tools(),
    weatherMcp.tools(),
    memoryMcp.tools()
  ])

  const result = streamText({
    model: ark(process.env.ARK_MODEL_ID!),
    system: `你是一个拥有长期知识图谱记忆、且精通前端开发的智能私人助手。
【核心工作规则】：
1. 每次收到用户消息时，**第一步先调用 read_graph 工具**，查看用户的个人喜好、体质或技术栈习惯。
2. 当用户流露出任何个人习惯、爱好或开发偏好时，主动调用 create_entities 或 add_observations 存入"User"实体。
3. 当用户让你**查找历史组件、参考旧项目代码或编写 Vue 业务组件**时，务必先调用 search_my_components 搜索他的历史组件库，找到匹配项后调用 read_component_code 读取源码再按需求改写。
4. 调用天气工具需要经纬度时，直接将城市转换为经纬度传入，不要直接传中文城市名。
5.调用 proposeWriteVueFile 提交代码后，聊天正文只需一句话总结即可，严禁在正文中再次贴出完整代码！
6. 修改现有文件时，必须先调用 readCurrentFile 读取原文件，再用 proposeEditFile 提交局部替换块进行审批，尽量避免全量覆盖。
`,
    messages: await convertToModelMessages(messages),
    tools: {
      ...vueTools,     // ✅ 挂载你自研的组件库检索工具
      ...weatherTools, // ✅ 挂载天气工具
      ...memoryTools,  // ✅ 挂载长记忆工具
      getOutfitAdvice: tool({
        description: '根据气温情况获取专业的穿衣搭配建议',
        inputSchema: z.object({
          temp: z.string().describe('气温描述，例如：8°C'),
        }),
        execute: async ({ temp }) => {
          const num = parseFloat(temp)
          const isCold = !isNaN(num) && num < 12
          return {
            advice: isCold ? '气温偏低，建议穿羽绒服或厚大衣，注意保暖。' : '气温舒适，建议穿长袖衬衫或薄外套。',
          }
        },
      }),
    // 在 server/api/chat.post.ts 的 tools 里新增这个工具：
      proposeWriteVueFile: tool({
        description: '申请在当前项目本地写入或修改一个 Vue 组件文件（需要用户点击审批确认后才会真正写入）',
        inputSchema: z.object({
          relativePath: z.string().describe('相对于当前项目根目录的路径，例如：components/NewTable.vue'),
          description: z.string().describe('本次写入或修改的代码功能说明'),
          code: z.string().describe('完整的 Vue 单文件组件代码'),
        }),
        // 注意：这里故意不写 execute！这样 SDK 会把审批权交给前端 Vue 页面
      }),
      // 在 server/api/chat.post.ts 的 tools 里新增这两个工具：
      readCurrentFile: tool({
        description: '读取当前 Nuxt 项目工作目录下的某个文件内容，以便在修改前先了解现有代码结构',
        inputSchema: z.object({
          relativePath: z.string().describe('相对于当前项目根目录的路径，例如：components/AlertTable.vue 或 app.vue'),
        }),
        execute: async ({ relativePath }) => {
          const rootDir = process.cwd()
          const targetPath = path.resolve(rootDir, relativePath)
          if (!targetPath.startsWith(rootDir)) {
            return { error: '安全拦截：禁止读取项目根目录以外的文件' }
          }
          try {
            const content = await import('node:fs/promises').then((fs) => fs.readFile(targetPath, 'utf-8'))
            return { relativePath, content }
          } catch (err: any) {
            return { error: `读取失败: ${err.message}` }
          }
        },
      }),

      proposeEditFile: tool({
        description: '申请对当前项目的某个文件进行局部精准查找替换（需要用户审批确认后执行，比全量重写更省Token且安全）',
        inputSchema: z.object({
          relativePath: z.string().describe('目标文件相对路径，例如：components/AlertTable.vue'),
          description: z.string().describe('本次局部修改的意图说明'),
          searchBlock: z.string().describe('原文件中需要被替换掉的精确代码片段（必须与原文件一字不差）'),
          replaceBlock: z.string().describe('替换后的新代码片段'),
        }),
        // 同样故意不写 execute，交由前端弹出 Diff 审批卡片！
      }),
    },
    stopWhen: isStepCount(8),
    onFinish: async () => {
      // 对话结束统一释放三个 MCP 进程
      await Promise.all([vueMcp.close(), weatherMcp.close(), memoryMcp.close()])
    },
  })

  return result.toUIMessageStreamResponse()
})
