// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false }, // 桌面打包版关闭底部 DevTools 悬浮条更美观
  vite: {
    server: {
      allowedHosts: true,
    },
  },
  nitro: {
    externals: {
      external: ['playwright-core'],
    },
  },
})
