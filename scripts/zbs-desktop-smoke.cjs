// Chạy cục bộ bằng node scripts/zbs-desktop-smoke.cjs, không gọi Supabase hoặc Zalo.
'use strict'
const assert = require('node:assert/strict')
const { build } = require('esbuild')
const { join, resolve } = require('node:path')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const root = resolve(__dirname, '..')

async function run() {
  const dir = mkdtempSync(join(tmpdir(), 'aka-zbs-'))
  try {
    const file = join(dir, 'smoke.cjs')
    await build({
      stdin: {
        contents: `
          export * as zbs from './src/shared/zbsDesktop'
          export * as paths from './src/shared/journeyWebDesktop'
          export * as labels from './src/renderer/src/utils/accountLabels'
          export * as actions from './src/shared/campaignActionDescriptors'
          export * as main from './src/main/data/repositories/entitlementRepository'
          export * as renderer from './src/renderer/src/utils/entitlements'
          export * as settings from './src/main/data/repositories/webScanRepository'
        `, resolveDir: root
      },
      bundle: true, platform: 'node', format: 'cjs', outfile: file,
      plugins: [{ name: 'scope', setup(b) {
        b.onResolve({ filter: /\/(currentUser|supabaseClient|authStore)$/ }, args => ({ path: args.path, namespace: 'scope' }))
        b.onLoad({ filter: /.*/, namespace: 'scope' }, () => ({ contents: `
          export const getCurrentUser = () => globalThis.staff
          export const requireCurrentUser = getCurrentUser
          export const useAuthStore = { getState: () => ({ user: getCurrentUser() }) }
          export const getSupabaseClient = () => globalThis.db
        ` }))
      } }]
    })
    const { zbs, paths, labels, actions, main, renderer, settings } = require(file)
    const org = 42
    const switchOn = { enabled: true, organizationIds: [org] }
    for (const bad of [null, 'x', {}, { ...switchOn, enabled: false }, { ...switchOn, organizationIds: ['42'] }]) {
      assert.equal(zbs.zbsCoversOrganization(bad, org), false)
    }
    assert.equal(zbs.zbsCoversOrganization(JSON.stringify(switchOn), org), true)
    assert.equal(zbs.zbsCoversOrganization(switchOn, 1), false)
    assert.equal(zbs.zbsCoversOrganization({ enabled: true, allOrganizations: true }, 1), true)
    const reads = []
    globalThis.db = {
      from(table) { assert.equal(table, 'auto_system_settings'); return this },
      select() { return this }, eq() { return this },
      in(key, keys) { reads.push(keys); return this },
      async abortSignal() { return { data: [{ key: 'zbs.campaigns', value: JSON.stringify(switchOn) }] } }
    }
    assert.equal((await settings.loadWebScanAccess(org)).zbsEnabled, true)
    assert.deepEqual(reads, [['web_scan.campaigns', 'zbs.campaigns']])
    const action = { id: 'zbs_send', flatformType: 'zalo_oa' }
    for (const zbsEnabled of [false, true]) for (const zalo of [false, true]) {
      globalThis.staff = { organizationId: org, zbsEnabled }
      const grants = { zalo, facebookCore: !zalo }
      const ok = zbsEnabled && zalo
      assert.equal(main.canUseAccountPlatformWithEntitlements('zalo_oa', grants), ok)
      assert.equal(renderer.canUsePlatform('zalo_oa', grants), ok)
      assert.equal(main.canUseCampaignActionWithEntitlements('zbs_send', undefined, grants), ok)
      assert.equal(renderer.canUseCampaignAction(action, grants), ok)
      assert.equal(main.canUseAccountActionWithEntitlements('zbs_send', undefined, grants), ok)
      assert.equal(renderer.canUsePlatform('zalo', grants), zalo)
    }
    assert.equal(main.getCampaignActionFeature('zbs_send'), 'zalo')
    assert.equal(renderer.getCampaignActionFeature(action), 'zalo')
    assert.equal(labels.getAccountPlatformLabel(action), 'Zalo OA')
    assert.deepEqual(actions.getCampaignSupportedActionDescriptors('zbs_send'), [{ code: 'zbs_send', name: 'Gửi tin ZBS' }])
    assert.throws(() => zbs.assertDesktopCampaignWritable('zbs_send'), /ZBS/)
    assert.throws(() => zbs.assertDesktopCampaignWritable('sms_send', 'zalo_oa'), /ZBS/)
    zbs.assertDesktopCampaignWritable('sms_send', 'sms')
    const origin = 'https://agent.akabiz.net'
    for (const route of [
      '/zbs', '/zbs?accountId=3&suppressions=1', '/zbs/templates', '/zbs/new', '/zbs/new?accountId=3&templateId=777',
      '/zbs/reports', '/zbs/admin', '/zbs/admin/', '/zbs/campaigns', '/zbs/campaigns/73', '/zbs/campaigns/73?tab=report',
      '/zbs/campaigns/73/edit', '/zbs/campaigns/73/add'
    ]) {
      assert.equal(paths.journeyWebInsidePath(route), true)
      assert.equal(paths.journeyWebViewOfPath(route), 'zbs')
      const url = new URL(paths.journeyWebUrl(origin, route, 'dark', '/zbs'))
      for (const [name, value] of new URL(route, origin).searchParams) assert.equal(url.searchParams.get(name), value)
      assert.equal(url.origin, origin)
      assert.equal(url.pathname, route.split('?')[0])
      assert.equal(url.searchParams.get('embed'), 'desktop')
      assert.equal(url.searchParams.get('theme'), 'dark')
    }
    for (const bad of ['/zbs/admin/users', '/zbs/admin-tools', '/zbs/reports/1', '/zbs/../auth', '/zbs/campaigns/0', '/zbs/abc', '/zbs/campaigns/22/delete', '/zbs-other', '//other/zbs']) {
      assert.equal(paths.journeyWebInsidePath(bad), false)
    }
    assert.equal(paths.journeyWebViewOfPath('/automation/event-bot'), 'eventBot')
    assert.equal(paths.journeyWebViewOfPath('/automation/5'), 'automation')
    const permission = new URL('https://oauth.zaloapp.com/v4/oa/permission')
    permission.search = new URLSearchParams({
      app_id: '1234', redirect_uri: origin + '/api/aka-agent/zalo-oa/v1/oauth/callback',
      code_challenge: 'challenge', state: 'fake'
    }).toString()
    for (const href of [permission.href, 'https://business.zalo.me/t/12', 'https://zbs.zalo.me/', 'https://zalo.solutions/business-message/guidelines']) {
      assert.equal(paths.isZbsDesktopExternal(href, origin), true)
    }
    for (const href of [
      permission.href.replace('oauth.zaloapp.com', 'oauth.zaloapp.com.example'),
      permission.href.replace('agent.akabiz.net', 'other.example'),
      permission.href.replace('https:', 'http:'), permission.href + '&state=other',
      permission.href.replace('/v4/oa/permission', '/login'), permission.href.replace('code_challenge=', 'other='),
      'https://zbs.zalo.me.invalid/', 'https://user@zbs.zalo.me/', 'https://zalo.me:444/', 'file:///tmp',
      'http://zbs.zalo.me/', 'https://external.invalid/'
    ]) assert.equal(paths.isZbsDesktopExternal(href, origin), false)
    const url = 'blob:' + origin + '/abc'
    for (const name of ['zbs-mau-tin.xlsx', 'zbs-ket-qua.xlsx', 'zbs-dong-loi.xlsx']) {
      assert.equal(paths.isZbsDesktopDownload(url, name, origin), true)
      assert.equal(paths.isZbsDesktopDownload('blob:https://other.example/abc', name, origin), false)
      assert.equal(paths.isZbsDesktopDownload(url, name + '.exe', origin), false)
    }
    console.log('PASS ZBS Desktop: quyền theo tổ chức và gói, tài khoản, thao tác, bảo vệ ghi, đường nhúng, tải Excel')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
