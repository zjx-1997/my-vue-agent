import fs from 'node:fs/promises'
import path from 'node:path'

export default defineEventHandler(async (event) => {
  const { relativePath, code } = await readBody(event)

  // 安全锁：限制只能写入当前项目目录内
  const rootDir = process.cwd()
  const targetPath = path.resolve(rootDir, relativePath)
  if (!targetPath.startsWith(rootDir)) {
    throw createError({ statusCode: 403, message: '安全拦截：禁止写入项目根目录以外的路径！' })
  }

  // 自动创建不存在的文件夹（如 components/）
  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  await fs.writeFile(targetPath, code, 'utf-8')

  return { success: true, savedPath: relativePath }
})
