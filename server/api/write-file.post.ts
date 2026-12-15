import fs from 'node:fs/promises'
import path from 'node:path'

const AUDIT_LOG = path.resolve(process.cwd(), 'agent-audit.log')

export default defineEventHandler(async (event) => {
  const { relativePath, code, description } = await readBody(event)

  const rootDir = process.cwd()
  const targetPath = path.resolve(rootDir, relativePath)
  if (!targetPath.startsWith(rootDir)) {
    throw createError({ statusCode: 403, message: '安全拦截：禁止写入项目根目录以外的路径！' })
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  await fs.writeFile(targetPath, code, 'utf-8')

  // 👇 自动写入审批审计日志
  const logLine = `[${new Date().toLocaleString()}] [批准全量写入] 文件: ${relativePath} | 说明: ${description || '无'}\n`
  await fs.appendFile(AUDIT_LOG, logLine, 'utf-8')
  console.log('📝 审计日志:', logLine.trim())

  return { success: true, savedPath: relativePath }
})
