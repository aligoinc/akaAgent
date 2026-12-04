import { setAccountLogSource } from '../../main/services/accountLogService'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { runWithCurrentUser } from '../../main/data/currentUser'
import {
  authenticateZaloRuntimeHandoff,
  authenticateZaloServerClient,
  hasLiveControlRealtimeSession,
  hasLiveZaloServerRealtimeCapability
} from '../../main/data/repositories/serverRuntimeRepository'
import { ZALO_SERVER_IPC } from '../../shared/zaloServerProtocol'
import { installServerFileLogger, takeServerFileLogStats, type ServerFileLogger } from './serverFileLogger'
import { startServerHealthMonitor } from './serverHealthMonitor'
import { configureServerEngineJournal, takeEngineJournalStats } from '../../main/engineAdapters/desktopEngineJournal'
import { takeServerDbRequestStats } from '../../main/data/supabaseClient'
import { ServerRuntimeOwnershipStore } from './serverRuntimeOwnershipStore'
import { ZaloServerGateway } from './zaloServerGateway'
import { ZaloServerRuntimeManager } from './zaloServerRuntimeManager'
import { ZaloServerAdminUpdates } from './zaloServerAdminUpdates'
import { configureServerDatabaseAccess } from './serverDatabaseAccess'

// This process hosts the legacy Zalo Server runtime, including startup recovery.
setAccountLogSource('zalo_server')
// Nhật ký engine v2 trên VPS: synchronous = NORMAL, AKA_AGENT_SERVER_JOURNAL_SYNC=full để trả lại FULL (sự cố 03/12/2026).
const engineJournalSync = configureServerEngineJournal()

let mainWindow: BrowserWindow | null = null
let gateway: ZaloServerGateway | null = null
let runtimeManager: ZaloServerRuntimeManager | null = null
let serverFileLogger: ServerFileLogger | null = null
const adminUpdates = new ZaloServerAdminUpdates(
  () => mainWindow,
  includeEvents => runtimeManager?.getSnapshot(undefined, includeEvents)
)
let clientCountSnapshotTimer: ReturnType<typeof setTimeout> | null = null
let shutdownStarted = false
let shutdownComplete = false

function scheduleClientCountSnapshot(): void {
  if (shutdownStarted) return
  if (clientCountSnapshotTimer) clearTimeout(clientCountSnapshotTimer)
  clientCountSnapshotTimer = setTimeout(() => {
    clientCountSnapshotTimer = null
    if (shutdownStarted) return
    gateway?.broadcastSnapshot()
    adminUpdates.requestSnapshot()
  }, 250)
}

function configureServerDataPath(): string {
  if (process.platform !== 'win32') return app.getPath('userData')
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData'
  const dataPath = join(programData, 'akaAgentServer')
  mkdirSync(dataPath, { recursive: true })
  app.setPath('userData', dataPath)
  return dataPath
}

// Configure the shared ProgramData path before taking Electron's instance lock,
// so different Windows login sessions still contend for the same server instance.
const serverDataPath = configureServerDataPath()
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) app.quit()

function getIconPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '../../../build/icon.png')
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 620,
    show: false,
    title: 'akaAgent Zalo Server',
    icon: getIconPath(),
    backgroundColor: '#090d16',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  window.once('ready-to-show', () => window.show())
  const syncAdminVisibility = (): void => adminUpdates.visibilityChanged()
  window.on('show', syncAdminVisibility)
  window.on('hide', syncAdminVisibility)
  window.on('minimize', syncAdminVisibility)
  window.on('restore', syncAdminVisibility)
  window.webContents.setWindowOpenHandler(details => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })
  window.on('close', event => {
    if (shutdownComplete) return
    event.preventDefault()
    app.quit()
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })
  return window
}

async function loadRenderer(window: BrowserWindow): Promise<void> {
  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    await window.loadURL(process.env.ELECTRON_RENDERER_URL)
    return
  }
  await window.loadFile(join(__dirname, '../renderer/index.html'))
}

