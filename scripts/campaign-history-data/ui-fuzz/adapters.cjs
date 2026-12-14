// DOM adapters for the two modals (Desktop renderer / Web app). Same driver, different selectors.
const RESULTS = ['pending', 'held', 'success', 'no_zalo', 'failed', 'unknown', 'closed']

const desktop = {
  name: 'desktop',
  dialog: page => page.getByRole('dialog', { name: 'Lấy data từ chiến dịch cũ' }),
  table: '[data-testid="chd-table"]',
  footer: '.chd-footer',
  selectedText: '[data-testid="chd-selected"]',
  resultsSection: '[data-testid="chd-results"]',
  engagementSection: '[data-testid="chd-engagements"]',
  codesSection: '[data-testid="chd-codes"]',
  campaignItem: '[data-testid="chd-campaigns"] label.chd-campaign',
  allCampaigns: '[data-testid="chd-campaigns"] > label.chd-check',
  confirm: '[data-testid="chd-confirm"]',
  closeX: '.chd-modal .modal-header button.btn-icon',
  dateInputs: async page => [page.locator('.chd-filters input[type="date"]').nth(0), page.locator('.chd-filters input[type="date"]').nth(1)],
  async openMulti(page, which) {
    const box = page.getByTestId(which === 'accounts' ? 'chd-accounts' : 'chd-kinds')
    const button = box.locator('button.chd-select')
    if (await button.isDisabled()) return null
    await button.click()
    return { options: box.locator('.chd-menu label'), close: () => button.click() }
  },
  async customerInputs(page) {
    const box = page.getByTestId('chd-customer-filters')
    if (!(await box.count())) return null
    return {
      minDays: box.locator('input[type="number"]').nth(0),
      maxSends: box.locator('input[type="number"]').nth(1),
      setFriend: async v => box.locator('label.chd-check', { hasText: v === 'yes' ? 'Đang là bạn bè' : v === 'no' ? 'Chưa là bạn bè' : 'Tất cả' }).locator('input').check(),
    }
  },
  // Displayed count of each result box (null = not shown).
  async resultCounts(page) {
    return page.evaluate(results => {
      const labels = [...document.querySelectorAll('[data-testid="chd-results"] label')]
      return labels.map((l, i) => {
        const t = (l.querySelector('.chd-count')?.textContent || '').trim()
        return { result: results[i], text: t, n: /^\d[\d.]*$/.test(t) ? Number(t.replace(/\./g, '')) : null }
      })
    }, RESULTS)
  },
  truncatedVisible: async page => (await page.locator('.chd-footer').innerText()).includes('Chỉ lấy'),
}

const web = {
  name: 'web',
  dialog: page => page.getByRole('dialog', { name: 'Lấy data từ chiến dịch cũ' }),
  table: '.ch-table',
  footer: '.ch-footer',
  selectedText: '.ch-footer-left [role="status"]',
  resultsSection: 'section[aria-label="Kết quả"]',
  engagementSection: 'section[aria-label="Tương tác"]',
  codesSection: 'section[aria-label="Lý do"]',
  campaignItem: 'section[aria-label="Chiến dịch"] label.ch-campaign',
  allCampaigns: '.ch-campaign-list > label.ch-check:not(.ch-campaign)',
  confirm: '.ch-confirm',
  closeX: '.ch-header button.btn-icon',
  dateInputs: async page => [page.getByLabel('Từ ngày', { exact: true }), page.getByLabel('Đến ngày', { exact: true })],
  async openMulti(page, which) {
    const summary = page.locator(`summary[aria-label="${which === 'accounts' ? 'Tài khoản' : 'Loại chiến dịch'}"]`)
    if ((await summary.getAttribute('aria-disabled')) === 'true') return null
    await summary.click()
    const details = summary.locator('xpath=..')
    return { options: details.locator('.ch-multi-list label'), close: () => summary.click() }
  },
  async customerInputs(page) {
    const minDays = page.getByLabel('Gửi lần cuối cách đây ít nhất', { exact: true })
    if (!(await minDays.count())) return null
    return {
      minDays,
      maxSends: page.getByLabel('Đã gửi tối đa', { exact: true }),
      setFriend: async v => page.getByLabel('Bạn bè', { exact: true }).selectOption(v || ''),
    }
  },
  async resultCounts(page) {
    return page.evaluate(results => {
      const labels = [...document.querySelectorAll('section[aria-label="Kết quả"] label')]
      return labels.map((l, i) => {
        const m = (l.textContent || '').match(/\(([\d.]+)\)\s*$/)
        return { result: results[i], text: m ? m[1] : '', n: m ? Number(m[1].replace(/\./g, '')) : null }
      })
    }, RESULTS)
  },
  truncatedVisible: async page => (await page.locator('.ch-modal').innerText()).includes('Chỉ lấy'),
}

module.exports = { desktop, web, RESULTS }
