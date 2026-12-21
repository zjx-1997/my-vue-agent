import { loadDynamicPlugins } from '../../agent/plugin-loader'

export default defineEventHandler(async () => {
  const { pluginMetas } = await loadDynamicPlugins()
  return { plugins: pluginMetas }
})
