const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { build } = require('esbuild')
const { _electron } = require('playwright')

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'akaagent-data-validation-ui-'))
  let app
  try {
    await build({ entryPoints: [join(__dirname, 'campaign-data-validation-ui-smoke.tsx')], outdir: directory,
      bundle: true, platform: 'browser', format: 'iife', jsx: 'automatic', target: 'chrome120',
      define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
    writeFileSync(join(directory, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-data-validation-ui-smoke.css"><body><div id="root"></div><script src="campaign-data-validation-ui-smoke.js"></script></body></html>')
    writeFileSync(join(directory, 'main.cjs'), `const { app, BrowserWindow } = require('electron'); app.whenReady().then(() => {
      const win = new BrowserWindow({ show: false, width: 1550, height: 1100, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      win.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/.test(details.url) }));
      win.loadFile(${JSON.stringify(join(directory, 'index.html'))});
    });`)
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({ executablePath: require('electron'), args: [join(directory, 'main.cjs')], cwd: resolve(__dirname, '..'), env })
    const page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    await page.waitForFunction(() => !!window.dataValidationSmoke)
    const form = page.locator('.campaign-full-modal')
    const save = form.getByRole('button', { name: 'Tạo chiến dịch', exact: true })
    const snapshot = () => page.evaluate(() => window.dataValidationSmoke.state)
    const open = async (scenario) => {
      await page.evaluate(value => window.dataValidationSmoke.open(value), scenario)
      await save.waitFor()
    }
    const waitForAlert = text => page.waitForFunction(value => window.dataValidationSmoke.state.alerts.some(alert => alert.message.includes(value)), text)
    const assertNoActivation = state => assert.equal(state.calls.filter(call => call.method === 'updateCampaign' && call.args[1]?.status === 'chờ xử lý').length, 0)

    if (process.env.OLD_PHONE_SMOKE) {
      const capture = async name => {
        if (!process.env.AKA_SMOKE_SKIP_SCREENSHOT) {
          await page.screenshot({path:join(process.env.OLD_PHONE_SCREENSHOTS || tmpdir(), 'desktop-'+name+'.png'),scale:'css'})
        }
      }
      await open({oldPhone:true,formData:{actionId:'zalo_message_phone',accountIds:[],recentDeliveryCooldownEnabled:false},rows:[]})
      const button=page.getByRole('button',{name:'Chọn khách hàng cũ',exact:true})
      await button.click()
      const picker=page.locator('.old-phone-scan')
      const status=picker.locator('.old-phone-scan-status')
      await status.getByText('Đang chờ lượt đọc…').waitFor()
      await capture('waiting')
      await picker.getByRole('button',{name:'Dừng',exact:true}).click()
      await status.getByRole('button',{name:'Đọc lại',exact:true}).click({timeout:1000})
      assert.equal(await picker.getByText('Đang dừng...').count(),0)
      await picker.getByRole('button',{name:'Dừng',exact:true}).click()
      await status.getByRole('button',{name:'Dùng 5.000 SĐT đã đọc'}).waitFor()
      await status.getByText(/0 \/ 1 chiến dịch/).waitFor()
      await capture('progress')
      await picker.getByRole('button',{name:/Tất cả tài khoản Zalo \(3\)/}).click()
      await picker.getByRole('menuitemcheckbox',{name:'Fixture 13'}).click()
      await picker.getByRole('button',{name:'Tải data',exact:true}).click()
      await page.waitForFunction(()=>window.dataValidationSmoke.state.calls.some(c=>c.method==='oldPhoneCustomers' && c.args[0].scope?.accountIds?.length===2))
      await picker.getByRole('button',{name:'Dừng',exact:true}).click()
      await status.getByRole('button',{name:'Đọc tiếp'}).waitFor()
      await picker.getByRole('button',{name:'Mọi chiến dịch'}).click()
      await picker.locator('.old-phone-scan-campaign-search select').selectOption('deleted')
      await picker.getByRole('menuitemcheckbox',{name:/Chăm sóc/}).click()
      await capture('campaigns')
      await picker.getByRole('button',{name:'Tải data',exact:true}).click()
      await picker.getByRole('button',{name:'Dừng',exact:true}).click()
      await status.getByRole('button',{name:'Đọc tiếp'}).click()
      await picker.getByText('Hiển thị 1-100/20.000 data').waitFor()
      assert.ok((await snapshot()).calls.some(c=>c.method==='oldPhoneCustomers' && c.args[0].scope?.campaignIds?.[0]===1))
      await capture('done')
      {
        const search=picker.locator('.data-scan-search input')
        const t0=Date.now()
        await search.pressSequentially('An 19',{delay:60})
        await page.waitForFunction(()=>document.querySelector('.old-phone-scan tbody tr')?.textContent?.includes('An 19'))
        console.log('Search "An 19" typed and shown in',Date.now()-t0,'ms')
        await search.fill('')
        await picker.getByText('Hiển thị 1-100/20.000 data').waitFor()
      }
      await picker.locator('.data-scan-range input').nth(0).fill('101')
      await picker.locator('.data-scan-range input').nth(1).fill('250')
      await picker.getByRole('button',{name:'Tích chọn'}).click()
      await picker.getByText('150 đã tích chọn').waitFor()
      await picker.locator('input[type=date]').nth(0).fill('2025-11-01')
      await picker.locator('input[type=date]').nth(1).fill('2025-11-30')
      await picker.getByRole('button',{name:'Tải data',exact:true}).click()
      await status.getByText('Đã đọc tới mức tối đa của một lần đọc. Bạn có thể dùng các SĐT đã đọc.',{exact:false}).waitFor()
      assert.equal(await status.getByRole('button',{name:'Đọc tiếp'}).count(),0)
      assert.equal(await picker.getByRole('alert').count(),0)
      await status.getByRole('button',{name:'Dùng 1 SĐT đã đọc'}).click()
      await picker.locator('thead input[type=checkbox]').click()
      await picker.getByText('1 đã tích chọn',{exact:true}).waitFor()
      console.log('PASS Desktop date label and memory stop: keeps partial selection, no alert or resume')
      await picker.getByRole('button',{name:'Huỷ'}).click()
      await open({oldPhone:true,formData:{actionId:'zalo_message_phone',recentDeliveryCooldownEnabled:false},rows:[]})
      await button.click()
      await picker.getByText('Hiển thị 1-100/20.000 data').waitFor({timeout:15000})
      await picker.locator('thead input[type=checkbox]').click()
      await picker.getByText('20.000 đã tích chọn').waitFor()
      await picker.getByRole('button',{name:'Chọn',exact:true}).click()
      await picker.getByText(/Đã chọn 20\.000 khách\. Data được chia đều cho 3 tài khoản gửi\./).waitFor()
      assert.equal(await picker.getByText(/bỏ 0 SĐT/).count(),0)
      await capture('confirm')
      assert.deepEqual(await picker.locator('.old-phone-scan-senders tbody tr td:last-child').allTextContents(),['6.667','6.667','6.666','20.000'])
      await picker.getByRole('button',{name:'Thêm 20.000 SĐT'}).click()
      await picker.waitFor({state:'detached'})
      await form.getByText(/20\.000 từ khách hàng cũ/).waitFor()
      const grid = form.locator('.campaign-grid.old-phone-data')
      await grid.locator('..').evaluate(el => el.scrollIntoView({block:'center'}))
      await capture('form')
      const layout = await grid.locator('tbody tr').evaluateAll(rows => rows.map(row=>{
        const phone=row.querySelector('td:nth-child(3) input')
        const origin=row.querySelector('td.phone-origin')
        const range=document.createRange()
        range.selectNodeContents(origin)
        return {digits:phone.value.length,input:phone.clientWidth,required:phone.scrollWidth,origin:origin.clientWidth,lines:range.getClientRects().length}
      }))
      console.log('Desktop grid',layout.length,layout[0])
      assert.equal(layout.length,100)
      assert.ok(layout.every(r=>r.digits===10 && r.input>=r.required && r.lines===1))
      await save.click()
      await page.waitForFunction(()=>window.dataValidationSmoke.state.calls.filter(c=>c.method==='createCampaignInputDataBatch').length===3)
      const writes=(await snapshot()).calls.filter(c=>c.method==='createCampaignInputDataBatch').map(c=>c.args[0])
      assert.deepEqual(writes.map(w=>w.length),[6667,6667,6666])
      assert.equal(new Set(writes.flat().map(r=>r.phone)).size,20000)
      assert.ok(writes.flat().every(r=>!r.uid&&r.name))
      console.log('PASS Electron real form, fake IPC: no account, multiple sources, campaign filter, stop/resume, 20k, split, no UID')
      return
    }
    await open({})
    await save.click()
    await waitForAlert('Có 1 data hợp lệ nhưng đang chia đều cho 3 tài khoản')
    assert.equal((await snapshot()).calls.filter(call => call.method === 'createCampaign').length, 0)
    assert.equal(await form.getByPlaceholder('Nhập tên chiến dịch...').inputValue(), 'Kiểm tra data rỗng')
    // Cửa sổ ẩn trong container cloud làm chụp màn hình treo: đặt AKA_SMOKE_SKIP_SCREENSHOT=1 để bỏ qua.
    if (!process.env.AKA_SMOKE_SKIP_SCREENSHOT) await page.screenshot({ path: '/tmp/akaagent-empty-split-validation.png' })
    console.log('PASS split: counts normalized targets, rejects 1 valid / 3 accounts before creating')

    await open({ rows: [{ uid: '', name: 'Chỉ có tên' }] })
    await save.click()
    await waitForAlert('Vui lòng chọn ít nhất một group Zalo.')
    assert.equal((await snapshot()).calls.filter(call => call.method === 'createCampaign').length, 0)
    await form.getByRole('button', { name: 'Lưu nháp', exact: true }).click()
    await page.waitForFunction(() => window.dataValidationSmoke.state.calls.some(call => call.method === 'saveCampaignDraft'))
    assert.equal((await snapshot()).calls.filter(call => call.method === 'createCampaign').length, 0)
    console.log('PASS empty: rejects creation but allows saving an unfinished draft')

    for (const insertedCount of [0, 1]) {
      await open({ formData: { accountIds: [11] }, rows: [{ uid: 'group-1' }, { uid: 'group-2' }], insertedCount })
      await save.click()
      await waitForAlert(`Không lưu đủ data chiến dịch (${insertedCount}/2 dòng)`)
      const state = await snapshot()
      const creates = state.calls.filter(call => call.method === 'createCampaign')
      assert.equal(creates.length, 1)
      assert.equal(creates[0].args[0].status, 'tạm dừng')
      assertNoActivation(state)
      assert.equal(state.calls.filter(call => call.method === 'completeCampaignDraft').length, 0)
      console.log(`PASS write count ${insertedCount}/2: stays paused, draft remains available`)
    }

    await open({ rows: [{ uid: 'group-1' }, { uid: 'group-2' }, { uid: 'group-3' }] })
    await save.click()
    await waitForAlert('Lưu chiến dịch thành công!')
    let state = await snapshot()
    assert.deepEqual(state.calls.filter(call => call.method === 'createCampaignInputDataBatch').map(call => call.args[0].length), [1, 1, 1])
    assert.equal(state.calls.filter(call => call.method === 'updateCampaign' && call.args[1]?.status === 'chờ xử lý').length, 3)
    assert.deepEqual(state.errors, [])
    // The production success callback closes after 1.2 seconds; let it finish before reopening.
    await form.waitFor({ state: 'detached' })
    console.log('PASS valid split: every account receives one row before activation')

    await open({ formData: { accountIds: [11], actionId: 'zalo_message_friend', zaloFriendTargetMode: 'all_friends' }, rows: [] })
    await save.click()
    await waitForAlert('Lưu chiến dịch thành công!')
    state = await snapshot()
    assert.equal(state.calls.filter(call => call.method === 'createCampaignInputDataBatch').length, 0)
    assert.equal(state.calls.filter(call => call.method === 'updateCampaign' && call.args[1]?.status === 'chờ xử lý').length, 1)
    assert.deepEqual(state.errors, [])
    console.log('PASS runtime source: all-friends campaign can materialize targets later')
    await form.waitFor({ state: 'detached' })

    for (const actionId of ['facebook_timeline_post', 'facebook_newsfeed_interaction']) {
      // Old drafts can retain one target and split=true while the Data section is hidden.
      await open({ formData: { accountIds: [41, 42, 43], actionId,
        ...(actionId === 'facebook_newsfeed_interaction' ? { enablePostLike: true, newsfeedLikeKind: 'Bài viết về sản phẩm', newsfeedLikeLimit: 1 } : {}) },
        rows: [{ uid: 'old-target' }] })
      await save.click()
      await waitForAlert('Lưu chiến dịch thành công!')
      state = await snapshot()
      assert.equal(state.calls.filter(call => call.method === 'createCampaignInputDataBatch').length, 0)
      assert.equal(state.calls.filter(call => call.method === 'updateCampaign' && call.args[1]?.status === 'chờ xử lý').length, 3)
      assert.deepEqual(state.errors, [])
      await form.waitFor({ state: 'detached' })
      console.log(`PASS ${actionId}: ignores stale hidden data/split settings and creates normally`)
    }

    // Mặc định chia đều theo loại chiến dịch (src/shared/campaignDataSplit.ts).
    const splitBox = form.getByRole('checkbox', { name: /Chia đều data cho các tài khoản/ })
    const batches = current => current.calls.filter(call => call.method === 'createCampaignInputDataBatch').map(call => call.args[0].map(row => row.phone || row.uid))
    const phoneRows = [{ phone: '0901000001' }, { phone: '0901000002' }, { phone: '+84 90 100 00 01' }, { phone: '0901000003' }]
    const phoneForm = { actionId: 'zalo_message_phone', accountIds: [11, 12], enableMessage: true }

    await open({ noSplitChoice: true, formData: phoneForm, rows: phoneRows })
    assert.equal(await splitBox.isChecked(), true)
    await form.getByText('Sẽ bỏ 1 dòng trùng trước khi chia đều cho các tài khoản.').waitFor()
    await save.click()
    await waitForAlert('Lưu chiến dịch thành công!')
    state = await snapshot()
    assert.deepEqual(batches(state), [['0901000001', '0901000003'], ['0901000002']])
    assert.deepEqual(state.confirms, [])
    assert.deepEqual(state.errors, [])
    await form.waitFor({ state: 'detached' })
    console.log('PASS default split: phone campaign splits by default and drops the duplicate target first')

    await open({ noSplitChoice: true, formData: phoneForm, rows: phoneRows, acceptConfirm: false })
    await splitBox.uncheck()
    await form.getByText(/một khách có thể nhận 2 lần/).waitFor()
    await save.click()
    await page.waitForFunction(() => window.dataValidationSmoke.state.confirms.length === 1)
    state = await snapshot()
    assert.equal(state.confirms[0].title, 'Mỗi tài khoản gửi cả danh sách?')
    assert(state.confirms[0].message.includes('cả 2 tài khoản sẽ cùng gửi tới 4 data'))
    assert.equal(state.calls.filter(call => call.method === 'createCampaign').length, 0)
    console.log('PASS shared confirm: turning split off asks before creating anything')

    await open({ formData: { ...phoneForm, splitDataAcrossAccounts: false, splitDataChoiceMade: true }, rows: phoneRows })
    assert.equal(await splitBox.isChecked(), false)
    await save.click()
    await waitForAlert('Lưu chiến dịch thành công!')
    state = await snapshot()
    assert.equal(state.confirms.length, 1)
    assert.deepEqual(batches(state).map(rows => rows.length), [4, 4])
    await form.waitFor({ state: 'detached' })
    console.log('PASS shared after confirm: a saved explicit choice is kept and every account receives the whole list')

    await open({ formData: { ...phoneForm, splitDataAcrossAccounts: false }, rows: phoneRows })
    assert.equal(await splitBox.isChecked(), true)
    console.log('PASS old draft: a stored false without an explicit choice follows the new default')

    await open({ noSplitChoice: true, rows: [{ uid: 'group-1' }, { uid: 'group-2' }, { uid: 'group-3' }] })
    assert.equal(await splitBox.isChecked(), false)
    await save.click()
    await waitForAlert('Lưu chiến dịch thành công!')
    state = await snapshot()
    assert.deepEqual(batches(state).map(rows => rows.length), [3, 3, 3])
    assert.deepEqual(state.confirms, [])
    await form.waitFor({ state: 'detached' })
    console.log('PASS shared default: group-target campaigns keep sharing the list without a question')

    await open({ noSplitChoice: true, formData: { actionId: 'facebook_message_friend', accountIds: [41, 42] }, rows: [{ uid: 'friend-1' }, { uid: 'friend-2' }] })
    assert.equal(await splitBox.count(), 0)
    console.log('PASS never split: Facebook friend campaigns hide the split option')

    const sourceItems = [41, 42, 43].map((accountId, index) => ({
      campaignPayload: { name: `Nguồn tìm data ${accountId}`, actionId: 'facebook_find_data_group', accountId,
        schedule: '2035-01-01T09:00:00+07:00', status: 'chờ xử lý', dataTargetSourceMode: 'direct',
        extraSettings: { isFindUid: true, isFindInGroupMembers: true, findUidTargetCampaignIds: [] } },
      details: index === 0 ? [{ uid: 'group-1' }] : [], dataGroupSnapshots: []
    }))
    const sourceScenario = items => ({
      formData: { actionId: 'facebook_message_uid', accountIds: [41], enableMessage: true },
      rows: [{ uid: 'target-1' }], values: { selectedFindDataSourceCampaignIds: [-5],
        internalCampaignDrafts: [{ tempId: -5, sourceType: 'findDataSource', actionId: 'facebook_find_data_group', items }] }
    })
    for (const invalidDetails of [[], [{ name: 'Chỉ có tên', uid: '  ' }]]) {
      const items = structuredClone(sourceItems)
      items[1].details = invalidDetails
      await open(sourceScenario(items))
      await save.click()
      await waitForAlert('Nguồn tìm data 42')
      state = await snapshot()
      assert(state.alerts.some(alert => alert.message.includes('chưa có link nhóm Facebook hợp lệ')))
      assert.equal(state.calls.filter(call => ['createCampaign', 'createCampaignInputDataBatch', 'updateCampaign', 'saveCampaignDraft', 'createCampaignCreationBundle'].includes(call.method)).length, 0)
      assert.equal(await form.getByPlaceholder('Nhập tên chiến dịch...').inputValue(), 'Kiểm tra data rỗng')
    }
    console.log('PASS stored bundle: empty/blank source children block the entire save before any write')

    const validItems = sourceItems.map((item, index) => ({ ...item, details: [{ uid: `  group-${index + 1}  ` }, { uid: '' }] }))
    await open(sourceScenario(validItems))
    await save.click()
    await waitForAlert('Lưu chiến dịch thành công!')
    state = await snapshot()
    const normalizedSourceWrites = state.calls.filter(call => call.method === 'createCampaignInputDataBatch').slice(1)
    assert.deepEqual(normalizedSourceWrites.map(call => call.args[0].map(row => row.uid)), [['group-1'], ['group-2'], ['group-3']])
    assert.equal(state.calls.filter(call => call.method === 'updateCampaign' && call.args[1]?.status === 'chờ xử lý').length, 4)
    await form.waitFor({ state: 'detached' })
    console.log('PASS stored bundle: validates and persists the same normalized child rows')

    for (const sourceMode of ['data_group', 'snapshot']) {
      const item = structuredClone(sourceItems[0])
      item.details = []
      if (sourceMode === 'data_group') Object.assign(item.campaignPayload, { dataTargetSourceMode: 'data_group', dataGroupId: 31 })
      else item.dataGroupSnapshots = [{ groupId: 31, groupName: 'Nhóm fixture' }]
      await open(sourceScenario([item]))
      await save.click()
      await waitForAlert('Lưu chiến dịch thành công')
      state = await snapshot()
      assert.equal(state.calls.filter(call => call.method === 'createCampaign').length, 2)
      assert.equal(state.calls.filter(call => call.method === (sourceMode === 'data_group' ? 'bindCampaignDataGroupSource' : 'snapshotDataGroupToCampaign')).length, 1)
      assert.equal(state.calls.filter(call => call.method === 'updateCampaign' && call.args[1]?.status === 'chờ xử lý').length, sourceMode === 'data_group' ? 2 : 1)
      await form.waitFor({ state: 'detached' })
    }
    console.log('PASS group sources: live binding stays allowed; empty snapshots stay paused')

    const targetCases = [
      ['facebook_message_uid', 'messageUidTarget', 'isFindUid', 'handleFoundUidData', 'findUidTargetCampaignIds'],
      ['facebook_comment_seeding_post', 'postLinkTarget', 'isFindPostLink', 'handleFoundPostLinkData', 'findPostLinkTargetCampaignIds'],
      ['zalo_message_phone', 'zaloMessagePhoneTarget', 'isFindPhone', 'handleFoundPhoneZaloMessagePhoneData', 'findPhoneZaloMessagePhoneTargetCampaignIds'],
      ['zalo_join_group_link', 'zaloJoinGroupLinkTarget', 'isFindLinkGroupZalo', 'handleFoundZaloGroupLinkJoinData', 'findZaloGroupLinkJoinTargetCampaignIds'],
      ['facebook_group_post', 'groupPostTarget', 'isFindFacebookGroup', 'handleFoundFacebookGroupPostData', 'findFacebookGroupPostTargetCampaignIds'],
      ['facebook_comment_seeding', 'groupCommentTarget', 'isFindFacebookGroup', 'handleFoundFacebookGroupCommentData', 'findFacebookGroupCommentTargetCampaignIds'],
      ['facebook_join_group', 'facebookJoinGroupTarget', 'isFindFacebookGroup', 'handleFoundFacebookGroupJoinData', 'findFacebookGroupJoinTargetCampaignIds'],
    ]
    const targetScenario = ([actionId, sourceType, flag, handler, field], details = []) => ({
      formData: { actionId: flag === 'isFindFacebookGroup' ? 'facebook_find_data_search' : 'facebook_find_data_group',
        accountIds: [41], isFindUid: false, isFindPhone: false, isFindLinkGroupZalo: false, isFindPostLink: false,
        isFindFacebookGroup: false, isFindInPost: true, isFindInComment: false, isFindInGroupMembers: false,
        isFindNewInteractors: false, [flag]: true, [field]: [-6] },
      rows: [{ uid: 'group-source' }],
      values: { findDataSearchKeywordsText: 'từ khóa fixture', [handler]: true,
        internalCampaignDrafts: [{ tempId: -6, sourceType, actionId, items: [{
          campaignPayload: { name: 'Chiến dịch nhận data', actionId, accountId: actionId.startsWith('zalo_') ? 11 : 41,
            schedule: '2035-01-01T09:00:00+07:00', status: 'chờ xử lý', dataTargetSourceMode: 'direct', content: 'Nội dung nhận data', extraSettings: {} },
          details, dataGroupSnapshots: []
        }] }] }
    })
    for (const target of targetCases) {
      await open(targetScenario(target))
      await save.click()
      await waitForAlert('Lưu chiến dịch thành công!')
      state = await snapshot()
      assert.equal(state.calls.filter(call => call.method === 'createCampaign').length, 2)
      assert.equal(state.calls.filter(call => call.method === 'createCampaignInputDataBatch').length, 1)
      const creates = state.calls.filter(call => call.method === 'createCampaign')
      const sourceId = state.calls.find(call => call.method === 'createCampaignInputDataBatch').args[0][0].campaignId
      assert(state.calls.some(call => call.method === 'updateCampaign' && call.args[0] === sourceId && call.args[1].extraSettings?.[target[4]]?.length === 1))
      assert.equal(creates[1].args[0].actionId, target[0])
      await form.waitFor({ state: 'detached' })
      console.log(`PASS linked target ${target[0]}: starts empty with an active producer link`)
    }

    const wrongTarget = targetScenario(targetCases[0])
    wrongTarget.values.internalCampaignDrafts[0].items[0].campaignPayload.actionId = 'zalo_message_phone'
    await open(wrongTarget)
    await save.click()
    await waitForAlert('chưa có SĐT Zalo hợp lệ')
    assert.equal((await snapshot()).calls.filter(call => call.method === 'createCampaign').length, 0)
    console.log('PASS mismatched link: a UID producer cannot exempt a phone target from initial data')

    await open(targetScenario(targetCases[2], [{ phone: '+84 90 123 45 67', name: '  Khách  ' }, { phone: '123' }]))
    await save.click()
    await waitForAlert('Lưu chiến dịch thành công!')
    state = await snapshot()
    const childWrite = state.calls.filter(call => call.method === 'createCampaignInputDataBatch')[1]
    assert.equal(childWrite.args[0].length, 1)
    assert.equal(childWrite.args[0][0].phone, '0901234567')
    assert.equal(childWrite.args[0][0].name, 'Khách')
    assert.deepEqual(state.errors, [])
    console.log('PASS per-action normalization: phone child uses phone rules even when the parent uses UID')
  } catch (error) {
    if (app) {
      const page = await app.firstWindow()
      console.error(await page.evaluate(() => ({ alerts: window.dataValidationSmoke?.state.alerts, errors: window.dataValidationSmoke?.state.errors })))
      if (!process.env.AKA_SMOKE_SKIP_SCREENSHOT) await page.screenshot({ path: '/tmp/akaagent-data-validation-failure.png' })
    }
    throw error
  } finally {
    await app?.close()
    rmSync(directory, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
