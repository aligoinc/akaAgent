#!/usr/bin/env node
/**
 * Đăng fanpage khi tài khoản bật "Chạy ngẫu nhiên" (bộ chạy cũ; anh bảo "Làm đi" 04/12/2026, docs/FANPAGE_PLAN.md mục 0):
 * bộ chạy cũ trên bản Desktop mới chạy bản "[engine]" của workflow đăng fanpage (block mới, có video / Reels) khi đăng bằng API.
 *  1. Luật chọn workflow (src/shared/facebookPagePost.ts) và câu báo khi bài có video mà lượt không chạy được block mới.
 *  2. Lớp CampaignScheduler thật: selectLegacyRunWorkflow + assertPagePostApiMedia (danh mục engine và người đăng nhập là bản giả).
 *  3. Bộ chạy cũ xử lý 5 mã lỗi mới của V719 và NET01 thế nào: ActionStatusCatalog.resolve thật với cột auto_error do bộ sinh V719 khai
 *     và chính sách trạng thái chung của production (đọc chỉ đọc 04/12/2026: thành công / thất bại / lỗi / bỏ qua, id 1–4).
 *
 *   node scripts/fanpage-legacy-runner-smoke.cjs
 */
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const { createLoader, loadScheduler, root } = require('./find-data-push/load-scheduler.cjs')
const V719 = require('./build-v719-sql.cjs')
const { createLegacyContract } = require('./fanpage-fuzz/legacy-contract.cjs')

let passed = 0
let failed = 0
const check = async (label, fn) => {
  try { await fn(); passed++; console.log(`PASS ${label}`) } catch (err) { failed++; console.log(`FAIL ${label}: ${err.stack || err.message}`) }
}

const ENGINE_WORKFLOW = 326
const LEGACY_WORKFLOW = 226
const TEST_WORKFLOW = 250
const SENTENCE = 'Chưa tải được workflow chạy chiến dịch này, vui lòng thử lại sau'

