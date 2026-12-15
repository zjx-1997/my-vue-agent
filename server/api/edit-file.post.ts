import fs from 'node:fs/promises'
import path from 'node:path'

const AUDIT_LOG = path.resolve(process.cwd(), 'agent-audit.log')

export default defineEventHandler(async (event) => {
  const { relativePath, searchBlock, replaceBlock, description } = await readBody(event)

  const rootDir = process.cwd()
  const targetPath = path.resolve(rootDir, relativePath)
  if (!targetPath.startsWith(rootDir)) {
    throw createError({ statusCode: 403, message: '安全拦截：禁止修改项目外文件' })
  }

  const originalContent = await fs.readFile(targetPath, 'utf-8')
  if (!originalContent.includes(searchBlock)) {
    throw createError({ statusCode: 400, message: '未在原文件中找到匹配的 searchBlock，请让 AI 重新读取文件后再试。' })
  }

  const updatedContent = originalContent.replace(searchBlock, replaceBlock)
  await fs.writeFile(targetPath, updatedContent, 'utf-8')

  // 👇 自动写入审批审计日志
  const logLine = `[${new Date().toLocaleString()}] [批准局部修改] 文件: ${relativePath} | 说明: ${description || '无'}\n`
  await fs.appendFile(AUDIT_LOG, logLine, 'utf-8')
  console.log('📝 审计日志:', logLine.trim())

  return { success: true, savedPath: relativePath }
})
