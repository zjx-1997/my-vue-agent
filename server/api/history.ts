import fs from 'node:fs/promises'
import path from 'node:path'

const HISTORY_FILE = path.resolve(process.cwd(), 'chat-history.json')

export default defineEventHandler(async (event) => {
  if (event.method === 'GET') {
    try {
      const data = await fs.readFile(HISTORY_FILE, 'utf-8')
      return JSON.parse(data)
    } catch {
      return []
    }
  }

  if (event.method === 'POST') {
    const { messages } = await readBody(event)
    await fs.writeFile(HISTORY_FILE, JSON.stringify(messages, null, 2), 'utf-8')
    return { success: true }
  }

  if (event.method === 'DELETE') {
    await fs.writeFile(HISTORY_FILE, '[]', 'utf-8')
    return { success: true }
  }
})
