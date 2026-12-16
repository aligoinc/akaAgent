// Chạy bằng Electron thật (scripts/server-switch-electron-smoke.cjs): bootstrap đọc file trong userData của Electron,
// công tắc ghi file, gọi app.relaunch() thật, lần mở sau kết nối địa chỉ mới. Mạng giả, hộp báo giả (không hiện lên màn hình).
import { app, dialog } from 'electron'
import { appendFileSync, existsSync } from 'fs'
import { join } from 'path'

const dir = process.env.SWITCH_TEST_DIR as string
const userData = join(dir, 'userData')
app.setPath('userData', userData)
const phase = existsSync(join(userData, 'server-target.json')) ? 'after' : 'before'
const log = (event: Record<string, unknown>): void => appendFileSync(join(dir, 'events.jsonl'), JSON.stringify({ phase, at: Date.now(), ...event }) + '\n')

globalThis.fetch = (async (input: string | URL | Request) => {
  const url = input instanceof Request ? input.url : String(input)
  log({ event: 'fetch', url })
  if (url.endsWith('/rest/v1/rpc/aka_agent_desktop_server_target')) {
    // Cả hai máy chủ đã bật công tắc sang viettel (như sau đêm chuyển).
    return new Response('{"value":"viettel"}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return new Response('{"value":null}', { status: 200, headers: { 'Content-Type': 'application/json' } })
}) as typeof fetch

;(dialog as unknown as { showMessageBox: (...args: unknown[]) => Promise<unknown> }).showMessageBox = (...args: unknown[]) => {
  const options = args[args.length - 1] as Record<string, unknown>
  log({ event: 'dialog', message: options.message, detail: options.detail, buttons: options.buttons })
  return process.env.SWITCH_TEST_DIALOG === 'hang' ? new Promise(() => {}) : Promise.resolve({ response: 0 })
}
const realRelaunch = app.relaunch.bind(app)
app.relaunch = ((...args: Parameters<typeof app.relaunch>) => { log({ event: 'relaunch' }); realRelaunch(...args) }) as typeof app.relaunch

async function main(): Promise<void> {
  await import('../src/main/data/serverTargetBootstrap')
  const client = await import('../src/main/data/supabaseClient')
  const { startDesktopServerSwitch } = await import('../src/main/services/desktopServerSwitch')
  await app.whenReady()
  log({ event: 'url', url: client.getSupabaseUrl(), available: client.isDesktopServerSwitchAvailable() })
  if (phase === 'before') {
    startDesktopServerSwitch(() => null)
    setTimeout(() => { log({ event: 'timeout' }); app.exit(2) }, 30_000)
  } else {
    await client.getSupabaseClient().rpc('aka_agent_desktop_startup_policy')
    log({ event: 'done' })
    app.exit(0)
  }
}
main().catch(error => { log({ event: 'error', error: String(error) }); app.exit(3) })
