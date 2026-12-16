const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { load, fakeClock } = require('./smoke-helpers.cjs')

const clock = fakeClock()
const { mergeCampaignEvents, attachCampaignEventsBatcher } =
  load('src/main/services/campaignEventsBatcher.ts', clock.globals)
const log = 'campaign:log'
const updated = 'campaign:log-updated'
const status = 'campaign:status-updated'
const batch = 'campaign:events-batch'
const empty = { logs: [], droppedLogs: 0, logUpdatedIds: [], statusSignals: [] }
const event = (channel, payload) => ({ channel, payload })
const entries = Array.from({ length: 600 }, (_, i) => Object.freeze({
  timestamp: String(i), message: 'line ' + i, source: i % 2 ? 'server' : 'local'
}))

assert.deepEqual(mergeCampaignEvents([]), empty)
const many = mergeCampaignEvents(entries.map(item => event(log, item)))
assert.deepEqual(many, { ...empty, logs: entries.slice(100), droppedLogs: 100 })
assert.equal(many.logs[499], entries[599])
const first = Object.freeze({ id: 2, status: 'old', note: 'keep', schedule: 'later', invalidateConfig: true })
const combined = mergeCampaignEvents([
  event(status, first), event(status, { note: 'refresh' }), event(status, { id: 1 }),
  event(status, { id: 2, status: 'new', note: undefined, schedule: null, invalidateConfig: false }),
  event(status, { id: -1, note: 'last refresh' }), event(status, { id: 1, invalidateConfig: true }),
  ...[3, 2, 3, 0, -1, 1.5, '1', 1, NaN, Infinity, null, undefined].map(id => event(updated, { id }))
])
assert.deepEqual(combined, {
  ...empty, logUpdatedIds: [3, 2, 1],
  statusSignals: [
    { ...first, status: 'new', schedule: null },
    { id: -1, note: 'last refresh' },
    { id: 1, invalidateConfig: true }
  ]
})

function mockWindow() {
  const win = new EventEmitter()
  win.sent = []
  win.isDestroyed = () => false
  win.webContents = {
    isDestroyed: () => false,
    send(...args) {
      assert.equal(this, win.webContents)
      win.sent.push(args)
    }
  }
  return win
}
const server = mockWindow()
const desktop = mockWindow()
attachCampaignEventsBatcher(desktop)
const send = (...args) => desktop.webContents.send(...args)
clock.tick(5000)
send(updated, { id: 0 })
assert.equal(clock.size, 0)
assert.deepEqual(desktop.sent, [])
server.webContents.send(log, entries[0])
assert.deepEqual(server.sent, [[log, entries[0]]])
send(log, entries[0])
send(log, entries[1])
send(updated, { id: 4 })
send(status, {})
send('campaign:browser-select', 7, 'now')
assert.deepEqual(desktop.sent, [['campaign:browser-select', 7, 'now']])
assert.equal(clock.size, 1)
clock.tick(0)
assert.deepEqual(desktop.sent[1], [batch, {
  ...empty, logs: entries.slice(0, 2), logUpdatedIds: [4], statusSignals: [{}]
}])
for (const entry of entries) send(log, entry)
clock.tick(249)
assert.equal(desktop.sent.length, 2)
clock.tick(1)
assert.deepEqual(desktop.sent[2], [batch, many])
clock.tick(140)
send(status, { id: 7 })
clock.tick(109)
assert.equal(desktop.sent.length, 3)
clock.tick(1)
assert.deepEqual(desktop.sent[3], [batch, { ...empty, statusSignals: [{ id: 7 }] }])
assert.equal(clock.size, 0)
clock.tick(5000)
assert.equal(desktop.sent.length, 4)
send(log, entries[1])
clock.tick(0)
assert.equal(desktop.sent.length, 5)
send(log, entries[2])
desktop.isDestroyed = () => true
clock.tick(250)
assert.equal(desktop.sent.length, 5)
const replacement = mockWindow()
attachCampaignEventsBatcher(replacement)
replacement.webContents.send(log, entries[3])
clock.tick(0)
assert.deepEqual(replacement.sent, [[batch, { ...empty, logs: [entries[3]] }]])
replacement.webContents.send(log, entries[4])
replacement.webContents.isDestroyed = () => true
clock.tick(250)
assert.equal(replacement.sent.length, 1)
replacement.emit('closed')
assert.equal(clock.size, 0)

// Exercise the actual preload with a stand-in for Electron's bridge and IPC.
const ipcRenderer = new EventEmitter()
let api
const contextBridge = { exposeInMainWorld(_name, value) { api = value } }
load('src/preload/index.ts', {
  // The bundle's require argument is supplied by the helper.
  electron: { ipcRenderer, contextBridge }
})
const batches = [], lines = [], updates = [], statuses = []
const unsubscribe = [
  api.onCampaignEventsBatch(value => batches.push(value)),
  api.onCampaignLog(value => lines.push(value)),
  api.onCampaignLogUpdated(value => updates.push(value)),
  api.onCampaignStatusUpdated(value => statuses.push(value))
]
const sample = { ...combined, logs: entries.slice(0, 2) }
ipcRenderer.emit(batch, {}, sample)
ipcRenderer.emit(log, {}, entries[2])
ipcRenderer.emit(updated, {}, { id: 9 })
ipcRenderer.emit(status, {}, { id: 8 })
assert.deepEqual(batches, [sample])
assert.deepEqual(lines, entries.slice(0, 3))
assert.deepEqual(updates, [3, 2, 1, 9].map(id => ({ id })))
assert.deepEqual(statuses, [...combined.statusSignals, { id: 8 }])
for (const stop of unsubscribe) stop()
for (const channel of [batch, log, updated, status]) assert.equal(ipcRenderer.listenerCount(channel), 0)
console.log('PASS campaign events: merge, timing, Desktop window lifecycle, channel isolation and preload replay')
