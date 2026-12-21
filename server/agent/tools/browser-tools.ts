import { tool } from 'ai'
import { z } from 'zod'
import { getBrowserPage, getPageSnapshot, closeBrowser } from '../browser-service'

export const browserTools = {
  browser_open: tool({
    description: '在本地浏览器中打开指定 URL 网页，并返回页面标题、正文摘要及可交互元素的数字编号列表',
    inputSchema: z.object({
      url: z.string().describe('完整的网页地址，必须包含 http:// 或 https://'),
    }),
    execute: async ({ url }) => {
      try {
        const page = await getBrowserPage()
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 })
        await page.waitForTimeout(1000)
        const snapshot = await getPageSnapshot(page)
        return { success: true, ...snapshot }
      } catch (err: any) {
        return { success: false, error: `打开网页失败: ${err.message}` }
      }
    },
  }),

  browser_read: tool({
    description: '重新读取当前浏览器页面的最新内容和可交互元素编号（页面跳转或滚动后调用）',
    inputSchema: z.object({}),
    execute: async () => {
      try {
        const page = await getBrowserPage()
        const snapshot = await getPageSnapshot(page)
        return { success: true, ...snapshot }
      } catch (err: any) {
        return { success: false, error: err.message }
      }
    },
  }),

  browser_click: tool({
    description: '点击页面上指定数字编号（[id]）的按钮或链接，并返回点击后的最新页面状态',
    inputSchema: z.object({
      elementId: z.string().describe('元素列表方括号里的数字编号，例如 "12"'),
    }),
    execute: async ({ elementId }) => {
      try {
        const page = await getBrowserPage()
        const locator = page.locator(`[data-zjx-id="${elementId}"]`).first()
        await locator.click({ timeout: 5000 })
        await page.waitForTimeout(1200)
        const snapshot = await getPageSnapshot(page)
        return { success: true, clickedId: elementId, ...snapshot }
      } catch (err: any) {
        return { success: false, error: `点击元素 [${elementId}] 失败: ${err.message}` }
      }
    },
  }),

  browser_type: tool({
    description: '在指定数字编号（[id]）的输入框中填入文本，可选择是否自动按回车键搜索/提交',
    inputSchema: z.object({
      elementId: z.string().describe('输入框的元素数字编号，例如 "3"'),
      text: z.string().describe('要输入的文本内容'),
      pressEnter: z.boolean().optional().describe('输入完成后是否自动按回车键（默认 false）'),
    }),
    execute: async ({ elementId, text, pressEnter }) => {
      try {
        const page = await getBrowserPage()
        const locator = page.locator(`[data-zjx-id="${elementId}"]`).first()
        await locator.fill(text, { timeout: 5000 })
        if (pressEnter) {
          await locator.press('Enter')
          await page.waitForTimeout(1500)
        }
        const snapshot = await getPageSnapshot(page)
        return { success: true, typedInto: elementId, ...snapshot }
      } catch (err: any) {
        return { success: false, error: `输入失败: ${err.message}` }
      }
    },
  }),

  browser_scroll: tool({
    description: '向下或向上滚动当前网页以查看更多内容',
    inputSchema: z.object({
      direction: z.enum(['down', 'up']).describe('滚动方向：down 向下，up 向上'),
    }),
    execute: async ({ direction }) => {
      try {
        const page = await getBrowserPage()
        const delta = direction === 'down' ? 700 : -700
        await page.mouse.wheel(0, delta)
        await page.waitForTimeout(600)
        const snapshot = await getPageSnapshot(page)
        return { success: true, ...snapshot }
      } catch (err: any) {
        return { success: false, error: err.message }
      }
    },
  }),

  browser_close: tool({
    description: '关闭当前自动化浏览器窗口',
    inputSchema: z.object({}),
    execute: async () => {
      await closeBrowser()
      return { success: true, message: '浏览器已关闭' }
    },
  }),
}
