import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import fs from 'node:fs/promises'
import path from 'node:path'

const DB_FILE = path.resolve(process.cwd(), 'my-components-db.json')

// 1. 初始化你的私有 MCP 服务
const server = new McpServer({
  name: 'my-vue-components-mcp',
  version: '1.0.0',
})

// 2. 工具一：本地关键词检索组件（0 Token 消耗，毫秒级返回）
server.registerTool(
  'search_my_components',
  {
    description: '在用户的几十个历史Vue项目中搜索可复用的通用组件（支持中文功能关键词、标签或项目名）',
    inputSchema: {
      keyword: z.string().describe('搜索关键词，例如：表格、分页、上传、弹窗、图表、导出'),
    },
  },
  async ({ keyword }) => {
    try {
      const db = JSON.parse(await fs.readFile(DB_FILE, 'utf-8'))
      const kw = keyword.toLowerCase().trim()

      // 本地内存匹配摘要、标签、文件名和项目名
      const matches = db
        .filter(
          (item) =>
            item.summary.toLowerCase().includes(kw) ||
            item.fileName.toLowerCase().includes(kw) ||
            item.projectName.toLowerCase().includes(kw) ||
            item.tags.some((t) => t.toLowerCase().includes(kw))
        )
        .slice(0, 6) // 最多返回最匹配的 6 条，省 Token

      if (matches.length === 0) {
        return { content: [{ type: 'text', text: `未找到包含关键词 "${keyword}" 的历史组件。` }] }
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(matches, null, 2) }],
      }
    } catch {
      return { content: [{ type: 'text', text: '组件索引库尚未生成，请先运行扫描脚本。' }] }
    }
  }
)

// 3. 工具二：按路径读取某个历史组件的完整源码
server.registerTool(
  'read_component_code',
  {
    description: '根据 search_my_components 返回的 filePath，读取该历史 Vue 组件的完整源码以便复用或改造',
    inputSchema: {
      filePath: z.string().describe('组件的完整本地绝对路径'),
    },
  },
  async ({ filePath }) => {
    try {
      const code = await fs.readFile(filePath, 'utf-8')
      return {
        content: [{ type: 'text', text: code }],
      }
    } catch (err) {
      return { content: [{ type: 'text', text: `读取文件失败: ${err.message}` }] }
    }
  }
)

// 4. 启动本地进程通信管道
const transport = new StdioServerTransport()
await server.connect(transport)
