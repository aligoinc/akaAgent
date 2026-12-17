// Các ca kiểm "chọn theo khoảng STT" chạy ngay trong trang (DOM thật của React), dùng chung cho hai bộ chạy:
// run-range-ui-smoke.cjs (Chromium của Playwright) và run-range-jsdom-smoke.cjs (jsdom, khi máy không mở được Chromium).
// Thao tác bằng sự kiện DOM như người dùng (gõ ô, bấm nút), không gọi thẳng hàm của màn.

type Alert = { message: string; type: string; hasAction?: boolean }

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const norm = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim()
const qa = <T extends Element = HTMLElement>(root: ParentNode, selector: string) => Array.from(root.querySelectorAll<T>(selector) as NodeListOf<T>)

async function waitFor<T>(fn: () => T | Promise<T>, label: string, timeout = 15000): Promise<T> {
  const end = Date.now() + timeout
  let last: unknown
  while (Date.now() < end) {
    try {
      const value = await fn()
      if (value) return value
    } catch (error) { last = error }
    await sleep(20)
  }
  throw new Error(`Hết giờ chờ: ${label}${last ? ` (${(last as Error).message})` : ''}`)
}

function fail(label: string, actual: unknown, expected: unknown): never {
  throw new Error(`${label}\n  nhận: ${JSON.stringify(actual)}\n  cần:  ${JSON.stringify(expected)}`)
}
function eq(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(label, actual, expected)
}
function ok(value: unknown, label: string) {
  if (!value) fail(label, value, true)
}

/** Phần tử sâu nhất có đúng chữ (hoặc chứa chữ). */
function byText(root: ParentNode, wanted: string, exact = true): HTMLElement | undefined {
  const match = (el: Element) => exact ? norm(el.textContent) === wanted : norm(el.textContent).includes(wanted)
  return qa(root, '*').find(el => match(el) && !Array.from(el.children).some(match))
}
function button(root: ParentNode, name: string | RegExp): HTMLButtonElement | undefined {
  return qa<HTMLButtonElement>(root, 'button').find(b => {
    const labels = [norm(b.textContent), b.getAttribute('aria-label') || '', b.getAttribute('title') || '']
    return labels.some(label => typeof name === 'string' ? label === name : name.test(label))
  })
}
function fill(el: HTMLInputElement | HTMLTextAreaElement | null | undefined, value: string | number) {
  if (!el) throw new Error('Không thấy ô nhập')
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, String(value))
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function click(el: Element | null | undefined, label = 'phần tử') {
  if (!el) throw new Error(`Không thấy ${label}`)
  ;(el as HTMLElement).click()
}

function smoke(): any { return (window as any).rangeSmoke }
const alerts = (): Alert[] => smoke().state.alerts
const lastAlert = () => alerts()[alerts().length - 1]

/** Gõ khoảng vào thanh rồi bấm nút; chờ thanh hết bận (và có câu báo mới nếu cần). */
async function runRange(getBar: () => HTMLElement | null, start: string | number, end: string | number, name: string,
  { expectAlert = true } = {}): Promise<Alert> {
  const bar = await waitFor(getBar, 'thanh chọn khoảng')
  const before = alerts().length
  fill(bar.querySelector<HTMLInputElement>('input[aria-label="Từ STT"]'), start)
  fill(bar.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]'), end)
  await sleep(0)
  click(button(bar, name), `nút ${name}`)
  if (expectAlert) await waitFor(() => alerts().length > before, `câu báo sau ${name} ${start}–${end}`)
  await waitFor(() => getBar()?.getAttribute('aria-busy') !== 'true', 'thanh hết bận')
  return lastAlert()
}
const countOf = (el: Element | null | undefined) => Number(norm(el?.textContent).replace(/\D/g, '')) || 0