async function main() {
  const load = createLoader()
  const shared = load(path.join(root, 'src/shared/facebookPagePost.ts'))

  await check('luật chọn workflow: chỉ đăng fanpage bằng API mới dùng bản "[engine]"; giao diện, workflow test, thiếu danh mục thì giữ workflow cũ', () => {
    const pick = (over = {}) => shared.resolveLegacyPagePostWorkflow({ actionId: 'facebook_page_post', pagePostMode: 'api', useTestWorkflow: false,
      legacyWorkflowId: LEGACY_WORKFLOW, engineWorkflowId: ENGINE_WORKFLOW, ...over })
    assert.deepEqual(pick(), { workflowId: ENGINE_WORKFLOW, engineCopy: true })
    assert.deepEqual(pick({ pagePostMode: undefined }), { workflowId: ENGINE_WORKFLOW, engineCopy: true }, 'thiếu chế độ = API (mặc định của form)')
    assert.deepEqual(pick({ pagePostMode: '' }), { workflowId: ENGINE_WORKFLOW, engineCopy: true })
    assert.deepEqual(pick({ pagePostMode: 'ui' }), { workflowId: LEGACY_WORKFLOW, engineCopy: false })
    assert.deepEqual(pick({ useTestWorkflow: true, legacyWorkflowId: TEST_WORKFLOW }), { workflowId: TEST_WORKFLOW, engineCopy: false })
    for (const engineWorkflowId of [null, undefined, 0, -3, NaN, 1.5, 'abc']) {
      assert.deepEqual(pick({ engineWorkflowId }), { workflowId: LEGACY_WORKFLOW, engineCopy: false }, String(engineWorkflowId))
    }
    assert.deepEqual(pick({ engineWorkflowId: '326' }), { workflowId: ENGINE_WORKFLOW, engineCopy: true }, 'PostgREST có thể trả số dạng chuỗi')
    assert.deepEqual(pick({ legacyWorkflowId: undefined }), { workflowId: undefined, engineCopy: false }, 'loại chưa gắn workflow: giữ câu báo cũ')
    for (const actionId of ['facebook_group_post', 'facebook_timeline_post', 'facebook_page_to_message', 'zalo_message_phone']) {
      assert.deepEqual(pick({ actionId }), { workflowId: LEGACY_WORKFLOW, engineCopy: false }, actionId)
    }
  })

  await check('câu báo: chỉ khi bài có video mà lượt không chạy block mới; ảnh / chữ không bao giờ bị chặn', () => {
    assert.equal(shared.pagePostVideoRunnerError(1, true), null)
    assert.equal(shared.pagePostVideoRunnerError(0, false), null)
    assert.equal(shared.pagePostVideoRunnerError(0, true), null)
    assert.equal(shared.pagePostVideoRunnerError(1, false), SENTENCE)
    assert.ok(!/ngẫu nhiên/i.test(SENTENCE))
  })

  // ---- Lớp bộ lập lịch thật
  const state = { user: { facebookEngineV2: true, useTestWorkflow: false }, catalog: 'ok', catalogCalls: 0 }
  const engineRepo = {
    loadFacebookEngineCatalog: async () => {
      state.catalogCalls++
      if (state.catalog === 'error') throw new Error('Không đọc được workflow engine Facebook: fetch failed')
      const workflows = new Map()
      if (state.catalog === 'ok') workflows.set('facebook_page_post', { purpose: 'facebook_page_post', workflowId: ENGINE_WORKFLOW })
      workflows.set('facebook_group_post', { purpose: 'facebook_group_post', workflowId: 321 })
      return { loadedAt: Date.now(), workflows, steps: [] }
    },
    loadFacebookRuntimeSettings: async () => ({}),
    cachedFacebookRuntimeSettings: () => null
  }
  const { CampaignScheduler } = loadScheduler({
    '../data/repositories/facebookEngineRepository': engineRepo,
    '../data/currentUser': { getCurrentUser: () => state.user }
  })
  const makeScheduler = () => {
    const scheduler = Object.create(CampaignScheduler.prototype)
    scheduler.legacyPagePostEngineCopies = new Set()
    scheduler.engineContentIndexTakers = new Map()
    return scheduler
  }
  const action = { id: 'facebook_page_post', workflowId: LEGACY_WORKFLOW, testWorkflowId: TEST_WORKFLOW }
  const campaign = (over = {}) => ({ id: 77, actionId: 'facebook_page_post', extraSettings: { pagePostMode: 'api' }, ...over })
  const reset = () => { state.user = { facebookEngineV2: true, useTestWorkflow: false }; state.catalog = 'ok'; state.catalogCalls = 0 }

  await check('bộ lập lịch: lượt bộ cũ đăng fanpage API chạy workflow "[engine]" 326, ghi nhớ theo chiến dịch', async () => {
    reset()
    const scheduler = makeScheduler()
    const selection = await scheduler.selectLegacyRunWorkflow(campaign(), action)
    assert.equal(selection.workflowId, ENGINE_WORKFLOW)
    assert.equal(selection.missingNote, 'Loại chiến dịch chưa được liên kết workflow')
    assert.ok(scheduler.legacyPagePostEngineCopies.has(77))
    assert.equal(state.catalogCalls, 1)
  })

  await check('bộ lập lịch: đăng trên giao diện, loại chiến dịch khác, tắt engine, workflow test, danh mục lỗi / thiếu → workflow cũ, không ghi nhớ', async () => {
    const cases = [
      ['giao diện', () => {}, campaign({ extraSettings: { pagePostMode: 'ui' } }), action, LEGACY_WORKFLOW, 1],
      ['đăng nhóm', () => {}, campaign({ actionId: 'facebook_group_post' }), { id: 'facebook_group_post', workflowId: 1 }, 1, 0],
      ['engine tắt (tắt khẩn cấp)', () => { state.user.facebookEngineV2 = false }, campaign(), action, LEGACY_WORKFLOW, 0],
      ['chưa đăng nhập', () => { state.user = null }, campaign(), action, LEGACY_WORKFLOW, 0],
      ['workflow test', () => { state.user.useTestWorkflow = true }, campaign(), action, TEST_WORKFLOW, 1],
      ['danh mục lỗi', () => { state.catalog = 'error' }, campaign(), action, LEGACY_WORKFLOW, 1],
      ['danh mục chưa có đăng fanpage', () => { state.catalog = 'missing' }, campaign(), action, LEGACY_WORKFLOW, 1]
    ]
    for (const [label, arrange, c, a, expected, calls] of cases) {
      reset()
      arrange()
      const scheduler = makeScheduler()
      scheduler.legacyPagePostEngineCopies.add(c.id) // dấu của lượt trước phải được bỏ
      const selection = await scheduler.selectLegacyRunWorkflow(c, a)
      assert.equal(selection.workflowId, expected, label)
      assert.equal(scheduler.legacyPagePostEngineCopies.has(c.id), false, `${label}: không được ghi nhớ`)
      assert.equal(state.catalogCalls, calls, `${label}: số lần đọc danh mục`)
    }
  })

  await check('bộ lập lịch: loại chưa gắn workflow giữ câu báo cũ, không đọc danh mục', async () => {
    reset()
    const scheduler = makeScheduler()
    const selection = await scheduler.selectLegacyRunWorkflow(campaign(), { id: 'facebook_page_post', workflowId: null, testWorkflowId: null })
    assert.equal(selection.workflowId, undefined)
    assert.equal(selection.missingNote, 'Loại chiến dịch chưa được liên kết workflow')
    assert.equal(state.catalogCalls, 0)
  })

  await check('bộ lập lịch: bài có video qua được khi lượt chạy block mới (engine hoặc bộ cũ mượn bản "[engine]"), không thì báo câu "chưa tải được workflow"', async () => {
    reset()
    const video = ['/tmp/a.mp4']
    const images = ['/tmp/a.jpg', '/tmp/b.png']
    const scheduler = makeScheduler()
    const c = campaign()
    assert.throws(() => scheduler.assertPagePostApiMedia(c, video, false), { message: SENTENCE })
    assert.doesNotThrow(() => scheduler.assertPagePostApiMedia(c, images, false), 'ảnh không bị chặn ở workflow cũ')
    assert.doesNotThrow(() => scheduler.assertPagePostApiMedia(c, [], false), 'chỉ chữ không bị chặn')
    await scheduler.selectLegacyRunWorkflow(c, action)
    assert.doesNotThrow(() => scheduler.assertPagePostApiMedia(c, video, false))
    assert.doesNotThrow(() => scheduler.assertPagePostApiMedia(c, video, true), 'Reels 1 video')
    assert.throws(() => scheduler.assertPagePostApiMedia(c, [...video, ...images], false), /không cho đăng ảnh cùng video/)
    assert.throws(() => scheduler.assertPagePostApiMedia(c, images, true), /Reels lên fanpage cần đúng 1 video/)
    // Lượt sau chạy lại workflow cũ (danh mục lỗi): dấu bị bỏ, video lại bị chặn.
    state.catalog = 'error'
    await scheduler.selectLegacyRunWorkflow(c, action)
    assert.throws(() => scheduler.assertPagePostApiMedia(c, video, false), { message: SENTENCE })
    // Engine v2 (không qua selectLegacyRunWorkflow) vẫn qua như trước.
    scheduler.engineContentIndexTakers.set(c.id, async () => 0)
    assert.doesNotThrow(() => scheduler.assertPagePostApiMedia(c, video, false))
  })

  // ---- Bộ chạy cũ xử lý các mã lỗi của block mới (hợp đồng dùng chung với tầng block của bộ kiểm thử lặp)
  const legacy = createLegacyContract()
  const failure = (errorCode, operationState = 'not_committed', over = {}) => ({ actionCode: 'fb_post_page',
    statusCode: ['err_network_offline', 'err_media_video_too_large', 'err_media_local_file_missing'].includes(errorCode) ? 'campaign_detail_error' : 'campaign_detail_failed',
    errorCode, inputDataId: 4242, operationState, message: 'câu của block', data: { source: 'fb_page_post_api', pageUid: '1', mediaKind: 'video' }, ...over })

  await check('bộ chạy cũ: FB58–FB61 ghi "thất bại", không tính lượt, không cộng chuỗi, Page đóng, chiến dịch chạy tiếp', () => {
    const codes = V719.CODES.filter(c => c.kind !== 'pause')
    assert.deepEqual(codes.map(c => c.pub), ['FB58', 'FB59', 'FB60', 'FB61'])
    for (const code of codes) {
      assert.deepEqual(V719.legacyOf(code), { detailMode: 'inherit', statusCampaign: null, notiCampaign: null }, code.pub)
      for (const state of ['not_committed', 'unknown', 'committed']) {
        assert.deepEqual(legacy.problemsOf(failure(code.code, state), 4242), [], `${code.pub} ${state}`)
        const { effective, target, campaign } = legacy.accept(failure(code.code, state), 4242)
        assert.deepEqual([effective.createDetail, effective.statusValue, effective.countsTowardLimit, effective.badTargetEffect, effective.resetErrorStreak,
          target.inputEffect, campaign], [true, 'thất bại', false, 'ignore', false, 'complete', null], `${code.pub} ${state}`)
      }
    }
  })

  await check('bộ chạy cũ: CFG22 ghi "lỗi" cho Page đang chạy (không tính lượt) rồi tạm dừng chiến dịch với câu đã có của engine', () => {
    const code = V719.CODES.find(c => c.kind === 'pause')
    assert.equal(code.pub, 'CFG22')
    const row = V719.legacyOf(code)
    assert.deepEqual(row, { detailMode: null, statusCampaign: 'tạm dừng',
      notiCampaign: 'Video đăng fanpage nặng hơn 100 MB (CFG22). Mở chiến dịch, chọn video tối đa 100 MB rồi bấm Tiếp tục chiến dịch.' })
    assert.equal(row.notiCampaign, V719.POLICIES.find(p => p.error_code === code.code).campaign_note_template, 'cùng câu với ghi chú dừng của engine')
    assert.deepEqual(legacy.problemsOf(failure(code.code), 4242), [])
    const { effective, campaign } = legacy.accept(failure(code.code), 4242)
    assert.deepEqual([effective.createDetail, effective.statusValue, effective.countsTowardLimit, campaign], [true, 'lỗi', false, 'tạm dừng'])
  })

  await check('bộ chạy cũ: NET01 / CFG20 (dòng dùng chung, không đổi) ghi "lỗi", không tính lượt, Page đóng; khác engine (về hàng đợi) là giới hạn đã báo anh', () => {
    for (const code of ['err_network_offline', 'err_media_local_file_missing']) {
      assert.deepEqual(legacy.problemsOf(failure(code), 4242), [], code)
      const { effective, target } = legacy.accept(failure(code), 4242)
      assert.deepEqual([effective.createDetail, effective.statusValue, effective.countsTowardLimit, target.inputEffect], [true, 'lỗi', false, 'complete'], code)
    }
    assert.equal(legacy.accept(failure('err_network_offline'), 4242).campaign, 'chờ xử lý')
  })

  await check('bộ chạy cũ: kết quả sai hợp đồng bị bắt (mã lạ, sai lượt, thiếu trạng thái gửi, trạng thái lạ) thay vì lọt xuống máy khách', () => {
    const bad = [
      [failure('err_fb_page_unknown_new_code'), /mã lỗi bộ chạy cũ chưa biết/],
      [failure('err_fb_page_not_managed', 'not_committed', { inputDataId: 9 }), /inputDataId không thuộc lượt/],
      [failure('err_fb_page_not_managed', 'not_committed', { inputDataId: '42x' }), /inputDataId không thuộc lượt/],
      [failure('err_fb_page_not_managed', 'maybe'), /bộ chạy cũ từ chối/],
      [failure('err_fb_page_not_managed', 'not_committed', { statusCode: 'campaign_detail_nope' }), /bộ chạy cũ từ chối/],
      [failure('err_fb_page_not_managed', 'not_committed', { actionCode: 'fb_post_group' }), /thao tác lạ/]
    ]
    for (const [row, pattern] of bad) {
      const issues = legacy.problemsOf(row, 4242)
      assert.equal(issues.length, 1, JSON.stringify(row))
      assert.match(issues[0], pattern)
    }
    assert.deepEqual(legacy.problemsOf(failure('err_fb_page_not_managed', 'not_committed', { inputDataId: null }), 4242), [], 'bỏ trống inputDataId: lấy data của lượt')
    assert.deepEqual(legacy.problemsOf(failure('err_fb_page_not_managed', 'not_committed', { inputDataId: '4242' }), 4242), [])
  })

  await check('migration V719: 5 dòng auto_error mới có cột của bộ chạy cũ; block bộ cũ 2669 không bị đụng', () => {
    const fs = require('node:fs')
    const sql = fs.readFileSync(path.join(root, 'migrations', `${V719.NAME}.sql`), 'utf8')
    assert.ok(sql.includes('customer_title, customer_help, detail_mode, update_status_campaign)'))
    assert.equal((sql.match(/, 'inherit', NULL\)/g) || []).length, 4)
    assert.equal((sql.match(/, NULL, 'tạm dừng'\)/g) || []).length, 1)
    assert.ok(!/UPDATE public\.auto_blocks[^;]*WHERE id = 2669/.test(sql), 'không có lệnh sửa block 2669')
    assert.ok(sql.includes('postflight: block bộ cũ 2669 bị đổi'))
    assert.ok(sql.includes('postflight: cột bộ chạy cũ của mã mới sai'))
  })

  console.log(`\n${passed} đạt, ${failed} hỏng`)
  if (failed) process.exitCode = 1
}

main().catch(error => { console.error(error); process.exitCode = 1 })
