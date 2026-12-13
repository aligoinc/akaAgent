#!/usr/bin/env node
// Nhóm data cho "TikTok - Comment seeding" (V768) trên Electron ẩn, IPC giả lập: cửa sổ "Quản lý nhóm data" → "Thêm từ file data" của nhóm
// TikTok, và form "Thêm data" → "Thêm bằng nhóm" của chiến dịch TikTok đã có.
//   node scripts/tiktok/run-data-group-ui-smoke.cjs     (TIKTOK_DG_SHOTS=<thư mục> để chụp màn hình)
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const XLSX = require('xlsx')
const { build } = require('esbuild')
const { _electron } = require('playwright')
const root = path.resolve(__dirname, '../..')

const harness = `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import Manager from './src/renderer/src/components/DataScan/DataGroupManagerModal';
import AddData from './src/renderer/src/components/CampaignPanels/AddDataToCurrentCampaignModal';
import {useUiStore} from './src/renderer/src/stores/uiStore';
import {useAuthStore} from './src/renderer/src/stores/authStore';
import {useCampaignStore} from './src/renderer/src/stores/campaignStore';
import './src/renderer/src/styles/global.css';
const clone=v=>JSON.parse(JSON.stringify(v));
const state={alerts:[],ingests:[],submitted:[],snapshots:[],groupQueries:[],catalogReady:true};
const TYPES=[{id:34,code:'phone',name:'Số điện thoại'},{id:101,code:'tiktok_person',name:'TikTok · Tài khoản'},{id:102,code:'tiktok_video_url',name:'TikTok · Link video'},{id:103,code:'tiktok_search_keyword',name:'TikTok · Từ khoá'}];
const group=(id,name,typeId)=>{const type=TYPES.find(t=>t.id===typeId);return {id,name,color:'#10b981',revision:1,dataTypeCode:type?.code||null,dataTypeName:type?.name||null,dataTypeCategoryItemId:typeId,
  boundZaloAccountId:null,boundZaloAccountName:null,activeMembershipCount:2,isDelete:false,datasetSyncMode:'manual',access:{role:'owner'}}};
const groups=[group(201,'Khách TikTok',101),group(202,'Từ khoá quán ăn',103),group(203,'Gom chung',null),group(204,'SĐT khách',34)];
const MAPPED=[101,103].map(id=>{const type=TYPES.find(t=>t.id===id);return {dataTypeCategoryItemId:id,dataTypeCode:type.code,dataTypeName:type.name,automationDataType:'facebook_uid',targetContactType:id===101?'person':'campaign_input',canSource:false,canTarget:true}});
window.electronAPI={
  listAccounts:async()=>[],listDataTypeCategoryItems:async()=>state.catalogReady?TYPES:TYPES.filter(t=>t.id!==103),
  getDataGroupAccountOptions:async()=>[{accountId:null,accountName:'Không gắn tài khoản',disabledReason:null}],
  listDataGroups:async(query={})=>{state.groupQueries.push(clone(query));
    const list=groups.filter(g=>g.dataTypeCategoryItemId===null||((query.compatibleDataTypeCategoryItemId==null||g.dataTypeCategoryItemId===query.compatibleDataTypeCategoryItemId)&&(!query.compatibleActionId||g.dataTypeCategoryItemId===101||g.dataTypeCategoryItemId===103)));
    return {groups:clone(list),total:list.length}},
  listDataGroupMembers:async()=>({members:[],total:0}),listDataGroupDatasets:async()=>[],getDataGroupLatestIngestStats:async()=>({}),
  getDataGroupPanel:async id=>({group:{...groups.find(g=>g.id===id),creatorName:'Người kiểm thử'},summary:{activeMembershipCount:2,runCount:0,campaignCount:0},quality:{withLinkCount:0,withPhoneCount:0,withUidCount:2,duplicateCount:0},sourceBreakdown:[],dataTypeBreakdown:[],accountBreakdown:[],tags:[],history:[],campaigns:[]}),
  getDataGroupDynamicFilter:async id=>({groupId:id,boundZaloAccountId:null,isEnabled:false,revision:1,matchedCount:0,lastEnteredCount:0,lastExitedCount:0,rules:[],catalog:{fields:[],operators:[],scopes:[],joins:[]},values:[],accounts:[]}),
  dataGroupMemberMatches:async()=>({ok:true,data:{enabled:true}}),campaignInputDuplicates:async()=>({ok:true,data:{audience:'off',defaultDays:30,maxDays:365}}),
  campaignAddDataPreview:async()=>({ok:false,code:'append_preview_disabled',message:'Tắt.'}),
  ingestDataGroup:async request=>{state.ingests.push(clone(request));return {requestId:request.requestId,groupId:request.groupId,groupRevision:2,insertedMembershipCount:request.rows.length,reactivatedMembershipCount:0,
    alreadyMemberCount:0,insertedInputCount:0,alreadySeenInputCount:0,incompatibleCount:0,conflictCount:0,invalidCount:0,conflicts:[]}}
};
useUiStore.setState({showAlert:(message,type)=>state.alerts.push({message,type})});
useAuthStore.setState({user:{staffId:7,organizationId:1,isAdminAkabiz:false,tiktokEnabled:true}});
useCampaignStore.setState({accounts:[{id:31,name:'TikTok 1',flatformType:'tiktok',isDelete:false}],loadAccounts:async()=>{}});
function App(){
  const [view,setView]=useState({kind:'closed',key:0});
  const reset=()=>Object.assign(state,{alerts:[],ingests:[],submitted:[],snapshots:[],groupQueries:[]});
  window.dgSmoke={state,
    enable:enabled=>useAuthStore.setState({user:{staffId:7,organizationId:1,isAdminAkabiz:false,tiktokEnabled:enabled}}),
    manager:groupId=>{reset();setView(v=>({kind:'manager',key:v.key+1,groupId}))},
    add:(source,mapped=true)=>{reset();setView(v=>({kind:'add',key:v.key+1,source,mapped}))}};
  if(view.kind==='closed')return <div id="closed">Đã đóng</div>;
  if(view.kind==='manager')return <Manager key={view.key} initialGroupId={view.groupId} onClose={()=>{}}/>;
  const campaign={id:42,name:'Seeding quán cà phê',actionId:'tiktok_comment_seeding',status:'tạm dừng',schedule:'2035-01-01T03:00:00.000Z',originalSchedule:'2035-01-01T03:00:00.000Z',
    dataTargetSourceMode:'direct',extraSettings:{tiktokSeeding:{source:view.source}},accountId:31};
  return <AddData key={view.key} campaign={campaign} campaignAction={{id:'tiktok_comment_seeding',name:'TikTok - Comment seeding',flatformType:'tiktok',dataTypes:view.mapped?MAPPED:[]}}
    account={{id:31,name:'TikTok 1',flatformType:'tiktok'}}
    onSubmit={async request=>{state.submitted.push(clone(request));return {insertedCount:request.rows.length,skippedBatchDuplicateCount:0,skippedExistingCount:0,skippedInvalidCount:0}}}
    onSnapshotDataGroup={async request=>{state.snapshots.push(clone(request));return {insertedCount:2,alreadySeenCount:1,incompatibleCount:0,conflictCount:0}}} onRefresh={async()=>{}}
    onClose={()=>setView(v=>({...v,kind:'closed'}))}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
`
const xlsxFile = (rows, name) => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Data')
  return { name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) }
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-tiktok-dg-ui-'))
  let app, page
  const errors = []
  try {
    await build({ stdin: { resolveDir: root, loader: 'tsx', contents: harness }, outfile: path.join(dir, 'app.js'), bundle: true, platform: 'browser',
      format: 'iife', jsx: 'automatic', target: 'chrome120', define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.png': 'dataurl', '.svg': 'dataurl' }, logLevel: 'warning' })
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="app.css"><body><div id="root"></div><script src="app.js"></script></body></html>')
    fs.writeFileSync(path.join(dir, 'main.cjs'), `const{app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(dir, 'profile'))});app.whenReady().then(()=>{const w=new BrowserWindow({show:false,width:1500,height:1150,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});w.webContents.session.webRequest.onBeforeRequest((d,cb)=>cb({cancel:/^https?:/.test(d.url)}));w.loadFile(${JSON.stringify(path.join(dir, 'index.html'))})})`)
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({ executablePath: require('electron'), args: [path.join(dir, 'main.cjs')], cwd: root, env })
    page = await app.firstWindow(); page.setDefaultTimeout(15000)
    page.on('pageerror', error => errors.push(error.message))
    await page.locator('#closed').waitFor()
    const shots = process.env.TIKTOK_DG_SHOTS
    if (shots) fs.mkdirSync(shots, { recursive: true })
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }) }
    let passed = 0
    const pass = name => { passed++; assert.deepEqual(errors, []); console.log('PASS', name) }
    const state = () => page.evaluate(() => JSON.parse(JSON.stringify(window.dgSmoke.state)))
    const upload = page.locator('.campaign-import-modal')
    const openUpload = async groupId => {
      await page.evaluate(id => window.dgSmoke.manager(id), groupId)
      await page.getByRole('dialog', { name: 'Quản lý nhóm data', exact: true }).waitFor()
      await page.locator('.data-group-manager-add-button').click()
      await page.getByRole('button', { name: /Thêm từ file data/ }).click()
      await upload.locator('textarea').waitFor()
    }
    const verify = () => upload.getByRole('button', { name: /^Kiểm tra/ }).first().click()
    const counts = async () => {
      await upload.locator('.campaign-import-results').waitFor()
      return (await upload.locator('.campaign-import-result-group strong').allTextContents()).map(text => Number(text.replace(/\D/g, '')))
    }
    const insert = async () => {
      await upload.locator('.modal-footer .btn-primary').click()
      await page.waitForFunction(() => window.dgSmoke.state.ingests.length === 1)
      return (await state()).ingests[0]
    }

    // 1. Nhóm tài khoản: dán danh sách.
    await openUpload(201)
    await upload.locator('textarea').fill('Tài khoản TikTok\n@Quan.A\nhttps://www.tiktok.com/@quan_b?lang=vi\nquan.a\nhttps://vm.tiktok.com/ZSabc/\nquán ăn')
    await verify()
    assert.deepEqual(await counts(), [2, 2, 1])
    await shot('import-person')
    let request = await insert()
    assert.equal(request.groupId, 201)
    assert.equal(request.dataTypeCategoryItemId, 101)
    assert.deepEqual(request.rows.map(r => [r.uid, r.url, r.contactType, r.flatformType]), [['@quan.a', undefined, 'person', 'tiktok'], ['@quan_b', undefined, 'person', 'tiktok']])
    pass('nhóm TikTok · Tài khoản: dán danh sách, chuẩn hoá @username, bỏ trùng, loại link rút gọn / chữ thường')

    // 2. Nhóm tài khoản: file Excel có cột tên + cột tài khoản.
    await openUpload(201)
    await upload.getByRole('tab', { name: 'File Excel/CSV của khách hàng', exact: true }).click()
    await upload.locator('input[type=file][accept=".xlsx,.xls,.csv"]').last().setInputFiles(xlsxFile([['Tên', 'Link TikTok', 'Info1'], ['Quán A', 'https://www.tiktok.com/@quan.a', 'Quận 7'], ['Quán B', '@quan_b', ''], ['Quán C', 'https://facebook.com/quanc', '']], 'quan.xlsx'))
    await upload.locator('.campaign-import-table-options').waitFor()
    await verify()
    assert.deepEqual(await counts(), [2, 1, 0])
    request = await insert()
    assert.equal(request.kind, 'upload')
    assert.deepEqual(request.rows.map(r => [r.name, r.uid, r.info1]), [['Quán A', '@quan.a', 'Quận 7'], ['Quán B', '@quan_b', null]])
    pass('nhóm TikTok · Tài khoản: file Excel nhận đúng cột, giữ tên và Info')

    // 3. Nhóm từ khoá.
    await openUpload(202)
    await upload.locator('textarea').fill('Từ khoá\nquán ăn quận 7\nQUÁN ĂN  quận 7\ntrà sữa')
    await verify()
    assert.deepEqual(await counts(), [2, 0, 1])
    request = await insert()
    assert.equal(request.dataTypeCategoryItemId, 103)
    assert.deepEqual(request.rows.map(r => [r.uid, r.contactType, r.flatformType]), [['quán ăn quận 7', 'campaign_input', 'tiktok'], ['trà sữa', 'campaign_input', 'tiktok']])
    pass('nhóm TikTok · Từ khoá: dán danh sách, bỏ trùng không phân biệt hoa thường')

    // 4. Nhóm mọi loại: loại TikTok chỉ có với tổ chức được bật và khi danh mục đã có loại đó.
    const targetOptions = async () => {
      await openUpload(203)
      return (await upload.locator('select').evaluateAll(list => list.flatMap(el => [...el.options].map(o => o.textContent)))).filter(text => /TikTok/.test(text))
    }
    assert.deepEqual(await targetOptions(), ['TikTok · Tài khoản', 'TikTok · Từ khoá'])
    await page.evaluate(() => { window.dgSmoke.state.catalogReady = false })
    assert.deepEqual(await targetOptions(), ['TikTok · Tài khoản'])
    await page.evaluate(() => { window.dgSmoke.state.catalogReady = true; window.dgSmoke.enable(false) })
    assert.deepEqual(await targetOptions(), [])
    await page.evaluate(() => window.dgSmoke.enable(true))
    pass('nhóm mọi loại: lựa chọn TikTok theo tổ chức được bật và danh mục')

    // 5. Form "Thêm data" của chiến dịch tài khoản: "Thêm bằng nhóm" chỉ hiện nhóm đúng nguồn, chọn nhóm thì ô nhập nhường chỗ.
    const picker = page.locator('[role="dialog"]').filter({ has: page.getByRole('button', { name: 'Chọn nhóm data', exact: true }) }).last()
    const pick = async (names, name) => {
      await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).click()
      await picker.getByText(name).first().waitFor()
      const text = await picker.innerText()
      assert.deepEqual(['Khách TikTok', 'Từ khoá quán ăn', 'Gom chung', 'SĐT khách'].filter(item => text.includes(item)), names)
      await picker.getByText(name, { exact: true }).first().click()
      await picker.getByRole('button', { name: 'Chọn nhóm data', exact: true }).click()
      await picker.waitFor({ state: 'detached' })
    }
    const targets = page.locator('textarea[data-tiktok-targets]')
    await page.evaluate(() => window.dgSmoke.add('accounts'))
    await targets.fill('@quan_x')
    await pick(['Khách TikTok', 'Gom chung'], 'Khách TikTok')
    assert.equal(await targets.count(), 0)
    await shot('add-data-group')
    await page.getByRole('button', { name: /^Thêm(?! bằng)/ }).last().click()
    await page.waitForFunction(() => window.dgSmoke.state.snapshots.length === 1)
    let now = await state()
    assert.deepEqual([now.snapshots[0].campaignId, now.snapshots[0].groupId, now.submitted.length], [42, 201, 0])
    pass('thêm data bằng nhóm: chiến dịch tài khoản')

    // 6. Chiến dịch từ khoá: nhóm từ khoá; không chọn nhóm thì gõ tay như trước.
    await page.evaluate(() => window.dgSmoke.add('keyword_videos'))
    await targets.waitFor()
    await pick(['Từ khoá quán ăn', 'Gom chung'], 'Từ khoá quán ăn')
    await page.evaluate(() => window.dgSmoke.add('keyword_videos'))
    await targets.fill('trà sữa\nTrà sữa')
    await page.getByRole('button', { name: /^Thêm(?! bằng)/ }).last().click()
    await page.waitForFunction(() => window.dgSmoke.state.submitted.length === 1)
    now = await state()
    assert.deepEqual(now.submitted[0].rows.map(r => r.uid), ['trà sữa'])
    assert.equal(now.snapshots.length, 0)
    pass('thêm data: chiến dịch từ khoá lọc nhóm từ khoá, gõ tay vẫn như trước')

    // 7. DB chưa có V768: không có "Thêm bằng nhóm".
    await page.evaluate(() => window.dgSmoke.add('accounts', false))
    await targets.waitFor()
    assert.equal(await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).count(), 0)
    pass('thêm data: DB chưa có V768 thì chỉ gõ tay')
    console.log(`\n${passed} ca đạt`)
  } catch (error) {
    try {
      console.error('errors:', errors.slice(0, 3))
      console.error('state:', JSON.stringify(await page.evaluate(() => window.dgSmoke?.state)).slice(0, 1500))
      console.error('body:', (await page.evaluate(() => document.body.innerText)).slice(-1800))
      console.error('buttons:', JSON.stringify(await page.getByRole('button').allInnerTexts()).slice(0, 1200))
    } catch {}
    throw error
  } finally { await app?.close(); fs.rmSync(dir, { recursive: true, force: true }) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
