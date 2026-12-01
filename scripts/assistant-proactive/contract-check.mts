/**
 * Đọc JSON do contract-scenario.sql in ra bằng đúng bộ đọc của API / app (akaAgentWebApp packages/control-api,
 * pushPresentation của bộ gửi). Dùng: WEBAPP_REPO=<akaAgentWebApp> tsx contract-check.mts <file JSON>
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const web = process.env.WEBAPP_REPO
if (!web) throw new Error('thiếu WEBAPP_REPO')
const mod = await import(pathToFileURL(path.join(web, 'packages/control-api/src/aiAssistantProactive.ts')).href)
const worker = await import(pathToFileURL(path.join(web, 'apps/api/src/modules/notifications/notifications.worker.ts')).href)
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
let fails = 0
const ok = (cond: unknown, msg: string) => { if (cond) console.log(`ok  - ${msg}`); else { fails++; console.log(`FAIL - ${msg}`) } }
const notes = data.notifications as any[]
ok(notes.length >= 6, `có ${notes.length} tin chủ động`)
const kinds = new Set<string>()
for (const n of notes) {
  const view = mod.aiAssistantProactiveNotice({ eventType: n.eventType, content: n.content })
  const label = `tin ${n.id} (${n.payload.kind}, ${n.payload.codes.join('+')})`
  ok(view !== null, `${label}: đọc được`)
  if (!view) continue
  ok(view.todos.length === n.content.items.length, `${label}: đủ ${n.content.items.length} mục`)
  ok(view.actions.length === n.content.actions.length && n.content.actions.length >= 1, `${label}: đủ ${n.content.actions.length} nút (không nút nào bị bỏ)`)
  for (const t of view.todos) ok(t.actions.length === n.content.items.find((x: any) => x.signalId === t.signalId).actions.length, `${label}: nút của mục ${t.code} đọc đủ`)
  ok(view.level === n.payload.level && view.level === n.content.level, `${label}: mức ${view.level}`)
  const push = worker.pushPresentation({ eventType: n.eventType, payload: n.payload })
  ok(push.category && mod.AI_ASSISTANT_PROACTIVE_PUSH_CATEGORIES[push.category], `${label}: nhóm nút đẩy ${push.category} app có đăng ký`)
  ok(push.threadId === 'aka.todo' && push.interruptionLevel === n.payload.level, `${label}: luồng aka.todo, mức báo ${push.interruptionLevel}`)
  ok(n.title.length > 0 && n.title.length <= 60 && n.body.length > 0, `${label}: tiêu đề / nội dung`)
  ok(!/[0-9]{9,}/.test(n.title + n.body + JSON.stringify(n.content.items)), `${label}: không lộ dãy số dài`)
  for (const t of view.todos) kinds.add(t.code)
  kinds.add(n.payload.kind)
}
for (const k of ['A1', 'A2', 'A3', 'A4', 'new', 'remind']) ok(kinds.has(k), `có loại ${k}`)
const st = mod.parseAiAssistantProactiveState(data.state)
ok(st.enabled === true, 'trạng thái: đang bật')
ok(st.todo.length === (data.state.todo as any[]).length && st.todo.length > 0, `dải việc cần làm: ${st.todo.length} mục đọc đủ`)
ok(st.todo.every((t: any) => t.notificationId && t.assistantItemId && t.actions.length >= 1), 'mục dải có mã tin, mã mục hộp, nút')
ok(mod.aiAssistantProactiveStarters(st.todo).length >= 1, `câu gợi ý: ${JSON.stringify(mod.aiAssistantProactiveStarters(st.todo))}`)
if (fails) { console.log(`${fails} lỗi`); process.exit(1) }
console.log('PASS')
