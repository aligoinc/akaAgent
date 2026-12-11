// Cửa sổ "Quản lý nhóm data" thật (Electron, IPC giả, không gọi mạng): cột "Nguồn bài", bảng "Nguồn data", cột Excel nguồn (V755).
// Chạy: node scripts/find-data-sources/data-group-sources-ui-smoke.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const XLSX = require('xlsx')
const { build } = require('esbuild')
const { _electron } = require('playwright')

const root = path.resolve(__dirname, '..', '..')
const harness = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import Manager from './src/renderer/src/components/DataScan/DataGroupManagerModal';
import {useUiStore} from './src/renderer/src/stores/uiStore';
import {useAuthStore} from './src/renderer/src/stores/authStore';
import {useCampaignStore} from './src/renderer/src/stores/campaignStore';
import './src/renderer/src/styles/global.css';
const clone=v=>JSON.parse(JSON.stringify(v));
const state={alerts:[],exports:[],sourceCalls:[],mode:'sources'};
const types=[{id:103,code:'phone',name:'Số điện thoại'}];
const group=(id,name,extra={})=>({id,name,color:'#10b981',revision:1,dataTypeCode:'phone',dataTypeName:'Số điện thoại',dataTypeCategoryItemId:103,boundZaloAccountId:null,boundZaloAccountName:null,activeMembershipCount:2,isDelete:false,datasetSyncMode:'manual',...extra});
const groups=[group(31,'Khách tìm được'),group(32,'Khách nhập tay')];
const member=(id,name,phone)=>({id,groupId:31,contactId:id+1000,name,phone,uid:null,email:null,url:null,contactType:'phone',status:'active',provenance:[],createdAt:'2026-12-10T01:00:00Z',updatedAt:'2026-12-10T01:00:00Z'});
const members=[member(501,'An','0901234567'),member(502,'Bình','0912000111')];
const source={id:71,campaignId:9,campaignName:'Tìm data nhóm BĐS',kind:'comment',containerKind:'group',containerName:'Nhóm BĐS Quận 7',
  containerUrl:'https://www.facebook.com/groups/q7',postUrl:'https://www.facebook.com/groups/q7/posts/5',commentUrl:'',authorName:'An',authorUrl:'',
  postContent:'Ai cần bán căn hộ Quận 7 liên hệ mình',commentContent:'Mình cần mua, gọi 0901234567',contentTruncated:false,searchKeyword:'căn hộ',
  keywordFilter:'mua',aiPrompt:'người cần mua nhà',aiMatched:false,aiReason:'Người viết đang bán',firstFoundAt:'2026-12-10T01:00:00Z',foundAt:'2026-12-10T02:00:00Z'};
window.electronAPI={
  listAccounts:async()=>[],listDataTypeCategoryItems:async()=>types,
  getDataGroupAccountOptions:async()=>[{accountId:null,accountName:'Không gắn tài khoản',disabledReason:null}],
  listDataGroups:async(query={})=>({groups:clone(groups),total:groups.length}),
  listDataGroupMembers:async(query)=>({members:query.groupId===31?clone(members):[clone({...members[1],id:601,groupId:32})],total:query.groupId===31?2:1}),
  exportDataGroupMembers:async(query)=>query.groupId===31?clone(members):[],
  listDataGroupDatasets:async()=>[],getDataGroupLatestIngestStats:async()=>({}),
  getDataGroupPanel:async id=>({group:{...groups.find(g=>g.id===id),creatorName:'Người kiểm thử'},summary:{activeMembershipCount:2,runCount:0,campaignCount:0},quality:{withLinkCount:0,withPhoneCount:2,withUidCount:0,duplicateCount:0},sourceBreakdown:[],dataTypeBreakdown:[],accountBreakdown:[],tags:[],history:[],campaigns:[]}),
  getDataGroupDynamicFilter:async id=>({groupId:id,boundZaloAccountId:null,isEnabled:false,revision:1,matchedCount:0,lastEnteredCount:0,lastExitedCount:0,rules:[],catalog:{fields:[],operators:[],scopes:[],joins:[]},values:[],accounts:[]}),
  findDataSourcesCall:async request=>{
    state.sourceCalls.push(clone(request));
    if(state.mode==='missing')return {ok:true,data:null};
    if(request.action==='members'){
      if(request.groupId!==31)return {ok:true,data:{items:[],restricted:false}};
      return {ok:true,data:{items:[{memberId:501,total:3,latest:source}],restricted:false}};
    }
    if(request.action==='member_detail')return {ok:true,data:{sources:[source,{...source,id:72,kind:'post',commentContent:''},{...source,id:73,kind:'post',aiPrompt:'',aiMatched:null,aiReason:''}],restricted:false}};
    return {ok:false,code:'invalid_request',message:'Yêu cầu không hợp lệ'};
  }};
