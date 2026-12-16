/**
 * Nối công tắc máy chủ (serverSwitchMonitor.ts) vào app Desktop: chỉ gọi từ src/main/index.ts.
 * Không chạy khi có SUPABASE_URL trong môi trường (dev, App Server).
 */
import { app, BrowserWindow, dialog, type MessageBoxOptions } from 'electron'
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  getSupabasePublishableKey,
  isDesktopServerSwitchAvailable,
  onDesktopServerTrouble
} from '../data/supabaseClient'
import { getSelectedServerTarget, parseStoredServerTarget, SERVER_TARGET_FILE } from '../data/serverTarget'
import { askServerTarget, persistServerTarget, ServerSwitchMonitor } from './serverSwitchMonitor'

const STARTUP_CHECK_DELAY_MS = 3_000
const RELAUNCH_DELAY_MS = 15_000

// Câu cho khách: anh duyệt nguyên văn 16/12/2026.
const SWITCH_MESSAGE = 'Hệ thống đã chuyển máy chủ.'
const SWITCH_DETAIL = 'Ứng dụng sẽ tự khởi động lại sau 15 giây để kết nối máy chủ mới.'
const SWITCH_BUTTON = 'Khởi động lại ngay'

let monitor: ServerSwitchMonitor | null = null

function readLastChangedAt(directory: string): number | null {
  try {
    const stored = parseStoredServerTarget(readFileSync(join(directory, SERVER_TARGET_FILE), 'utf8'))
    return stored ? Date.parse(stored.changedAt) : null
  } catch {
    return null
  }
}

function announceAndRelaunch(getWindow: () => BrowserWindow | null): void {
  let relaunched = false
  const relaunch = (): void => {
    if (relaunched) return
    relaunched = true
    app.relaunch()
    app.quit()
  }
  setTimeout(relaunch, RELAUNCH_DELAY_MS)
  const options: MessageBoxOptions = {
    type: 'info',
    title: 'akaAgent',
    message: SWITCH_MESSAGE,
    detail: SWITCH_DETAIL,
    buttons: [SWITCH_BUTTON],
    defaultId: 0,
    noLink: true
  }
  const window = getWindow()
  const shown = window && !window.isDestroyed() ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)
  shown.then(relaunch, relaunch)
}

export function startDesktopServerSwitch(getWindow: () => BrowserWindow | null): void {
  if (monitor || !isDesktopServerSwitchAvailable()) return
  const directory = app.getPath('userData')
  const publishableKey = getSupabasePublishableKey()
  const active = new ServerSwitchMonitor({
    current: getSelectedServerTarget(),
    lastChangedAt: readLastChangedAt(directory),
    ask: target => askServerTarget(target, publishableKey),
    persist: target => persistServerTarget(directory, target, new Date()),
    relaunch: () => announceAndRelaunch(getWindow),
    now: () => Date.now(),
    schedule: (run, delayMs) => { setTimeout(run, delayMs).unref?.() },
    log: message => console.log(message)
  })
  monitor = active
  onDesktopServerTrouble(() => active.trigger())
  setTimeout(() => { void active.check() }, STARTUP_CHECK_DELAY_MS).unref?.()
}