async function startServer(): Promise<void> {
  const ownershipStore = new ServerRuntimeOwnershipStore(join(serverDataPath, 'runtime-ownership.json'))
  runtimeManager = new ZaloServerRuntimeManager({
    publishAdminEvent: event => adminUpdates.pushEvent(event),
    notifyAdminSnapshot: () => adminUpdates.requestSnapshot(),
    publishEvent: event => gateway?.publish(event),
    publishLiveEvent: event => gateway?.publishLive(event),
    publishControlEvent: event => gateway?.publishControl(event),
    broadcastSnapshot: () => gateway?.broadcastSnapshot(),
    connectedClientCount: () => gateway?.connectedClientCount || 0,
    listeningAt: () => gateway?.listeningAt || 'http://127.0.0.1:8787',
    ownershipStore
  })
  gateway = new ZaloServerGateway({
    authenticate: async (username, password) => {
      const user = await authenticateZaloServerClient(username, password)
      if (!user) throw new Error('Sai thông tin đăng nhập, gói chưa bật Zalo Server hoặc đã hết hạn')
      // Session authentication stays independent from runtime readiness while
      // a newly enabled staff is waiting for desktop handoff.
      void runtimeManager!.ensureUser(user).catch(error => {
        console.error(`[akaAgent Zalo Server] Cannot ensure staff runtime ${user.staffId}:`, error)
      })
      return { staffId: user.staffId, organizationId: user.organizationId }
    },
    handoffToDesktop: async (username, password) => {
      const user = await authenticateZaloRuntimeHandoff(username, password)
      if (!user) throw new Error('Sai thông tin đăng nhập hoặc gói Zalo đã hết hạn')
      return runWithCurrentUser(user, () => runtimeManager!.handoffToDesktop(user.staffId))
    },
    desktopHandoffReady: async (username, password, expectedModeRevision) => {
      const user = await authenticateZaloServerClient(username, password)
      if (!user) throw new Error('Sai thông tin đăng nhập, gói chưa bật Zalo Server hoặc đã hết hạn')
      return runWithCurrentUser(user, () =>
        runtimeManager!.acceptDesktopHandoffReady(user, expectedModeRevision)
      )
    },
    getSnapshot: staffId => runtimeManager!.getSnapshot(staffId),
    getOperations: staffId => runtimeManager!.getOperations(staffId),
    executeCommand: (staffId, command, args) => runtimeManager!.executeCommand(staffId, command, args),
    cancelPhoneCheck: (staffId, accountId, runId) => runtimeManager!.cancelPhoneCheck(staffId, accountId, runId),
    startControlOperation: (staffId, command, args) => runtimeManager!.startControlOperation(staffId, command, args),
    revalidateControlSession: (staffId, organizationId, sessionId) =>
      hasLiveControlRealtimeSession(staffId, organizationId, sessionId),
    revalidateControlCapability: (staffId, organizationId) =>
      hasLiveZaloServerRealtimeCapability(staffId, organizationId),
    onClientCountChanged: scheduleClientCountSnapshot
  })

  ipcMain.handle(ZALO_SERVER_IPC.GET_SNAPSHOT, () => {
    adminUpdates.visibilityChanged(true)
    return runtimeManager!.getSnapshot()
  })
  ipcMain.handle(ZALO_SERVER_IPC.CLEAR_LOGS, () => {
    // All stores are synchronous so no runtime event can be inserted halfway
    // through the flush. Clear disk first so a file permission failure leaves
    // the visible/in-memory history intact instead of reporting false success.
    serverFileLogger?.clear()
    const clearedThroughSequence = runtimeManager!.clearLogs()
    adminUpdates.clearThrough(clearedThroughSequence)
    gateway?.clearEventBuffers()
    return { clearedThroughSequence }
  })
  await gateway.start()
  await runtimeManager.start()
}

async function shutdown(): Promise<void> {
  if (shutdownStarted) return
  shutdownStarted = true
  adminUpdates.dispose()
  if (clientCountSnapshotTimer) {
    clearTimeout(clientCountSnapshotTimer)
    clientCountSnapshotTimer = null
  }
  console.log('[akaAgent Zalo Server] Graceful shutdown started.')
  try {
    // Start both shutdown barriers immediately. Runtime discovery/commands must
    // stop accepting work even if closing the HTTPS/WSS gateway takes time.
    const gatewayStop = gateway?.stop() ?? Promise.resolve()
    const runtimeStop = runtimeManager?.stop() ?? Promise.resolve()
    const results = await Promise.allSettled([gatewayStop, runtimeStop])
    const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
    if (failed) throw failed.reason
  } catch (error) {
    console.error('[akaAgent Zalo Server] Graceful shutdown failed:', error)
  } finally {
    shutdownComplete = true
    console.log('[akaAgent Zalo Server] Graceful shutdown completed.')
    app.quit()
  }
}

if (gotSingleInstanceLock) {
  serverFileLogger = installServerFileLogger(join(serverDataPath, 'logs', 'server.log'))
  console.log(`[akaAgent Zalo Server] Engine journal synchronous=${engineJournalSync}`)
  // Mỗi phút một dòng [ServerHealth] trong server.log (độ trễ luồng chính, CPU, bộ nhớ, GC, ghi đĩa, HTTP); không gọi DB.
  startServerHealthMonitor({
    sources: {
      logWrites: takeServerFileLogStats,
      journalWrites: takeEngineJournalStats,
      appMetrics: () => (app.isReady() ? app.getAppMetrics() : []),
      dbRequests: takeServerDbRequestStats
    }
  })
  app.commandLine.appendSwitch('disable-background-timer-throttling')

  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })

  app.on('before-quit', event => {
    if (shutdownComplete) return
    event.preventDefault()
    void shutdown()
  })

  app.whenReady().then(async () => {
    electronApp.setAppUserModelId('com.akabiz.zalo-server')
    app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
    try {
      configureServerDatabaseAccess(serverDataPath, app.isPackaged ? process.resourcesPath : undefined)
    } catch (error) {
      console.error('[akaAgent Zalo Server] Backend credential configuration failed.')
      dialog.showErrorBox('Không khởi động được App Server', error instanceof Error ? error.message : 'Không đọc được cấu hình DB máy chủ.')
      app.quit()
      return
    }
    mainWindow = createWindow()
    try {
      await Promise.all([startServer(), loadRenderer(mainWindow)])
      console.log('[akaAgent Zalo Server] Listening on 127.0.0.1:8787')
    } catch (error) {
      console.error('[akaAgent Zalo Server] Startup failed:', error)
      adminUpdates.requestSnapshot()
    }
  })

  app.on('window-all-closed', () => app.quit())
}
