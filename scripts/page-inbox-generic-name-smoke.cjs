// Bộ lọc khách inbox Page không có tên ("Người dùng Facebook" / dãy số) lúc chọn khách vào chiến dịch.
// Phần 1: hàm dùng chung src/shared/pageInboxCustomerName.ts.
// Phần 2: form "Thêm data" thật + cửa sổ Quét data thật trên Chromium, IPC giả lập (không mạng, không ghi DB).
// Chạy: node scripts/page-inbox-generic-name-smoke.cjs   (CHROMIUM_PATH=<Chrome> nếu Chromium của Playwright chưa cài)
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http')
const assert = require('node:assert/strict')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
let checks = 0

// ---------- Phần 1 ----------
{
  const src = fs.readFileSync(path.join(root, 'src/shared/pageInboxCustomerName.ts'), 'utf8')
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  new Function('module', 'exports', js)(mod, mod.exports)
  const { isUnreachablePageInboxCustomerName: bad, splitReachablePageInboxCustomers: split, pageInboxUnreachableSkippedNote: note } = mod.exports
  const unreachable = [
    'Người dùng Facebook', 'người dùng facebook', '  Người   dùng Facebook ', 'NGƯỜI DÙNG FACEBOOK',
    'Người dùng Facebook'.normalize('NFD'), 'Người dùng​ Facebook'.replace('​', '') + '​', 'Facebook User', 'facebook user',
    '1234567890123456', ' 26845213 ', '0'
  ]
  const reachable = [
    'Khách 1', 'Lan 1990', 'Facebook Shop Mỹ', 'Người dùng', 'Người dùng Facebook Lan', 'Facebook', 'User', '0901 234 567',
    '123abc', 'Nguyễn Văn A', '', null, undefined, '   '
  ]
  for (const n of unreachable) assert.equal(bad(n), true, JSON.stringify(n))
  for (const n of reachable) assert.equal(bad(n), false, JSON.stringify(n))
  const { kept, skipped } = split([{ name: 'A' }, { name: 'Người dùng Facebook' }, { name: '999' }, { name: 'B' }])
  assert.deepEqual(kept.map(x => x.name), ['A', 'B'])
  assert.deepEqual(skipped.map(x => x.name), ['Người dùng Facebook', '999'])
  assert.equal(note(0), '')
  assert.match(note(1234), /^ Bỏ 1\.234 khách /)
  checks += 4
}

