const { app, BrowserWindow, shell } = require('electron')
const path = require('path')
const http = require('http')

let mainWindow = null
const PORT = 34567 // 使用冷门端口防止与用户本地3000端口冲突

// 轮询等待内置 Nitro 服务启动就绪
function waitForServer(url, retries = 30) {
  return new Promise((resolve, reject) => {
    const check = (left) => {
      http
        .get(url, (res) => {
          resolve()
        })
        .on('error', () => {
          if (left <= 0) reject(new Error('内置服务启动超时'))
          else setTimeout(() => check(left - 1), 300)
        })
    }
    check(retries)
  })
}

async function createWindow() {
  // 1. 如果是打包后的正式版，在后台静默启动 Nuxt 打包出的 Nitro 服务
  if (app.isPackaged) {
    process.env.NITRO_PORT = String(PORT)
    process.env.NITRO_HOST = '127.0.0.1'
    const serverEntry = path.join(process.resourcesPath, 'nuxt-output', 'server', 'index.mjs')
    await import(`file://${serverEntry.replace(/\\/g, '/')}`)
  }

  const targetUrl = app.isPackaged ? `http://127.0.0.1:${PORT}` : 'http://localhost:3000'
  await waitForServer(targetUrl)

  // 2. 创建原生桌面窗口
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    title: 'ZJX Harness - 万能本地智能体宿主',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  })

  await mainWindow.loadURL(targetUrl)

  // 外部链接自动调用系统默认浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
}

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
