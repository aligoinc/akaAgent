// Bản sửa V686 tìm ra bằng kiểm thử lặp v684-v685-fuzz.cjs (29–30/11/2026). Dùng chung cho bộ kiểm (--code fixed) và bộ sinh migration
// scripts/build-v686-sql.cjs. Mỗi chỗ sửa là một cặp from / to, from phải có đúng một lần trong code đang chạy.
'use strict'

// Công tắc "Đăng ẩn danh" đúng nghĩa (nhãn qua aria-labelledby), như element fb_group_post_anonymous_switch. Bản V685 chỉ đòi "có công tắc"
// nên hộp khác (vd khung Messenger) có công tắc bất kỳ và nút "Gửi" cũng khớp, đứng trước hộp Tạo bài viết trong DOM thì block bấm nhầm.
const ANON_SWITCH = "input[@role='switch' and @aria-labelledby=//*[normalize-space(.)='Đăng ẩn danh' or normalize-space(.)='Post anonymously']/@id]"
const XPATH_EDITS = {
  fb_post_button: {
    from: "//*[@role='dialog'][.//input[@role='switch']]//*[@aria-label='Gửi' and @role='button']",
    to: `//*[@role='dialog'][.//${ANON_SWITCH}]//*[@aria-label='Gửi' and @role='button']`
  },
  GroupPostSubmitButtonAfterClick: {
    from: "//*[not(@aria-hidden)]/form[.//input[@role='switch']]//*[@role='button' and .='Gửi']",
    to: `//*[not(@aria-hidden)]/form[.//${ANON_SWITCH}]//*[@role='button' and .='Gửi']`
  }
}

const EDITS = {
  // Block 2845 (dán nội dung định dạng).
  paste: [{
    // (1) Chữ tiếng Việt dạng tổ hợp (NFD, hay gặp khi chép từ máy Mac) và dạng dựng sẵn (NFC) phải ra cùng khoá; nội dung không có chữ / số
    // (chỉ emoji) thì so theo mọi ký tự không phải khoảng trắng. Bản V684 cho khoá rỗng nên luôn dán lần hai.
    from: "  const contentKey = value => String(value || '').toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, '')\n",
    to: "  const letterKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, '')\n" +
      "  const symbolKey = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[\\s\\p{M}\\p{Cf}]+/gu, '')\n" +
      "  let contentKey = letterKey\n"
  }, {
    // (2) Đọc đúng ô page.paste dán vào: phần tử khớp đầu tiên đang hiện (như resolveSelector của pageController). Bản V684 đọc phần tử khớp
    // đầu tiên kể cả ô ẩn của hộp khác, nên không thấy nội dung đã vào ô và dán lần hai.
    from: [
      '    const found = document.evaluate(__args[0], document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;',
      "    return found ? String(found.innerText || found.textContent || '') : '';"
    ].join('\n'),
    to: [
      '    const result = document.evaluate(__args[0], document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);',
      '    let found = null;',
      '    for (let i = 0; i < result.snapshotLength; i++) {',
      '      const el = result.snapshotItem(i);',
      '      if (!el || el.nodeType !== 1) continue;',
      '      const style = window.getComputedStyle(el);',
      "      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;",
      '      if (el.offsetWidth > 0 && el.offsetHeight > 0) { found = el; break; }',
      '    }',
      "    return found ? String(found.innerText || found.textContent || '') : '';"
    ].join('\n')
  }, {
    from: [
      '  const expectedKey = contentKey(await page.evaluate(`',
      "    const template = document.createElement('template');",
      "    template.innerHTML = String(__args[0] || '');",
      "    return String(template.content.textContent || '');",
      '  `, text))'
    ].join('\n'),
    to: [
      '  const expectedText = await page.evaluate(`',
      "    const template = document.createElement('template');",
      "    template.innerHTML = String(__args[0] || '');",
      "    return String(template.content.textContent || '');",
      '  `, text)',
      '  if (!letterKey(expectedText)) contentKey = symbolKey',
      '  const expectedKey = contentKey(expectedText)'
    ].join('\n')
  }, {
    // (3) Ô soạn đã có sẵn nội dung đó (Facebook giữ bản nháp của lần trước) thì bản V684 coi là chưa vào và dán lần hai. Đếm số lần nội dung
    // có trong ô trước / sau lần dán: tăng là đã vào.
    from: [
      '  const keyBeforePaste = contentKey(await composerText(dialog))',
      '  const pastedTextArrived = async timeoutMs => {',
      '    if (!pasteProbe || keyBeforePaste.includes(pasteProbe)) return false',
      '    const startedAt = Date.now()',
      '    while (true) {',
      '      if (contentKey(await composerText(dialog)).includes(pasteProbe)) return true'
    ].join('\n'),
    to: [
      '  const probeCount = value => pasteProbe ? contentKey(value).split(pasteProbe).length - 1 : 0',
      '  const countBeforePaste = probeCount(await composerText(dialog))',
      '  const pastedTextArrived = async timeoutMs => {',
      '    if (!pasteProbe) return false',
      '    const startedAt = Date.now()',
      '    while (true) {',
      '      if (probeCount(await composerText(dialog)) > countBeforePaste) return true'
    ].join('\n')
  }],
  // Block 2847 (bấm Đăng): chữ số đổi trong hộp (vd "Đang tải 37%") không phải là Facebook nhận cú bấm.
  click: [{
    from: "    if (!postState.visible || postState.disabled || postState.busy || postState.text !== textBeforeClick) {\n",
    to: "    if (!postState.visible || postState.disabled || postState.busy || postState.text.replace(/\\d+/g, '#') !== textBeforeClick.replace(/\\d+/g, '#')) {\n"
  }]
}

function applyEdits(code, edits, label) {
  let out = code
  for (const e of edits) {
    const n = out.split(e.from).length - 1
    if (n !== 1) throw new Error(`V686 ${label}: đoạn cần sửa có ${n} lần (cần 1): ${e.from.slice(0, 80)}`)
    out = out.replace(e.from, () => e.to)
  }
  return out
}
function applyXPath(name, xpath) {
  const e = XPATH_EDITS[name]
  const n = xpath.split(e.from).length - 1
  if (n !== 1) throw new Error(`V686 element ${name}: nhánh cần sửa có ${n} lần`)
  return xpath.replace(e.from, () => e.to)
}

module.exports = {
  EDITS, XPATH_EDITS, applyEdits, applyXPath,
  codes: c => ({ ...c, paste: applyEdits(c.paste, EDITS.paste, 'block 2845'), click: applyEdits(c.click, EDITS.click, 'block 2847') }),
  elementsFrom: current => Object.fromEntries(Object.keys(XPATH_EDITS).map(n => [n, applyXPath(n, current.get(n))]))
}
