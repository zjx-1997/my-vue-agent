import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

export const AGENT_HOME_DIR = path.join(os.homedir(), '.zjx-agent')
export const PLUGINS_DIR = path.join(AGENT_HOME_DIR, 'plugins')
export const SKILLS_DIR = path.join(AGENT_HOME_DIR, 'skills')
export const CONFIG_FILE = path.join(AGENT_HOME_DIR, 'config.json')

export interface AgentConfig {
  providerName: string
  baseURL: string
  apiKey: string
  modelId: string
}

export async function ensureAgentDirs() {
  await fs.mkdir(PLUGINS_DIR, { recursive: true })
  await fs.mkdir(SKILLS_DIR, { recursive: true })
}

export async function getAgentConfig(): Promise<AgentConfig> {
  await ensureAgentDirs()
  try {
    const raw = await fs.readFile(CONFIG_FILE, 'utf-8')
    return JSON.parse(raw)
  } catch {
    return {
      providerName: '火山引擎豆包',
      baseURL: process.env.ARK_BASE_URL || 'https://volces.com',
      apiKey: process.env.ARK_API_KEY || '',
      modelId: process.env.ARK_MODEL_ID || '',
    }
  }
}

export async function saveAgentConfig(config: AgentConfig) {
  await ensureAgentDirs()
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8')
}
