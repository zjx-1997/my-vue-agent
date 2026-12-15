import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

// 精准锁定你的真实全局技能路径：C:\Users\zhoujingxia\.agents\skills
const GLOBAL_SKILLS_DIR = path.join(os.homedir(), '.agents', 'skills')

export default defineEventHandler(async () => {
  const skills: Array<{ name: string; description: string; filePath: string }> = []

  try {
    const entries = await fs.readdir(GLOBAL_SKILLS_DIR, { withFileTypes: true })

    for (const entry of entries) {
      let targetFile = ''
      let skillName = ''

      if (entry.isDirectory()) {
        // 优先查找标准的 SKILL.md
        const skillMd = path.join(GLOBAL_SKILLS_DIR, entry.name, 'SKILL.md')
        try {
          await fs.access(skillMd)
          targetFile = skillMd
          skillName = entry.name
        } catch {}
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        targetFile = path.join(GLOBAL_SKILLS_DIR, entry.name)
        skillName = entry.name.replace(/\.md$/, '')
      }

      if (targetFile) {
        const content = await fs.readFile(targetFile, 'utf-8')
        // 兼容提取 YAML frontmatter 里的 description，或正文第一行描述
        const yamlDescMatch = content.match(/^---[\s\S]*?description:\s*["']?(.+?)["']?\s*\n[\s\S]*?---/)
        const firstLine = yamlDescMatch
          ? yamlDescMatch[1]
          : content
              .replace(/^---[\s\S]*?---\s*/, '')
              .split('\n')
              .map((l) => l.replace(/^[#>*-\s]+/, '').trim())
              .find(Boolean) || '全局专业技能'

        skills.push({
          name: skillName,
          description: firstLine.slice(0, 80),
          filePath: targetFile,
        })
      }
    }
  } catch (err) {
    console.error('读取全局技能失败:', err)
  }

  return skills
})