async function panelScenario(pass: (label: string) => void) {
  const state = smoke().state
  const store = smoke().store
  const s = () => store.getState()
  click(await waitFor(() => byText(document.body, 'Range campaign 91'), 'chiến dịch 91 trong danh sách'))
  const dataTab = () => qa(document, '.detail-dock-tab').find(el => norm(el.textContent).includes('Data ban đầu'))
  click(await waitFor(dataTab, 'tab Data ban đầu'))
  await waitFor(() => !s().loadingCampaignInputData && s().campaignInputData.length === 100 && s().campaignInputDataTotal === 1250, 'trang 1 của 1.250 data')
  const getBar = () => document.querySelector<HTMLElement>('.campaign-input-data-range')
  await waitFor(getBar, 'thanh chọn khoảng của người nhận')
  const sorted91: number[] = smoke().sortedIds(91)
  const selectionCount = () => countOf(getBar()?.querySelector('.range-select-count'))
  const rows = () => qa(document, '.detail-dock-tab-content tbody tr')
  const firstStt = () => norm(rows()[0]?.querySelector('td.campaign-grid-index-col')?.textContent)
  ok(qa(document, 'th').some(th => norm(th.textContent) === 'STT'), 'có cột STT')
  eq(firstStt(), '1', 'STT dòng đầu trang 1')
  const pageCalls = () => state.calls
    .filter((c: any) => c.method === 'listCampaignInputDataPage' && !c.args[0].inputDataIds && c.args[0].campaignId === 91
      && !(c.args[0].limit === 100 && c.args[0].offset % 100 === 0))
    .map((c: any) => ({ offset: c.args[0].offset, limit: c.args[0].limit }))
  const callsBefore = pageCalls().length

  let alert = await runRange(getBar, 1, 1, 'Tích chọn')
  eq(alert.message, 'Đã chọn 1 dòng.', '1 dòng')
  eq(pageCalls().length, callsBefore, 'khoảng trong trang không đọc thêm')
  ok((rows()[0].querySelector('input[type="checkbox"]') as HTMLInputElement).checked, 'dòng 1 được tích')
  pass('người nhận: khoảng 1 dòng trong trang, không đọc thêm')

  alert = await runRange(getBar, 150, 700, 'Tích chọn')
  eq(alert.message, 'Đã chọn 551 dòng.', 'khoảng qua trang')
  eq(pageCalls().slice(callsBefore), [{ offset: 149, limit: 500 }, { offset: 649, limit: 51 }], 'đọc thêm theo lượt 500')
  eq(selectionCount(), 552, 'cộng vào phần đã chọn')
  pass('người nhận: qua nhiều trang (offset 149/500, 649/51), cộng thêm vào lựa chọn cũ')

  alert = await runRange(getBar, 300, 250, 'Tích chọn')
  eq(alert.message, 'Đã chọn 51 dòng.', 'gõ ngược')
  eq(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Từ STT"]')!.value, '250', 'ô đầu đã đảo')
  eq(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]')!.value, '300', 'ô cuối đã đảo')
  eq(selectionCount(), 552, 'không cộng trùng')
  pass('người nhận: gõ ngược tự đảo, chọn lại khoảng đã chọn không cộng trùng')

  alert = await runRange(getBar, 1200, 99999, 'Tích chọn')
  eq(alert.message, 'Đã chọn 51 dòng.', 'vượt tổng')
  eq(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]')!.value, '1250', 'ô cuối về tổng')
  eq(selectionCount(), 603, 'sau khi vượt tổng')
  pass('người nhận: số cuối vượt tổng lấy tới dòng cuối')

  alert = await runRange(getBar, 2000, 3000, 'Tích chọn')
  eq([alert.message, alert.type], ['STT chỉ có từ 1 đến 1.250.', 'error'], 'số đầu vượt tổng')
  alert = await runRange(getBar, '', '', 'Tích chọn')
  eq([alert.message, alert.type], ['Nhập đủ hai số, từ 1 trở lên.', 'error'], 'để trống')
  alert = await runRange(getBar, 0, 5, 'Tích chọn')
  eq([alert.message, alert.type], ['Nhập đủ hai số, từ 1 trở lên.', 'error'], 'số 0')
  eq(selectionCount(), 603, 'lỗi nhập không đổi lựa chọn')
  pass('người nhận: số đầu vượt tổng / để trống / số 0 báo lỗi, không đổi lựa chọn')

  alert = await runRange(getBar, 600, 1250, 'Bỏ chọn')
  eq(alert.message, 'Đã bỏ chọn 152 dòng.', 'bỏ chọn')
  eq(selectionCount(), 451, 'sau khi bỏ chọn')
  pass('người nhận: Bỏ chọn bỏ đúng khoảng (101 + 51 dòng đã chọn trong 600–1250)')

  const chosen = new Set<number>([sorted91[0], ...sorted91.slice(149, 599)])
  click(button(document.body, 'Hành động với data đã chọn'), 'nút Hành động')
  click(await waitFor(() => button(document.body, 'Xuất Excel'), 'nút Xuất Excel'))
  await waitFor(() => state.exports.length === 1, 'xuất Excel')
  const exported = state.exports[0].length - 1
  eq(exported, chosen.size, 'số dòng xuất Excel')
  click(button(document.body, 'Tạm dừng data đã chọn'), 'nút Tạm dừng')
  const bulk = await waitFor(() => state.calls.find((c: any) => c.method === 'bulkUpdateCampaignInputDataStatus'), 'lệnh tạm dừng')
  eq([...bulk.args[1]].sort((a: number, b: number) => a - b), [...chosen].sort((a, b) => a - b), 'mã gửi đi khi tạm dừng')
  pass(`người nhận: Xuất Excel ${exported} dòng và Tạm dừng dùng đúng mã đã chọn`)

  // Đang đọc: khoá nút, bấm lặp không đọc thêm; đổi bộ lọc giữa chừng thì bỏ kết quả.
  state.hold = 9
  const readsBeforeHold = state.calls.filter((c: any) => c.method === 'listCampaignInputDataPage').length
  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Từ STT"]'), 10)
  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]'), 900)
  await sleep(0)
  click(button(getBar()!, 'Tích chọn'))
  await waitFor(() => !!state.release, 'lượt đọc bị giữ')
  await waitFor(() => norm(getBar()?.textContent).includes('Đang đọc data…'), 'chữ Đang đọc')
  ok(button(getBar()!, 'Tích chọn')!.disabled, 'nút bị khoá khi đang đọc')
  click(button(getBar()!, 'Tích chọn'))
  await sleep(50)
  eq(state.calls.filter((c: any) => c.method === 'listCampaignInputDataPage').length, readsBeforeHold + 1, 'bấm lặp không đọc thêm')
  fill(document.querySelector<HTMLInputElement>('input[placeholder="Tìm tên, UID, SĐT, email, key..."]'), 'Data 1')
  await waitFor(() => s().campaignInputDataTotal < 1250 && !s().loadingCampaignInputData, 'kết quả tìm')
  const alertsBeforeRelease = alerts().length
  state.hold = null
  state.release()
  await waitFor(() => getBar()?.getAttribute('aria-busy') !== 'true', 'thanh hết bận sau khi đổi bộ lọc')
  await sleep(50)
  eq(alerts().length, alertsBeforeRelease, 'lượt đọc của bộ lọc cũ không báo')
  eq(selectionCount(), 0, 'đổi bộ lọc xoá lựa chọn như màn đang làm')
  pass('người nhận: đang đọc khoá nút + chặn bấm lặp; đổi bộ lọc giữa chừng bỏ kết quả và xoá lựa chọn')

  const filteredTotal = s().campaignInputDataTotal
  alert = await runRange(getBar, 1, filteredTotal, 'Tích chọn')
  eq(alert.message, `Đã chọn ${filteredTotal} dòng.`, 'cả danh sách theo bộ lọc')
  eq(selectionCount(), filteredTotal, 'số đã chọn theo bộ lọc')
  fill(document.querySelector<HTMLInputElement>('input[placeholder="Tìm tên, UID, SĐT, email, key..."]'), '')
  await waitFor(() => s().campaignInputDataTotal === 1250 && !s().loadingCampaignInputData, 'bỏ tìm')
  click(qa(document, '.campaign-input-data-pager button').at(-1), 'nút trang sau')
  await waitFor(() => firstStt() === '101', 'STT trang 2')
  pass(`người nhận: chọn cả danh sách theo bộ lọc (${filteredTotal} dòng); STT trang 2 bắt đầu từ 101`)

  click(await waitFor(() => byText(document.body, 'Range campaign 92'), 'chiến dịch 92 trong danh sách'))
  click(await waitFor(dataTab, 'tab Data ban đầu'))
  await waitFor(() => s().campaignInputDataTotal === 10050 && !s().loadingCampaignInputData, '10.050 data')
  alert = await runRange(getBar, 1, 10050, 'Tích chọn')
  eq([alert.message, alert.type], ['Mỗi lần chọn tối đa 10.000 dòng.', 'error'], 'vượt trần')
  const started = Date.now()
  alert = await runRange(getBar, 51, 10050, 'Tích chọn')
  const elapsed = Date.now() - started
  eq(alert.message, 'Đã chọn 10.000 dòng.', '10.000 dòng')
  eq(selectionCount(), 10000, 'đếm 10.000')
  eq(rows().length, 100, 'vẫn chỉ vẽ một trang')
  click(rows()[0].querySelector('input[type="checkbox"]'), 'ô tích dòng đầu')
  await waitFor(() => selectionCount() === 10001, 'tích thêm một dòng sau khi chọn 10.000')
  eq(state.errors, [], 'không lỗi trang')
  pass(`người nhận: 10.000 dòng trong ${elapsed} ms (20 lượt đọc), chỉ vẽ 100 dòng, vẫn tích tay được; vượt trần báo lỗi`)
}

