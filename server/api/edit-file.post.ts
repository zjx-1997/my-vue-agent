import fs from 'node:fs/promises'
import path from 'node:path'

export default defineEventHandler(async (event) => {
  const { relativePath, searchBlock, replaceBlock } = await readBody(event)

  const rootDir = process.cwd()
  const targetPath = path.resolve(rootDir, relativePath)
  if (!targetPath.startsWith(rootDir)) {
    throw createError({ statusCode: 403, message: '安全拦截：禁止修改项目外文件' })
  }

  const originalContent = await fs.readFile(targetPath, 'utf-8')
  if (!originalContent.includes(searchBlock)) {
    throw createError({ statusCode: 400, message: '未在原文件中找到匹配的 searchBlock，请让 AI 重新读取文件后再试。' })
  }

  // 精准局部替换并写回硬盘
  const updatedContent = originalContent.replace(searchBlock, replaceBlock)
  await fs.writeFile(targetPath, updatedContent, 'utf-8')

  return { success: true, savedPath: relativePath }
})
