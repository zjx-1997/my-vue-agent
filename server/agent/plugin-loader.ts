import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { tool, jsonSchema } from 'ai'
import { PLUGINS_DIR, ensureAgentDirs } from './config-manager'

export interface LocalPluginMeta {
  fileName: string
  name: string
  description: string
}

export async function loadDynamicPlugins() {
  await ensureAgentDirs()
  const files = await fs.readdir(PLUGINS_DIR)
  const mjsFiles = files.filter((f) => f.endsWith('.mjs'))

  const dynamicTools: Record<string, any> = {}
  const pluginMetas: LocalPluginMeta[] = []

  for (const file of mjsFiles) {
    const fullPath = path.join(PLUGINS_DIR, file)
    try {
      const fileUrl = `${pathToFileURL(fullPath).href}?t=${Date.now()}`
      const mod = await import(fileUrl)
      const plugin = mod.default

      if (plugin?.name && plugin?.description && typeof plugin?.execute === 'function') {
        dynamicTools[plugin.name] = tool({
          description: plugin.description,
          inputSchema: jsonSchema(plugin.parameters || { type: 'object', properties: {} }),
          execute: async (args) => {
            try {
              return await plugin.execute(args)
            } catch (err: any) {
              return { error: `插件 [${plugin.name}] 执行异常: ${err.message}` }
            }
          },
        })

        pluginMetas.push({
          fileName: file,
          name: plugin.name,
          description: plugin.description,
        })
      }
    } catch (err: any) {
      console.error(`加载本地插件 ${file} 失败:`, err.message)
    }
  }

  return { dynamicTools, pluginMetas }
}
