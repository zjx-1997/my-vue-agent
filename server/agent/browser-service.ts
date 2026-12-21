import { chromium, type BrowserContext, type Page } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { AGENT_HOME_DIR } from './config-manager'

let context: BrowserContext | null = null
let activePage: Page | null = null

// 自动探测用户本机已安装的 Edge 或 Chrome（支持 Windows / macOS）
function findLocalBrowserPath(): string | undefined {
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
        ]
      : [
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        ]
  return candidates.find((p) => fs.existsSync(p))
}

// 获取或启动有界面的本地浏览器实例（用户可实时看到 AI 操作过程）
export async function getBrowserPage(): Promise<Page> {
  if (activePage && !activePage.isClosed()) return activePage

  const executablePath = findLocalBrowserPath()
  if (!executablePath) {
    throw new Error('未在本机检测到 Edge 或 Chrome 浏览器，请先安装其中任意一款。')
  }

  // 使用独立持久化目录，保留登录态与 Cookie
  const userDataDir = path.join(AGENT_HOME_DIR, 'browser-profile')
  fs.mkdirSync(userDataDir, { recursive: true })

  context = await chromium.launchPersistentContext(userDataDir, {
    executablePath,
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: ['--disable-blink-features=AutomationControlled'],
  })

  const pages = context.pages()
  activePage = pages.length > 0 ? pages[0] : await context.newPage()
  return activePage
}

// 抓取当前页面摘要：提取正文 + 为所有可点击/可输入元素打上 [data-zjx-id] 编号
export async function getPageSnapshot(page: Page) {
  await page.waitForLoadState('domcontentloaded')

  return await page.evaluate(() => {
    document.querySelectorAll('[data-zjx-id]').forEach((el) => el.removeAttribute('data-zjx-id'))

    const els = Array.from(document.querySelectorAll('a, button, input, textarea, select, [role="button"], [onclick]'))
    const items: string[] = []
    let counter = 1

    for (const el of els) {
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue

      const id = String(counter++)
      el.setAttribute('data-zjx-id', id)

      const tag = el.tagName.toLowerCase()
      const text = (el as HTMLElement).innerText?.trim().replace(/\s+/g, ' ').slice(0, 40) || ''
      const placeholder = el.getAttribute('placeholder') || ''
      const ariaLabel = el.getAttribute('aria-label') || ''
      const label = [text, placeholder, ariaLabel].filter(Boolean).join(' | ')

      if (label || tag === 'input' || tag === 'textarea') {
        items.push(`[${id}] <${tag}> ${label}`)
      }
    }

    return {
      title: document.title,
      url: window.location.href,
      interactiveElements: items.slice(0, 80).join('\n'),
      pageText: document.body.innerText.replace(/\n{3,}/g, '\n\n').trim().slice(0, 3500),
    }
  })
}

export async function closeBrowser() {
  if (context) {
    await context.close()
    context = null
    activePage = null
  }
}
