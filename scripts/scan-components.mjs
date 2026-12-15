import fs from 'node:fs/promises'
import path from 'node:path'

// 1. 你的几十个项目总目录
const TARGET_ROOT = 'D:\\项目三组'
const DB_FILE = path.resolve(process.cwd(), 'my-components-db.json')

// 自动读取你根目录的 .env 环境变量
async function loadEnv() {
  try {
    const envText = await fs.readFile(path.resolve(process.cwd(), '.env'), 'utf-8')
    for (const line of envText.split('\n')) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/)
      if (match) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
    }
  } catch {
    console.warn('⚠️ 未找到 .env 文件，请确保环境变量已配置')
  }
}

// 递归寻找所有 components 目录下的 .vue 文件
async function findComponentFiles(dir, results = []) {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return results
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      // 跳过无关巨型目录
      if (['node_modules', '.git', 'dist', '.nuxt', '.output'].includes(entry.name)) continue
      await findComponentFiles(fullPath, results)
    } else if (entry.isFile() && entry.name.endsWith('.vue')) {
      // 只收录路径中包含 components 的 Vue 组件
      if (fullPath.toLowerCase().includes(`${path.sep}components${path.sep}`)) {
        results.push(fullPath)
      }
    }
  }
  return results
}

// 调用豆包给乱起名的组件生成一句话摘要与标签
async function analyzeComponent(filePath, codeSnippet) {
  const res = await fetch(`${process.env.ARK_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.ARK_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.ARK_MODEL_ID,
      messages: [
        {
          role: 'system',
          content:
            '你是资深Vue前端架构师。请根据组件代码片段，用简短中文总结它的核心UI功能，并判断是否为可复用的通用组件。严格只返回纯JSON格式：{"summary":"一句话功能描述","tags":["标签1","标签2"],"isReusable":true}',
        },
        {
          role: 'user',
          content: `文件路径: ${filePath}\n代码前60行:\n${codeSnippet}`,
        },
      ],
      temperature: 0.2,
    }),
  })

  const data = await res.json()
  const raw = data.choices?.[0]?.message?.content || '{}'
  const jsonMatch = raw.match(/\{[\s\S]*\}/)
  return jsonMatch ? JSON.parse(jsonMatch[0]) : { summary: '未知Vue组件', tags: [], isReusable: true }
}

async function main() {
  await loadEnv()
  console.log(`🔍 开始扫描 ${TARGET_ROOT} 下的所有 components 组件...`)

  // 加载已有索引（支持断点续传，已扫描过的不会重复花钱）
  let db = []
  try {
    db = JSON.parse(await fs.readFile(DB_FILE, 'utf-8'))
  } catch {}
  const existingPaths = new Set(db.map((item) => item.filePath))

  const allFiles = await findComponentFiles(TARGET_ROOT)
  console.log(`📦 共发现 ${allFiles.length} 个组件文件，已索引 ${existingPaths.size} 个。`)

  for (let i = 0; i < allFiles.length; i++) {
    const filePath = allFiles[i]
    if (existingPaths.has(filePath)) continue

    try {
      const content = await fs.readFile(filePath, 'utf-8')
      // 跳过超过 40KB 的巨型文件（通常是业务死页面）
      if (content.length > 40000) continue

      // 只取前 60 行，极度省 Token
      const snippet = content.split('\n').slice(0, 60).join('\n')
      // 提取所属项目名称（D:\项目三组\xxx\... 中的 xxx）
      const relative = path.relative(TARGET_ROOT, filePath)
      const projectName = relative.split(path.sep)[0] || '未知项目'

      console.log(`[${i + 1}/${allFiles.length}] 正在分析: ${projectName} -> ${path.basename(filePath)}`)
      const info = await analyzeComponent(filePath, snippet)

      db.push({
        projectName,
        fileName: path.basename(filePath),
        filePath,
        summary: info.summary || '通用组件',
        tags: info.tags || [],
        isReusable: info.isReusable !== false,
      })

      // 每扫描一个就实时保存，随时中断也不丢进度
      await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2), 'utf-8')
    } catch (err) {
      console.error(`❌ 跳过异常文件 ${filePath}:`, err.message)
    }
  }

  console.log(`✅ 全部扫描完成！共沉淀 ${db.length} 个组件到 my-components-db.json`)
}

main()