async function groupScenario(pass: (label: string) => void) {
  const state = smoke().state
  await waitFor(() => byText(document.body, 'Thành viên 1'), 'thành viên nhóm')
  const getBar = () => document.querySelector<HTMLElement>('.data-group-member-range')
  await waitFor(getBar, 'thanh chọn khoảng của nhóm')
  const calls = () => state.calls.filter((c: any) => c.method === 'exportDataColumnFilters')
    .map((c: any) => ({ offset: c.args[0].offset, limit: c.args[0].limit, ids: c.args[1] }))
  const pill = () => norm(document.querySelector('.data-group-manager-selection-pill')?.textContent)
  const firstStt = () => norm(document.querySelector('.data-group-manager-table tbody tr td.is-stt')?.textContent)
  eq(firstStt(), '1', 'STT dòng đầu')
  let alert = await runRange(getBar, 10, 20, 'Tích chọn')
  eq(alert.message, 'Đã chọn 11 dòng.', 'trong trang')
  eq(calls(), [], 'trong trang không đọc thêm')
  alert = await runRange(getBar, 130, 40, 'Tích chọn')
  eq(alert.message, 'Đã chọn 91 dòng.', 'ngoài trang')
  eq(calls(), [{ offset: 39, limit: 91, ids: true }], 'đọc đúng khoảng bằng đường "Chọn tất cả"')
  eq(pill(), '102 data đã chọn', 'cộng vào phần đã chọn')
  alert = await runRange(getBar, 100, 200, 'Bỏ chọn')
  eq(alert.message, 'Đã bỏ chọn 31 dòng.', 'bỏ chọn')
  eq(pill(), '71 data đã chọn', 'sau khi bỏ chọn')
  click(qa(document, '.data-group-manager-member-pager > div button').at(-1), 'trang sau')
  await waitFor(() => firstStt() === '51', 'STT trang 2')
  pass('nhóm data: cột STT, chọn trong trang không đọc, ngoài trang đọc đúng khoảng (offset 39, 91 mã), Bỏ chọn, STT trang 2 từ 51')

  state.legacy = true
  alert = await runRange(getBar, 150, 160, 'Tích chọn')
  eq(alert.message, 'Đã chọn 11 dòng.', 'backend cũ')
  eq(state.calls.filter((c: any) => c.method === 'listDataGroupMemberIds').length, 1, 'đọc đủ mã một lần')
  eq(pill(), '82 data đã chọn', 'sau khi chọn bằng backend cũ')
  eq(state.errors, [], 'không lỗi trang')
  pass('nhóm data: backend bộ lọc cũ đọc đủ mã ("Chọn tất cả") rồi cắt khoảng 150–160')
}

