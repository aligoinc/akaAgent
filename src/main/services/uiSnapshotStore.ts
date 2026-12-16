import { randomUUID } from 'node:crypto'
import { renameSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  UI_SNAPSHOT_MAX_AGE_MS, UI_SNAPSHOT_MAX_BYTES, UI_SNAPSHOT_SAVE_INTERVAL_MS, pickUiSnapshotAccount,
  type UiSnapshot, type UiSnapshotData, type UiSnapshotRequest, type UiSnapshotResponse
} from '../../shared/uiSpeed'

type Owner = Pick<UiSnapshot, 'organizationId' | 'staffId'>
interface Remembered extends Owner { username: string }
interface SnapshotSession {
  currentUser(): Owner | null
  currentUsername(): string | null
  loginState(): { autoLogin: boolean; rememberedUsername: string | null }
}

const invalid = { ok: false, code: 'invalid_request', message: 'Yêu cầu không hợp lệ.' } as const
const loggedOut = { ok: false, code: 'not_logged_in', message: 'Vui lòng đăng nhập trước.' } as const
const empty = { ok: true, snapshot: null } as const

function sameOwner(left: Owner | null, right: Owner): boolean {
  return left?.organizationId === right.organizationId && left.staffId === right.staffId
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function filterData(data: UiSnapshotData): UiSnapshotData | null {
  if (!isObject(data) || (data.campaignPage != null && !isObject(data.campaignPage)) ||
    (data.accounts != null && (!Array.isArray(data.accounts) || !data.accounts.every(isObject)))) return null
  return { campaignPage: data.campaignPage ?? null, accounts: data.accounts?.map(pickUiSnapshotAccount) ?? null }
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function remove(file: string): Promise<void> {
  try { await unlink(file) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
}

export class UiSnapshotStore {
  private readonly rememberedFile: string
  private readonly lastWrites = new Map<string, number>()
  private pending?: { file: string; timer: ReturnType<typeof setTimeout>; contents: string }
  private generation = 0
  private queue: Promise<void> = Promise.resolve()

  constructor(private readonly directory: string, private readonly session: SnapshotSession) {
    this.rememberedFile = join(directory, 'remembered.json')
  }

  // Order saves, reads and deletions together, including the shared remembered pointer.
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work)
    this.queue = result.then(() => {}, () => {})
    return result
  }

  private file(owner: Owner): string {
    return join(this.directory, `${owner.organizationId}-${owner.staffId}.json`)
  }

  private async remembered(): Promise<Remembered | null> {
    const value = await readJson(this.rememberedFile) as Remembered | null
    if (!value || typeof value.username !== 'string' || !value.username ||
      !Number.isSafeInteger(value.organizationId) || value.organizationId <= 0 ||
      !Number.isSafeInteger(value.staffId) || value.staffId <= 0) return null
    return value
  }

  private async read(owner: Owner): Promise<UiSnapshot | null> {
    const value = await readJson(this.file(owner)) as UiSnapshot | null
    if (!value || !sameOwner(value, owner) || typeof value.savedAt !== 'string') return null
    const savedAt = Date.parse(value.savedAt)
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > UI_SNAPSHOT_MAX_AGE_MS) return null
    if (value.data?.accounts === undefined || value.data?.campaignPage === undefined) return null
    const data = filterData(value.data)
    if (!data) return null
    const { organizationId, staffId } = owner
    return { organizationId, staffId, savedAt: value.savedAt, data }
  }

  private async peek(generation: number): Promise<UiSnapshotResponse> {
    const { autoLogin, rememberedUsername } = this.session.loginState()
    if (!autoLogin || !rememberedUsername) return empty
    const owner = await this.remembered()
    if (!owner || owner.username !== rememberedUsername) return empty
    const snapshot = await this.read(owner)
    const latest = this.session.loginState()
    return generation === this.generation && latest.autoLogin && latest.rememberedUsername === rememberedUsername
      ? { ok: true, snapshot } : empty
  }

  private async write(file: string, contents: string, current: () => boolean): Promise<boolean> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const temp = `${file}.${randomUUID()}.tmp`
    let published = false
    try {
      await writeFile(temp, contents, { mode: 0o600, flag: 'wx' })
      // A login can change during the async write. Publish only if still current,
      // with no event-loop turn between the final check and the rename.
      if (!current()) return false
      renameSync(temp, file)
      published = true
      return true
    } finally {
      if (!published) await remove(temp)
    }
  }

  private async persist(owner: Owner, contents: string, current: () => boolean): Promise<void> {
    const file = this.file(owner)
    if (!current() || !await this.write(file, contents, current)) return
    this.lastWrites.set(file, performance.now())
    const username = this.session.currentUsername()
    const canRemember = () => current() && !!username && this.session.currentUsername() === username &&
      this.session.loginState().rememberedUsername === username
    if (canRemember()) {
      await this.write(this.rememberedFile, JSON.stringify({ username, ...owner }), canRemember)
    }
  }

  private cancelPending(): void {
    if (this.pending) clearTimeout(this.pending.timer)
    this.pending = undefined
  }

  private async save(snapshot: UiSnapshot, current: () => boolean): Promise<UiSnapshotResponse> {
    const contents = JSON.stringify(snapshot)
    if (Buffer.byteLength(contents) > UI_SNAPSHOT_MAX_BYTES) {
      return { ok: false, code: 'too_large', message: 'Danh sách quá lớn để lưu trên máy.' }
    }
    const { organizationId, staffId } = snapshot
    const owner = { organizationId, staffId }
    const file = this.file(owner)
    const last = this.lastWrites.get(file)
    const delay = last === undefined ? 0 : last + UI_SNAPSHOT_SAVE_INTERVAL_MS - performance.now()
    if (delay <= 0) {
      this.cancelPending()
      await this.persist(owner, contents, current)
    } else if (this.pending?.file === file) {
      this.pending.contents = contents
    } else {
      this.cancelPending()
      const timer = setTimeout(() => {
        void this.serialize(async () => {
          // A clear or newer save may already be queued when the timer fires.
          const pending = this.pending
          if (pending?.timer !== timer) return
          this.pending = undefined
          await this.persist(owner, pending.contents, current)
        }).catch(() => {})
      }, Math.ceil(delay))
      this.pending = { file, timer, contents }
    }
    return current() ? { ok: true, snapshot } : loggedOut
  }

  private async clear(owner: Owner): Promise<UiSnapshotResponse> {
    this.cancelPending()
    this.lastWrites.delete(this.file(owner))
    try {
      await remove(this.file(owner))
    } finally {
      if (sameOwner(await this.remembered(), owner)) await remove(this.rememberedFile)
    }
    return empty
  }

  switchUser(): void {
    this.generation++
    this.cancelPending()
  }

  async logout(owner: Owner): Promise<void> {
    this.switchUser()
    await this.serialize(() => this.clear(owner)).catch(() => {})
  }

  async forgetLogin(): Promise<void> {
    await this.serialize(() => remove(this.rememberedFile)).catch(() => {})
  }

  async call(request: UiSnapshotRequest): Promise<UiSnapshotResponse> {
    try {
      const generation = this.generation
      if (request?.action === 'peek') return await this.serialize(() => this.peek(generation))
      if (request?.action !== 'get' && request?.action !== 'save' && request?.action !== 'clear') return invalid
      const user = this.session.currentUser()
      if (!user) return loggedOut
      const { organizationId, staffId } = user
      const owner = { organizationId, staffId }
      const current = () => generation === this.generation && sameOwner(this.session.currentUser(), owner)
      const savedAt = new Date(Date.now()).toISOString()
      return await this.serialize(async (): Promise<UiSnapshotResponse> => {
        if (!current()) return loggedOut
        if (request.action === 'clear') return this.clear(owner)
        if (request.action === 'get') {
          const snapshot = await this.read(owner)
          return current() ? { ok: true, snapshot } : loggedOut
        }
        const data = filterData(request.data)
        return data ? this.save({ ...owner, savedAt, data }, current) : invalid
      })
    } catch {
      return { ok: false, code: 'io_error', message: 'Không truy cập được danh sách đã lưu.' }
    }
  }
}