// ---------- Phần 2 ----------
const esbuild = require('esbuild'), { chromium } = require('playwright')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'page-inbox-generic-'))
const code = `
import React from 'react'; import {createRoot} from 'react-dom/client';
import AddData from './src/renderer/src/components/CampaignPanels/AddDataToCurrentCampaignModal';
import CampaignForm from './src/renderer/src/components/CampaignPanels/CampaignFormModal';
import CampaignAgentForm from './src/renderer/src/components/CampaignPanels/CampaignAgentFormModal';
import {useCampaignStore} from './src/renderer/src/stores/campaignStore';
import {useAuthStore} from './src/renderer/src/stores/authStore';
import {useUiStore} from './src/renderer/src/stores/uiStore';
import {normalizeEntitlements} from './src/renderer/src/utils/entitlements';
import './src/renderer/src/styles/global.css';
const accounts=[{id:13,name:'Facebook fixture',flatformType:'facebook',isActive:true,isDelete:false,status:'chờ xử lý',loginStatus:'đã đăng nhập',staffId:1,organizationId:1}];
const mk=(i,name)=>({id:i,accountId:13,contactType:'page_inbox_customer',name,uid:String(9000000000000000+i),extraData:{pageUid:'999',pageName:'Page fixture',phone:'',lastMessageAt:'2026-12-01T01:00:00Z',lastMessageText:'Tin'}});
const sets={
 mixed:[mk(1,'Khách Một'),mk(2,'Người dùng Facebook'),mk(3,'Lan 1990'),mk(4,'Facebook User'),mk(5,'24680135792468013'),mk(6,'Facebook Shop Mỹ'),mk(7,'Người dùng Facebook'.normalize('NFD')),mk(8,'Khách Tám')],
 allBad:[mk(21,'Người dùng Facebook'),mk(22,'1357913579135791')],
 clean:[mk(31,'Khách Ba Mốt'),mk(32,'Khách Ba Hai')]
};
window.set='mixed';window.calls=[];window.sequence=0;
const current=()=>sets[window.set];
const select=q=>{let rows=current();if(q.ids?.length)rows=rows.filter(c=>q.ids.includes(c.id));if(q.excludeIds?.length)rows=rows.filter(c=>!q.excludeIds.includes(c.id));return rows.slice(q.offset||0,q.limit?(q.offset||0)+q.limit:undefined)};
const handlers={
 platform:'darwin',fileExists:()=>true,getCampaignInputDataLimit:()=>10000,
 listAccounts:()=>accounts,listDataGroups:()=>({groups:[],total:0}),listDataTypeCategoryItems:()=>[],
 listContactDatasets:()=>[],getAkaBizContactTags:()=>[],listAkaBizContactTags:()=>[],getZaloServerOperationStates:()=>[],
 listContacts:()=>[{id:999,accountId:13,contactType:'page',uid:'999',name:'Page fixture'}],
 getPageInboxScanInfo:()=>({latestMessageAt:'2026-12-01T01:00:00Z',estimatedSecondsPer20000:2400}),
 cancelDataColumnFilters:()=>true,
 readDataColumnFilters:r=>({available:true,total:current().length,contacts:select(r.query),members:[],ids:[]}),
 exportDataColumnFilters:r=>({available:true,total:current().length,contacts:select(r.query),members:[],ids:[]}),
 exportPageInboxContacts:(id,q)=>select(q),
 campaignInputDuplicates:()=>({ok:false,code:'not_available',message:'off'}),
 campaignAddDataPreview:()=>({ok:true,data:{existingIndexes:[]}}),
 listSendExclusionGroups:()=>({groups:[],blocklists:[],revision:1}),
 listCampaignInputData:()=>[],
 getAkaBizIntegrations:()=>({}),getStaffIntegrations:()=>({}),
 getEmailNotificationSettings:()=>({recipientEmails:[],dailyReportTime:'18:00'}),
 getSystemSetting:()=>null,getSystemSettingValue:()=>null
};
window.electronAPI=new Proxy(handlers,{get(target,key){
 if(key in target&&typeof target[key]!=='function')return target[key];
 if(typeof key==='string'&&key.startsWith('on'))return ()=>()=>{};
 if(key==='fileExists')return target[key];
 return async(...args)=>key in target?target[key](...args):(String(key).startsWith('get')?null:[]);
}});
useAuthStore.setState({user:{staffId:1,organizationId:1,entitlements:normalizeEntitlements({facebookCore:true,facebookFanpage:true})}});
const campaignActions=[{id:'facebook_page_to_message',name:'Nhắn tin khách inbox page',flatformType:'facebook',isActive:true,isDelete:false}];
useCampaignStore.setState({accounts,campaignActions,campaigns:[],loadAccounts:async()=>{},loadCampaigns:async()=>{},loadAccountGroups:async()=>{},loadCampaignActions:async()=>{}});
useUiStore.setState({showAlert:(message,type)=>window.calls.push(['alert',message,type]),showConfirm:(_m,confirm)=>{void confirm()}});
const campaign={id:77,name:'Inbox fixture',actionId:'facebook_page_to_message',accountId:13,accountName:'Facebook fixture',status:'tạm dừng',content:'Chào bạn',images:[],
 schedule:'2035-01-01T02:00:00.000Z',originalSchedule:'2035-01-01T02:00:00.000Z',scheduleType:'daily',continueNextDay:true,dataTargetSourceMode:'direct',
 extraSettings:{pageInboxPageUid:'999',pageInboxPageName:'Page fixture'}};
const action=campaignActions[0];
const screen=new URLSearchParams(location.search).get('screen')||'add';
const view=createRoot(document.getElementById('root'));
const closed=()=>view.render(<p>Đã đóng</p>);
if(screen==='add') view.render(<AddData campaign={campaign} campaignAction={action} account={accounts[0]}
 onSubmit={async()=>({insertedCount:0})} onSnapshotDataGroup={async()=>({})} onRefresh={async()=>{}} onClose={closed}/>);
else if(screen==='form') view.render(<CampaignForm campaign={null} onClose={closed} lockedActionId="facebook_page_to_message" initialAccountIds={[13]}/>);
else view.render(<CampaignAgentForm campaign={null} onClose={closed} lockedActionId="facebook_page_to_message" initialAccountIds={[13]}/>);
`
;(async () => {
  await esbuild.build({ stdin: { contents: code, resolveDir: root, loader: 'tsx' }, bundle: true, format: 'iife', outfile: dir + '/app.js', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"', 'import.meta.url': '"http://127.0.0.1/app.js"' },
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' }, logLevel: 'error' })
  fs.writeFileSync(dir + '/index.html', '<html><head><meta charset="utf-8"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const name = pathname === '/' ? 'index.html' : pathname.slice(1)
    if (name.includes('..') || !fs.existsSync(path.join(dir, name)) || fs.statSync(path.join(dir, name)).isDirectory()) { res.writeHead(404); res.end(); return }
    res.setHeader('content-type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(fs.readFileSync(path.join(dir, name)))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const launch = process.env.CHROMIUM_PATH ? { headless: true, executablePath: process.env.CHROMIUM_PATH } : { headless: true }
  let browser
  try { browser = await chromium.launch(launch) } catch { browser = await chromium.launch({ headless: true, channel: 'chrome' }) }
  const page = await browser.newPage({ viewport: { width: 1500, height: 960 } }), errors = []
  page.on('pageerror', e => errors.push(e.message))
  const lastAlert = () => page.evaluate(() => window.calls.filter(c => c[0] === 'alert').at(-1) || null)
  async function pickAll(setName, firstName) {
    await page.evaluate(n => { window.set = n }, setName)
    await page.getByRole('button', { name: 'Chọn khách inbox Page' }).first().click()
    await page.locator('td.data-scan-name-cell', { hasText: firstName }).first().waitFor()
    await page.getByRole('checkbox', { name: 'Chọn hoặc bỏ chọn tất cả data phù hợp bộ lọc', exact: true }).check()
    const before = await page.evaluate(() => window.calls.length)
    await page.getByRole('button', { name: 'Chọn', exact: true }).click()
    await page.waitForFunction(n => window.calls.length > n, before)
  }
  const pendingNames = () => page.evaluate(() => Array.from(document.querySelectorAll('.campaign-add-data-modal table tbody tr, table tbody tr'))
    .map(tr => tr.textContent || ''))
  try {
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.getByRole('button', { name: 'Chọn khách inbox Page' }).first().waitFor()

    // Danh sách lẫn: 8 khách, 4 khách không có tên bị bỏ, 4 khách còn lại vào danh sách chờ thêm.
    await pickAll('mixed', 'Khách Một')
    let alert = await lastAlert()
    assert.equal(alert[2], 'success', alert[1])
    assert.match(alert[1], /^Đã thêm 4 data vào danh sách chờ thêm\. Bỏ 4 khách không có tên \("Người dùng Facebook" hoặc dãy số\) vì app không tìm được họ trong hộp thư Page\.$/)
    let text = (await pendingNames()).join('\n')
    for (const n of ['Khách Một', 'Lan 1990', 'Facebook Shop Mỹ', 'Khách Tám']) assert.ok(text.includes(n), n)
    for (const n of ['Người dùng Facebook', 'Facebook User', '24680135792468013']) assert.ok(!text.includes(n), n)
    checks += 3

    // Cả danh sách đều không có tên: báo lỗi, không thêm dòng nào.
    const rowsBefore = (await pendingNames()).length
    await pickAll('allBad', 'Người dùng Facebook')
    alert = await lastAlert()
    assert.deepEqual(alert.slice(1), ['Các khách đã chọn không có tên ("Người dùng Facebook" hoặc dãy số) nên app không tìm được họ trong hộp thư Page.', 'error'])
    assert.equal((await pendingNames()).length, rowsBefore)
    checks += 2

    // Danh sách sạch: câu như cũ, không có đuôi "Bỏ ... khách".
    await pickAll('clean', 'Khách Ba Mốt')
    alert = await lastAlert()
    assert.deepEqual(alert.slice(1), ['Đã thêm 2 data vào danh sách chờ thêm.', 'success'])
    checks++

    // Chọn lại đúng khách đã có + khách không tên: câu trùng vẫn kèm số bị bỏ.
    await pickAll('mixed', 'Khách Một')
    alert = await lastAlert()
    assert.equal(alert[2], 'error')
    assert.match(alert[1], /^Các data này đã có trong danh sách chờ thêm\. Bỏ 4 khách không có tên/)
    checks++

    // Form tạo / sửa chiến dịch và form Agent: cùng luồng "Chọn khách inbox Page".
    for (const screen of ['form', 'agent']) {
      await page.goto('http://127.0.0.1:' + server.address().port + '/?screen=' + screen)
      await page.getByRole('button', { name: 'Chọn khách inbox Page' }).first().waitFor({ timeout: 60000 })
      await pickAll('mixed', 'Khách Một')
      alert = await lastAlert()
      assert.deepEqual(alert.slice(1), ['Đã thêm 4 khách inbox Page. Bỏ 4 khách không có tên ("Người dùng Facebook" hoặc dãy số) vì app không tìm được họ trong hộp thư Page.', 'success'], screen)
      await pickAll('allBad', 'Người dùng Facebook')
      alert = await lastAlert()
      assert.deepEqual(alert.slice(1), ['Các khách đã chọn không có tên ("Người dùng Facebook" hoặc dãy số) nên app không tìm được họ trong hộp thư Page.', 'error'], screen)
      await pickAll('clean', 'Khách Ba Mốt')
      alert = await lastAlert()
      assert.deepEqual(alert.slice(1), ['Đã thêm 2 khách inbox Page.', 'success'], screen)
      await pickAll('mixed', 'Khách Một')
      alert = await lastAlert()
      assert.equal(alert[2], 'error', screen)
      assert.match(alert[1], /^Các khách inbox Page đã chọn đã có trong danh sách\. Bỏ 4 khách không có tên/, screen)
      checks += 4
    }

    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ ok: true, checks }))
  } finally { await browser.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }) }
})().catch(error => { console.error(error); process.exitCode = 1 })