async function pagesScenario(pass: (label: string) => void) {
  const state = smoke().state
  const dialog = await waitFor(() => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Chọn page"]'), 'hộp chọn Page')
  const getBar = () => dialog.querySelector<HTMLElement>('.picker-range')
  await waitFor(getBar, 'thanh chọn khoảng')
  const stt = () => qa(dialog, '.range-select-stt').map(el => norm(el.textContent))
  eq(stt(), ['1', '2', '3', '4', '5', '6', '7', '8'], 'STT liên tục qua hai nick')
  let alert = await runRange(getBar, 1, 8, 'Tích chọn')
  eq(alert.message, 'Đã chọn 7 dòng, bỏ qua 1 dòng không chọn được.', 'bỏ qua Page đã có')
  ok(norm(dialog.textContent).includes('Đã chọn 7 Page'), 'chân hộp đếm 7 Page')
  alert = await runRange(getBar, 2, 3, 'Bỏ chọn')
  eq(alert.message, 'Đã bỏ chọn 1 dòng.', 'bỏ chọn 2–3')
  click(button(dialog, 'Nick B'), 'nút lọc Nick B')
  await waitFor(() => stt().length === 3, 'chỉ còn Page của Nick B')
  eq(stt(), ['1', '2', '3'], 'STT theo nút lọc')
  alert = await runRange(getBar, 3, 3, 'Bỏ chọn')
  eq(alert.message, 'Đã bỏ chọn 1 dòng.', 'bỏ chọn trong Nick B')
  click(button(dialog, /^Thêm \d+ Page$/), 'nút Thêm Page')
  await waitFor(() => state.selected.length > 0, 'đã thêm Page')
  eq([...state.selected].sort(), ['1001', '1004', '1005', '1006', '1007'], 'Page được thêm')
  pass('page: STT liên tục qua nick, bỏ qua Page đã có và báo, Bỏ chọn, STT theo nút lọc nick')
}

async function friendsScenario(pass: (label: string) => void) {
  const state = smoke().state
  await waitFor(() => byText(document.body, 'Bạn 30'), 'danh sách bạn bè')
  fill(document.querySelector<HTMLInputElement>('input[placeholder="Tìm kiếm theo tên hoặc UID..."]'), 'Bạn 1')
  const getBar = () => document.querySelector<HTMLElement>('.picker-range')
  await waitFor(() => qa(document, '.range-select-stt').length === 11, 'danh sách đã lọc')
  let alert = await runRange(getBar, 1, 3, 'Tích chọn')
  eq(alert.message, 'Đã chọn 3 dòng.', 'chọn 1–3')
  await waitFor(() => byText(document.body, '3 đã chọn'), '3 đã chọn')
  alert = await runRange(getBar, 2, 2, 'Bỏ chọn')
  eq(alert.message, 'Đã bỏ chọn 1 dòng.', 'bỏ chọn 2')
  alert = await runRange(getBar, 50, 60, 'Tích chọn')
  eq([alert.message, alert.type], ['STT chỉ có từ 1 đến 11.', 'error'], 'vượt tổng')
  click(button(document.body, 'Thêm 2 bạn bè'), 'nút Thêm bạn bè')
  await waitFor(() => state.selected.length > 0, 'đã thêm bạn bè')
  eq(state.selected, [700, 710], 'bạn bè được thêm')
  pass('bạn bè: STT theo danh sách đang tìm, Tích chọn / Bỏ chọn, vượt tổng báo lỗi')
}

async function formScenario(pass: (label: string) => void) {
  const state = smoke().state
  const getBar = () => document.querySelector<HTMLElement>('.campaign-details-range')
  await waitFor(getBar, 'thanh Chỉ giữ / Xoá của form', 30000)
  const pagerText = () => norm(document.querySelector('.campaign-local-data-pager span')?.textContent)
  const firstInput = () => document.querySelector<HTMLInputElement>('.campaign-details-grid tbody tr input')
  const confirmBox = () => document.querySelector<HTMLElement>('.campaign-feedback-modal')
  ok(pagerText().includes('/ 250 data'), 'form có 250 người nhận')
  fill(firstInput(), 'Người 1 đã sửa')
  await waitFor(() => firstInput()?.value === 'Người 1 đã sửa', 'ô đã sửa')

  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Từ STT"]'), 200)
  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]'), 101)
  await sleep(0)
  click(button(getBar()!, 'Chỉ giữ'))
  const box = await waitFor(confirmBox, 'hộp hỏi Chỉ giữ')
  ok(norm(box.textContent).includes('Chỉ giữ từ STT 101 đến 200?'), 'tiêu đề hỏi Chỉ giữ')
  ok(norm(box.textContent).includes('Sẽ bỏ 150 người nhận ngoài khoảng này khỏi danh sách.'), 'câu hỏi Chỉ giữ')
  click(button(box, 'Chỉ giữ'), 'nút Chỉ giữ trong hộp hỏi')
  await waitFor(() => pagerText().includes('/ 100 data'), 'còn 100 người nhận')
  eq(firstInput()!.value, 'Người 101', 'dòng đầu sau khi giữ')
  const toast = await waitFor(() => qa(document, '.app-toast').find(el => norm(el.textContent).includes('Đã giữ STT 101 đến 200, danh sách còn 100 người nhận.')), 'báo Chỉ giữ')
  click(button(toast, 'Hoàn tác'), 'nút Hoàn tác')
  await waitFor(() => pagerText().includes('/ 250 data'), 'Hoàn tác trả lại 250 người nhận')
  eq(firstInput()!.value, 'Người 1 đã sửa', 'Hoàn tác trả lại cả ô đã sửa tay')
  pass('form: Chỉ giữ 101–200 (gõ ngược) có hỏi lại, Hoàn tác trả lại 250 dòng kể cả ô đã sửa tay')

  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Từ STT"]'), 1)
  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]'), 50)
  await sleep(0)
  click(button(getBar()!, 'Xoá'))
  const dropBox = await waitFor(confirmBox, 'hộp hỏi Xoá')
  ok(norm(dropBox.textContent).includes('Xoá từ STT 1 đến 50?'), 'tiêu đề hỏi Xoá')
  ok(norm(dropBox.textContent).includes('Sẽ bỏ 50 người nhận trong khoảng này khỏi danh sách.'), 'câu hỏi Xoá')
  click(button(dropBox, 'Xoá'), 'nút Xoá trong hộp hỏi')
  await waitFor(() => pagerText().includes('/ 200 data'), 'còn 200 người nhận')
  eq(firstInput()!.value, 'Người 51', 'dòng đầu sau khi xoá')
  const dropToast = await waitFor(() => qa(document, '.app-toast').find(el => norm(el.textContent).includes('Đã xoá STT 1 đến 50, danh sách còn 200 người nhận.')), 'báo Xoá')
  fill(firstInput(), 'Sửa sau khi cắt')
  await waitFor(() => firstInput()?.value === 'Sửa sau khi cắt', 'sửa sau khi cắt')
  click(button(dropToast, 'Hoàn tác'), 'nút Hoàn tác')
  await waitFor(() => alerts().some(a => a.message === 'Danh sách đã thay đổi sau khi cắt nên không hoàn tác được.'), 'báo không hoàn tác được')
  ok(pagerText().includes('/ 200 data'), 'giữ 200 người nhận')
  eq(firstInput()!.value, 'Sửa sau khi cắt', 'giữ thay đổi mới')
  pass('form: Xoá 1–50 có hỏi lại; sửa sau khi cắt thì Hoàn tác báo không hoàn tác được, giữ thay đổi mới')

  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Từ STT"]'), 1)
  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]'), 999)
  await sleep(0)
  const before = alerts().length
  click(button(getBar()!, 'Chỉ giữ'))
  await waitFor(() => alerts().length > before, 'báo không bỏ ai')
  eq(lastAlert().message, 'Không có người nhận nào bị bỏ.', 'Chỉ giữ cả danh sách')
  ok(!confirmBox(), 'không mở hộp hỏi')
  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Từ STT"]'), 10)
  fill(getBar()!.querySelector<HTMLInputElement>('input[aria-label="Đến STT"]'), 20)
  await sleep(0)
  click(button(getBar()!, 'Xoá'))
  const cancelBox = await waitFor(confirmBox, 'hộp hỏi để huỷ')
  click(button(cancelBox, 'Huỷ'), 'nút Huỷ')
  await waitFor(() => !confirmBox(), 'hộp hỏi đóng')
  ok(pagerText().includes('/ 200 data'), 'Huỷ không đổi danh sách')
  eq(state.errors, [], 'không lỗi trang')
  pass('form: Chỉ giữ cả danh sách báo không bỏ ai, Huỷ ở hộp hỏi không đổi danh sách')
}

export async function runScenario(view: string): Promise<string[]> {
  const lines: string[] = []
  const pass = (label: string) => { lines.push(label) }
  try {
    if (view === 'panel') await panelScenario(pass)
    else if (view === 'group') await groupScenario(pass)
    else if (view === 'pages') await pagesScenario(pass)
    else if (view === 'friends') await friendsScenario(pass)
    else if (view === 'form') await formScenario(pass)
    else throw new Error(`Màn lạ: ${view}`)
  } catch (error) {
    const state = smoke()?.state
    const detail = {
      passed: lines,
      errors: state?.errors,
      alerts: state?.alerts?.slice(-5),
      calls: state?.calls?.slice(-5).map((c: any) => c.method)
    }
    throw new Error(`${(error as Error).message}\n${JSON.stringify(detail, null, 1)}`)
  }
  return lines
}
