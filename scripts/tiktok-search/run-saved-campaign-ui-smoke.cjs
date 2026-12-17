#!/usr/bin/env node
// "TikTok - Tìm kiếm & tương tác" đã lưu, trên Electron ẩn với IPC giả lập: cửa sổ "Thêm data" (nguồn link / từ khoá, thêm bằng nhóm)
// và "Sửa nội dung và ảnh" (comment / nhắn tin bật tắt theo cài đặt của chiến dịch).
//   node scripts/tiktok-search/run-saved-campaign-ui-smoke.cjs     (TIKTOK_SAVED_SHOTS=<thư mục> để chụp màn hình)
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { build } = require('esbuild')
const { _electron } = require('playwright')
const root = path.resolve(__dirname, '../..')

const harness = `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import AddData from './src/renderer/src/components/CampaignPanels/AddDataToCurrentCampaignModal';
import {CampaignContentMediaUpdateModal} from './src/renderer/src/components/CampaignPanels/CampaignQuickEditModals';
import CampaignEditDialogs from './src/renderer/src/components/CampaignPanels/CampaignEditDialogs';
import {campaignEdit} from './src/renderer/src/components/CampaignPanels/campaignEdit';
import {parseTiktokSearchRows} from './src/shared/tiktokSearch';
import {useUiStore} from './src/renderer/src/stores/uiStore';
import {useAuthStore} from './src/renderer/src/stores/authStore';
import {useCampaignStore} from './src/renderer/src/stores/campaignStore';
import './src/renderer/src/styles/global.css';
const clone=v=>JSON.parse(JSON.stringify(v));
const state={alerts:[],submitted:[],snapshots:[],groupQueries:[],writes:[],config:null};
const TYPES=[{id:101,code:'tiktok_person',name:'TikTok · Tài khoản'},{id:102,code:'tiktok_video_url',name:'TikTok · Link video'},{id:103,code:'tiktok_search_keyword',name:'TikTok · Từ khoá'}];
const MAPPED=TYPES.map(type=>({dataTypeCategoryItemId:type.id,dataTypeCode:type.code,dataTypeName:type.name,automationDataType:'facebook_uid',
  targetContactType:type.id===103?'campaign_input':'person',canSource:false,canTarget:true}));
const group=(id,name,typeId)=>{const type=TYPES.find(t=>t.id===typeId);return {id,name,color:'#10b981',revision:1,dataTypeCode:type?.code||null,dataTypeName:type?.name||null,
  dataTypeCategoryItemId:typeId,boundZaloAccountId:null,boundZaloAccountName:null,activeMembershipCount:2,isDelete:false,datasetSyncMode:'manual',access:{role:'owner'}}};
const groups=[group(201,'Khách TikTok',101),group(202,'Video TikTok',102),group(203,'Từ khoá quán ăn',103)];
const known={
  listAccounts:async()=>[],listDataTypeCategoryItems:async()=>TYPES,
  listDataGroups:async(query={})=>{state.groupQueries.push(clone(query));
    const list=groups.filter(g=>query.compatibleDataTypeCategoryItemId==null||g.dataTypeCategoryItemId===query.compatibleDataTypeCategoryItemId);
    return {groups:clone(list),total:list.length}},
  listDataGroupMembers:async()=>({members:[],total:0}),listDataGroupDatasets:async()=>[],getDataGroupLatestIngestStats:async()=>({}),
  dataGroupMemberMatches:async()=>({ok:true,data:{enabled:true}}),campaignInputDuplicates:async()=>({ok:true,data:{audience:'off',defaultDays:30,maxDays:365}}),
  campaignAddDataPreview:async()=>({ok:false,code:'append_preview_disabled',message:'Tắt.'}),
  getCampaignConfig:async()=>clone(state.config),getDesktopCampaignConfig:async()=>clone(state.config),
  updateCampaign:async(id,patch)=>{state.writes.push(clone(patch));state.config={...state.config,...patch};return clone(state.config)},
  listContentTemplates:async()=>[],listMediaLibrary:async()=>({items:[],total:0})
};
window.electronAPI=new Proxy(known,{get:(t,k)=>k in t?t[k]:/^on[A-Z]/.test(String(k))?()=>()=>{}:async()=>null});
useUiStore.setState({showAlert:(message,type)=>state.alerts.push({message,type})});
useAuthStore.setState({user:{staffId:7,organizationId:1,isAdminAkabiz:false,tiktokEnabled:true,tiktokLimits:{commentMaxChars:150,messageMaxChars:1000}}});
useCampaignStore.setState({accounts:[{id:31,name:'TikTok 1',flatformType:'tiktok',isDelete:false}],loadAccounts:async()=>{},loadCampaigns:async()=>{}});
campaignEdit.subscribe(()=>{if(campaignEdit.state?.kind==='save-status')campaignEdit.selectSaveStatus('tạm dừng')});
const ACTION={id:'tiktok_search',name:'TikTok - Tìm kiếm & tương tác',flatformType:'tiktok',dataTypes:MAPPED};
const makeCampaign=(search,extra={})=>({id:42,name:'Tìm quán trà sữa',actionId:'tiktok_search',status:'tạm dừng',schedule:'2035-01-01T03:00:00.000Z',
  originalSchedule:'2035-01-01T03:00:00.000Z',updatedAt:'v1',editVersion:'cfg-1',dataTargetSourceMode:'direct',accountId:31,content:'Chào #{FULL_NAME}',images:[],
  extraSettings:{tiktokSearch:{source:'links',findAccounts:true,findVideos:true,...search},commentContent:'Quán đẹp quá',...extra}});
function App(){
  const [view,setView]=useState({kind:'closed',key:0});
  const reset=()=>Object.assign(state,{alerts:[],submitted:[],snapshots:[],groupQueries:[],writes:[]});
  window.savedSmoke={state,parse:(source,text)=>parseTiktokSearchRows(source,text).rows.map(r=>r.uid),
    add:search=>{reset();setView(v=>({kind:'add',key:v.key+1,campaign:makeCampaign(search)}))},
    edit:(search,extra)=>{reset();const campaign=makeCampaign(search,extra);state.config=clone(campaign);setView(v=>({kind:'edit',key:v.key+1,campaign}))}};
  if(view.kind==='closed')return <div id="closed">Đã đóng</div>;
  const close=()=>setView(v=>({...v,kind:'closed'}));
  if(view.kind==='edit')return <><CampaignContentMediaUpdateModal key={view.key} campaign={view.campaign} action={ACTION} onClose={close}/><CampaignEditDialogs/></>;
  return <AddData key={view.key} campaign={view.campaign} campaignAction={ACTION} account={{id:31,name:'TikTok 1',flatformType:'tiktok'}}
    onSubmit={async request=>{state.submitted.push(clone(request));return {insertedCount:request.rows.length,skippedBatchDuplicateCount:0,skippedExistingCount:0,skippedInvalidCount:0}}}
    onSnapshotDataGroup={async request=>{state.snapshots.push(clone(request));return {insertedCount:2,alreadySeenCount:0,incompatibleCount:0,conflictCount:0}}}
    onRefresh={async()=>{}} onClose={close}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
`

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-tiktok-saved-ui-'))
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
    const shots = process.env.TIKTOK_SAVED_SHOTS
    if (shots) fs.mkdirSync(shots, { recursive: true })
    const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }) }
    let passed = 0
    const pass = name => { passed++; assert.deepEqual(errors, []); console.log('PASS', name) }
    const state = () => page.evaluate(() => JSON.parse(JSON.stringify(window.savedSmoke.state)))
    const linkInput = page.locator('textarea[data-tiktok-message-targets]')
    const keywordInput = page.locator('textarea[data-tiktok-targets]')
    const submit = () => page.getByRole('button', { name: /^Thêm(?! bằng)/ }).last().click()
    const picker = page.locator('[role="dialog"]').filter({ has: page.getByRole('button', { name: 'Chọn nhóm data', exact: true }) }).last()

    // 1. Nguồn "Link có sẵn": ô nhập tài khoản / link video như form tạo, không có nút nhập file.
    await page.evaluate(() => window.savedSmoke.add({ source: 'links' }))
    await linkInput.waitFor()
    assert.equal(await keywordInput.count(), 0)
    assert.equal(await page.getByRole('button', { name: /Upload|Nhập file|Import/i }).count(), 0)
    const links = '@Quan.A\nhttps://www.tiktok.com/@quan_b/video/7301234567890123456?lang=vi\nquan.a\nquán ăn ngon'
    await linkInput.fill(links)
    await page.locator('[data-tiktok-message-rejected]').waitFor()
    await shot('add-links')
    await submit()
    await page.waitForFunction(() => window.savedSmoke.state.submitted.length === 1)
    let now = await state()
    const expectedLinks = await page.evaluate(text => window.savedSmoke.parse('links', text), links)
    assert.deepEqual(now.submitted[0].rows.map(r => r.uid), expectedLinks)
    assert.equal(expectedLinks.length, 2)
    pass('Thêm data, nguồn link: ô nhập link tài khoản / video, bỏ trùng, báo dòng không hợp lệ, không có nhập file')

    // 2. Nguồn "Tìm theo từ khoá": ô nhập từ khoá, bỏ trùng không phân biệt hoa thường.
    await page.evaluate(() => window.savedSmoke.add({ source: 'keywords' }))
    await keywordInput.waitFor()
    assert.equal(await linkInput.count(), 0)
    await keywordInput.fill('trà sữa\nTRÀ SỮA\nquán ăn quận 7')
    await shot('add-keywords')
    await submit()
    await page.waitForFunction(() => window.savedSmoke.state.submitted.length === 1)
    now = await state()
    assert.deepEqual(now.submitted[0].rows.map(r => r.uid), ['trà sữa', 'quán ăn quận 7'])
    pass('Thêm data, nguồn từ khoá: một dòng một từ khoá, bỏ trùng không phân biệt hoa thường')

    // 3. "Thêm bằng nhóm": nguồn từ khoá chỉ hiện nhóm từ khoá; chọn nhóm thì ô nhập nhường chỗ.
    const pick = async (expected, name) => {
      await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).click()
      await picker.getByText(name).first().waitFor()
      const text = await picker.innerText()
      assert.deepEqual(groupNames.filter(item => text.includes(item)), expected)
      await picker.getByText(name, { exact: true }).first().click()
      await picker.getByRole('button', { name: 'Chọn nhóm data', exact: true }).click()
      await picker.waitFor({ state: 'detached' })
    }
    const groupNames = ['Khách TikTok', 'Video TikTok', 'Từ khoá quán ăn']
    await page.evaluate(() => window.savedSmoke.add({ source: 'keywords' }))
    await keywordInput.waitFor()
    await pick(['Từ khoá quán ăn'], 'Từ khoá quán ăn')
    assert.equal(await keywordInput.count(), 0)
    await submit()
    await page.waitForFunction(() => window.savedSmoke.state.snapshots.length === 1)
    now = await state()
    assert.deepEqual([now.snapshots[0].campaignId, now.snapshots[0].groupId, now.submitted.length], [42, 203, 0])
    assert.ok(now.groupQueries.every(q => q.compatibleDataTypeCategoryItemId === 103), JSON.stringify(now.groupQueries))
    // Nguồn link: nhóm tài khoản và nhóm link video, không có nhóm từ khoá.
    await page.evaluate(() => window.savedSmoke.add({ source: 'links' }))
    await linkInput.waitFor()
    await page.getByRole('button', { name: 'Thêm bằng nhóm', exact: true }).click()
    await picker.getByText('Khách TikTok').first().waitFor()
    now = await state()
    const linkQuery = now.groupQueries.at(-1)
    assert.notEqual(linkQuery.compatibleDataTypeCategoryItemId, 103)
    await picker.getByRole('button', { name: /Huỷ|Hủy|Đóng/ }).first().click()
    pass('Thêm bằng nhóm: nguồn từ khoá chỉ nhận nhóm từ khoá, chọn nhóm thì thêm theo nhóm')

    // 4. Sửa nhanh: chỉ comment (nhắn tin tắt) thì có ô comment, không có ô tin nhắn và không có chọn ảnh comment.
    const dialog = page.locator('.campaign-quick-edit-summary').locator('xpath=ancestor::*[contains(@class,"modal")][1]')
    const saveButton = () => page.getByRole('button', { name: /^Lưu/ }).last()
    await page.evaluate(() => window.savedSmoke.edit({ comment: true, commentLimit: 5, message: false }))
    await page.getByText('Sửa nội dung và ảnh').first().waitFor()
    let text = await page.locator('body').innerText()
    assert.ok(/Nội dung comment/.test(text), text.slice(0, 600))
    assert.ok(!/Nội dung tin nhắn/.test(text), 'không có ô tin nhắn khi tắt nhắn tin')
    await shot('quick-comment')
    const byValue = async value => {
      const index = (await page.locator('textarea').evaluateAll(list => list.map(el => el.value))).indexOf(value)
      assert.ok(index >= 0, 'không thấy ô có nội dung ' + value)
      return page.locator('textarea').nth(index)
    }
    const commentBox = page.locator('.stepper-form-group').filter({ has: page.locator('label', { hasText: /^Nội dung comment$/ }) }).locator('textarea')
    assert.equal(await commentBox.inputValue(), 'Quán đẹp quá')
    await commentBox.fill('')
    await saveButton().click()
    await page.waitForFunction(() => window.savedSmoke.state.alerts.length > 0)
    now = await state()
    assert.deepEqual(now.alerts.map(a => a.message), ['Vui lòng nhập nội dung comment.'])
    assert.equal(now.writes.length, 0)
    await commentBox.fill('Quán xinh quá|Đồ uống ngon')
    await saveButton().click()
    await page.waitForFunction(() => window.savedSmoke.state.writes.some(w => w.extraSettings))
    now = await state()
    const write = now.writes.find(w => w.extraSettings)
    assert.equal(write.extraSettings.commentContent, 'Quán xinh quá|Đồ uống ngon')
    assert.equal(write.extraSettings.commentImageOption, 'none')
    assert.equal('content' in write, false, 'không ghi nội dung tin nhắn khi tắt nhắn tin')
    assert.deepEqual(write.extraSettings.tiktokSearch, { source: 'links', findAccounts: true, findVideos: true, comment: true, commentLimit: 5, message: false })
    pass('Sửa nhanh, chỉ comment: ô comment (không ảnh), báo khi trống, lưu đúng comment và giữ nguyên cài đặt tìm kiếm')

    // 5. Sửa nhanh: chỉ nhắn tin thì có ô tin nhắn, không có ô comment.
    await page.evaluate(() => window.savedSmoke.edit({ comment: false, message: true }))
    await page.getByText('Sửa nội dung và ảnh').first().waitFor()
    text = await page.locator('body').innerText()
    assert.ok(/Nội dung tin nhắn/.test(text), text.slice(0, 600))
    assert.ok(!/Nội dung comment/.test(text), 'không có ô comment khi tắt comment')
    await shot('quick-message')
    const messageBox = await byValue('Chào #{FULL_NAME}')
    await messageBox.fill('Chào #{FULL_NAME}, ghé quán nhé')
    await saveButton().click()
    await page.waitForFunction(() => window.savedSmoke.state.writes.some(w => w.extraSettings))
    now = await state()
    const messageWrite = now.writes.find(w => w.extraSettings)
    assert.equal(messageWrite.content, 'Chào #{FULL_NAME}, ghé quán nhé')
    assert.equal(messageWrite.extraSettings.rewriteContentEachRun, false)
    pass('Sửa nhanh, chỉ nhắn tin: ô tin nhắn, lưu nội dung, không AI viết lại')

    // 6. Chỉ tìm (không comment, không nhắn tin): không có nội dung để sửa.
    await page.evaluate(() => window.savedSmoke.edit({ comment: false, message: false }))
    await page.getByText('Sửa nội dung và ảnh').first().waitFor()
    text = await page.locator('body').innerText()
    assert.ok(!/Nội dung comment|Nội dung tin nhắn/.test(text), text.slice(0, 600))
    pass('Sửa nhanh, chỉ tìm: không có ô comment / tin nhắn')
    void dialog
    console.log(`\n${passed} ca đạt`)
  } finally {
    try { await app?.close() } catch { /* đã đóng */ }
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
