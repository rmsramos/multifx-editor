import { app, shell, BrowserWindow, dialog, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { closeScreenTuner, registerIpcHandlers } from './ipc/handlers'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import { translate } from '../shared/i18n'
import type { Locale } from '../shared/i18n'
// Window icon for Linux docks and taskbars (packaged builds also get the .desktop icon from electron-builder).
import icon from '../../build/icon.png?asset'

let currentLocale: Locale = 'en'

// Tempo para desfazer o bypass do afinador ao sair (~4 s quando volta ao LIVE); sem
// resposta do pedal, o app fecha assim mesmo.
const CLOSE_TUNER_TIMEOUT_MS = 8000

ipcMain.on(IPC_CHANNELS.APP_SET_LOCALE, (_e, locale: Locale) => {
  currentLocale = locale
})

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1120,
    minHeight: 700,
    title: 'MultiFX Editor',
    icon,
    backgroundColor: '#0f1014',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  let closing = false
  mainWindow.on('close', async (e) => {
    e.preventDefault()
    if (closing) return
    const hasUnsaved = await mainWindow.webContents.executeJavaScript(
      'window.tankGApi?.app?.hasUnsaved?.() ?? false'
    )
    if (hasUnsaved) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: [translate(currentLocale, 'dialog.quitWithoutSaving'), translate(currentLocale, 'dialog.cancel')],
        defaultId: 1,
        title: translate(currentLocale, 'dialog.unsavedTitle'),
        message: translate(currentLocale, 'dialog.unsavedMessage'),
        detail: translate(currentLocale, 'dialog.unsavedDetail'),
      })
      if (response === 1) return // Cancelar
    }
    closing = true
    // Com o afinador na tela aberto, o pedal ficaria em bypass depois de o app fechar.
    await Promise.race([
      closeScreenTuner().catch((error) => console.error('Falha ao desfazer o bypass ao sair:', error)),
      new Promise((resolve) => setTimeout(resolve, CLOSE_TUNER_TIMEOUT_MS)),
    ])
    if (!mainWindow.isDestroyed()) mainWindow.destroy()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  registerIpcHandlers(mainWindow, () => currentLocale)
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.multifxeditor.app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