useUiStore.setState({showAlert:(message,type)=>state.alerts.push({message,type})});
useAuthStore.setState({user:{staffId:7,organizationId:9,isAdminAkabiz:false}});
useCampaignStore.setState({accounts:[],loadAccounts:async()=>{}});
window.sourceSmoke={state,captureExport:(book,name)=>state.exports.push({book,name})};
createRoot(document.getElementById('root')).render(<Manager initialGroupId={31} onClose={()=>{}}/>);
`

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aka-find-data-sources-ui-'))
  let app
  try {
    await build({
      stdin: { resolveDir: root, loader: 'tsx', contents: harness }, outfile: path.join(dir, 'app.js'), bundle: true, platform: 'browser',
      format: 'iife', jsx: 'automatic', target: 'chrome120', define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'warning',
      loader: { '.png': 'dataurl', '.svg': 'dataurl' },
      plugins: [{ name: 'capture-export', setup(b) {
        b.onLoad({ filter: /DataGroupManagerModal\.tsx$/ }, args => {
          const source = fs.readFileSync(args.path, 'utf8')
          const marker = 'writeFile(workbook, `nhom-data-'
          assert.equal(source.split(marker).length, 2, 'expected exactly one data-group export writeFile')
          return { loader: 'tsx', contents: source.replace(marker, ';(window as any).sourceSmoke.captureExport(workbook, `nhom-data-') }
        })
      } }]
    })
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="app.css"><body><div id="root"></div><script src="app.js"></script></body></html>')
    fs.writeFileSync(path.join(dir, 'main.cjs'), `const{app,BrowserWindow}=require('electron');app.setPath('userData',${JSON.stringify(path.join(dir, 'profile'))});app.whenReady().then(()=>{const w=new BrowserWindow({show:${process.env.AKA_UI_SMOKE_SHOW === '1'},width:1700,height:1100,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});w.webContents.session.webRequest.onBeforeRequest((d,c)=>c({cancel:/^https?:/.test(d.url)}));w.loadFile(${JSON.stringify(path.join(dir, 'index.html'))})})`)
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({ executablePath: require('electron'), args: [path.join(dir, 'main.cjs')], cwd: root, env })
    const page = await app.firstWindow(); page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text()) })
    let passed = 0
    const ok = label => { passed += 1; console.log(`PASS ${label}`) }
    const smoke = (fn, arg) => page.evaluate(fn, arg)
    const head = () => smoke(() => [...document.querySelectorAll('.data-group-manager-table thead th')].map(th => th.textContent.trim()))
    const rowOf = name => smoke(name => {
      const tr = [...document.querySelectorAll('.data-group-manager-table tbody tr')].find(row => row.querySelectorAll('td')[1]?.textContent.trim() === name)
      return tr ? [...tr.querySelectorAll('td')].map(td => td.textContent.trim()) : null
    }, name)

    // 1. Nhóm có data tìm được: một lượt đọc nguồn cho trang, cột "Nguồn bài" sau "Nguồn data chính".
    await page.locator('.data-group-manager-table tbody tr').nth(1).waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('.data-group-manager-table thead th')].some(th => th.textContent.trim() === 'Nguồn bài'))
    const headers = await head()
    assert.equal(headers[headers.indexOf('Nguồn data chính') + 1], 'Nguồn bài')
    let calls = await smoke(() => window.sourceSmoke.state.sourceCalls)
    assert.deepEqual(calls.filter(call => call.action === 'members'), [{ action: 'members', groupId: 31, memberIds: [501, 502] }])
    const anRow = await rowOf('An')
    assert.ok(anRow.includes('Nhóm BĐS Quận 7 · Mình cần mua, gọi 0901234567+2 nguồn khác'), JSON.stringify(anRow))
    assert.ok((await rowOf('Bình')).includes('—'))
    ok('nhóm có data tìm được: một lượt đọc cho trang, cột "Nguồn bài" (nơi đăng · đầu comment · +2 nguồn khác), data không có nguồn để "—"')

    // 2. Bấm ô: bảng "Nguồn data" đủ mục, có tên chiến dịch, không có mã ai_log.
    await page.locator('.find-data-source-cell').first().click()
    const dialog = page.getByRole('dialog', { name: 'Nguồn data' })
    await dialog.locator('.find-data-sources-card').nth(2).waitFor()
    const text = await dialog.innerText()
    for (const part of ['An · 3 nguồn', 'Comment', 'Bài viết', 'Chiến dịch', 'Tìm data nhóm BĐS', 'Nơi đăng', 'Nhóm BĐS Quận 7', 'Link bài',
      'Người comment', 'Nội dung bài', 'Mình cần mua, gọi 0901234567', 'Từ khóa tìm', 'căn hộ', 'Bộ lọc từ khóa', 'Điều kiện AI',
      'người cần mua nhà', 'AI đánh giá', 'Không khớp', 'Lý do AI', 'Người viết đang bán']) {
      assert.ok(text.includes(part), `bảng có "${part}"`)
    }
    assert.equal(/ai_log|logId/.test(text), false)
    const thirdCard = await dialog.locator('.find-data-sources-card').nth(2).innerText()
    assert.equal(/Điều kiện AI|AI đánh giá|Lý do AI/.test(thirdCard), false, 'nguồn không qua AI để trống phần AI')
    calls = await smoke(() => window.sourceSmoke.state.sourceCalls)
    assert.deepEqual(calls.at(-1), { action: 'member_detail', groupId: 31, memberId: 501 })
    await dialog.getByRole('button', { name: 'Đóng' }).last().click()
    await dialog.waitFor({ state: 'detached' })
    ok('bảng "Nguồn data": đủ mục (chiến dịch, nơi đăng, link bài, người comment, nội dung, từ khóa, AI), không có mã ai_log, nguồn không qua AI để trống phần AI')

    // 3. Xuất Excel: 9 cột nguồn, đủ nội dung (includeContent).
    await page.getByRole('button', { name: /Xuất Excel/ }).first().click()
    await page.waitForFunction(() => window.sourceSmoke.state.exports.length === 1)
    const sheet = await smoke(() => {
      const book = window.sourceSmoke.state.exports[0].book
      const ws = book.Sheets[book.SheetNames[0]]
      const out = []
      const range = ws['!ref'].split(':')[1]
      const cols = range.replace(/[0-9]/g, '')
      const toIndex = c => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
      const toCol = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s }
      const lastRow = Number(range.replace(/[A-Z]/g, ''))
      for (let r = 1; r <= lastRow; r++) {
        const row = []
        for (let c = 1; c <= toIndex(cols); c++) { const cell = ws[toCol(c) + r]; row.push(cell ? cell.v : '') }
        out.push(row)
      }
      return out
    })
    const header = sheet[0]
    const tail = ['Nơi đăng', 'Link nơi đăng', 'Link bài', 'Nội dung bài', 'Comment', 'Từ khóa tìm', 'AI đánh giá', 'Lý do AI', 'Số nơi tìm thấy']
    assert.deepEqual(header.slice(-9), tail)
    const an = sheet.find(row => row[header.indexOf('Số điện thoại')] === '0901234567')
    assert.deepEqual(an.slice(-9), ['Nhóm BĐS Quận 7', 'https://www.facebook.com/groups/q7', 'https://www.facebook.com/groups/q7/posts/5',
      'Ai cần bán căn hộ Quận 7 liên hệ mình', 'Mình cần mua, gọi 0901234567', 'căn hộ', 'Không khớp', 'Người viết đang bán', 3])
    const binh = sheet.find(row => row[header.indexOf('Số điện thoại')] === '0912000111')
    assert.ok(binh.slice(-9).every(cell => cell === ''))
    calls = await smoke(() => window.sourceSmoke.state.sourceCalls)
    assert.deepEqual(calls.at(-1), { action: 'members', groupId: 31, memberIds: [501, 502], includeContent: true })
    ok('Excel: 9 cột nguồn từ bài mới nhất (đủ nội dung), data không có nguồn để trống')

    // 4. Đổi sang nhóm không có data tìm được: không có cột. DB chưa có V755: không cột, Excel giữ mẫu cũ, không báo lỗi.
    await page.locator('.data-group-manager-group-row .data-group-manager-group-name').filter({ hasText: 'Khách nhập tay' }).first().click()
    await page.waitForFunction(() => [...document.querySelectorAll('.data-group-manager-table tbody tr td')].some(td => td.textContent.trim() === 'Bình')
      && ![...document.querySelectorAll('.data-group-manager-table thead th')].some(th => th.textContent.trim() === 'Nguồn bài'))
    await smoke(() => { window.sourceSmoke.state.mode = 'missing'; window.sourceSmoke.state.exports = [] })
    await page.locator('.data-group-manager-group-row .data-group-manager-group-name').filter({ hasText: 'Khách tìm được' }).first().click()
    await page.waitForFunction(() => [...document.querySelectorAll('.data-group-manager-table tbody tr td')].some(td => td.textContent.trim() === 'An'))
    await page.waitForTimeout(300)
    assert.equal((await head()).includes('Nguồn bài'), false)
    await page.getByRole('button', { name: /Xuất Excel/ }).first().click()
    await page.waitForFunction(() => window.sourceSmoke.state.exports.length === 1)
    const legacyHeader = await smoke(() => {
      const book = window.sourceSmoke.state.exports[0].book
      const ws = book.Sheets[book.SheetNames[0]]
      return Object.keys(ws).filter(key => /^[A-Z]+1$/.test(key)).map(key => ws[key].v)
    })
    assert.equal(legacyHeader.includes('Nơi đăng'), false)
    assert.deepEqual((await smoke(() => window.sourceSmoke.state.alerts)).filter(alert => alert.type === 'error'), [])
    assert.deepEqual(errors, [])
    ok('nhóm không có nguồn / DB chưa có V755: không cột, Excel mẫu cũ, không báo lỗi')
    console.log(`\n${passed} đạt, 0 lỗi`)
  } finally {
    if (app) await app.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
