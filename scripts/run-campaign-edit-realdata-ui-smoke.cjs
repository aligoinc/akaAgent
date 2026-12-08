// Desktop UI on real campaign configurations: menu Hành động → Xem chiến dịch → Sửa → Lưu, per sample.
// Usage: ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a node scripts/run-campaign-edit-realdata-ui-smoke.cjs <samples.json> [--shots <dir>] [--limit N]
// Samples are auto_campaigns rows (snake_case) kept outside the repo. AKA_UI_SMOKE_SHOW=1 shows the window (screenshots).
const assert=require('node:assert/strict')
const {mkdtempSync,writeFileSync,rmSync,mkdirSync,readFileSync}=require('node:fs')
const {join,resolve}=require('node:path')
const {tmpdir}=require('node:os')
const {build}=require('esbuild')
const {_electron}=require('playwright')
const argv=process.argv.slice(2)
const samplesPath=argv[0]
const opt=name=>{const i=argv.indexOf(name);return i<0?null:argv[i+1]}
const shotsDir=opt('--shots')
const limit=Number(opt('--limit')||0)
const only=opt('--only')
async function main(){
 if(!samplesPath) throw Error('samples.json path required')
 let samples=JSON.parse(readFileSync(samplesPath,'utf8'))
 if(only) samples=only.split(',').map(Number).map(i=>samples[i])
 if(limit) samples=samples.slice(0,limit)
 const dir=mkdtempSync(join(tmpdir(),'aka-edit-real-ui-'));let app,page
 const show=process.env.AKA_UI_SMOKE_SHOW==='1'
 try{
  await build({entryPoints:[join(__dirname,'campaign-edit-realdata-ui-smoke.tsx')],outdir:dir,bundle:true,platform:'browser',format:'iife',jsx:'automatic',target:'chrome120',define:{'process.env.NODE_ENV':'"development"'},loader:{'.png':'dataurl','.svg':'dataurl'},logLevel:'error'})
  writeFileSync(join(dir,'index.html'),'<html lang="vi"><meta charset="utf-8"><link rel="stylesheet" href="campaign-edit-realdata-ui-smoke.css"><body><div id="root"></div><script src="campaign-edit-realdata-ui-smoke.js"></script></body></html>')
  writeFileSync(join(dir,'main.cjs'),`const{app,BrowserWindow}=require('electron');app.whenReady().then(()=>{const w=new BrowserWindow({show:${show},width:1500,height:950,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});w.webContents.session.webRequest.onBeforeRequest((d,c)=>c({cancel:/^https?:/.test(d.url)}));w.loadFile(${JSON.stringify(join(dir,'index.html'))})})`)
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
  app=await _electron.launch({executablePath:require('electron'),args:[join(dir,'main.cjs')],cwd:resolve(__dirname,'..'),env});page=await app.firstWindow();page.setDefaultTimeout(10000)
  await page.waitForFunction(()=>!!window.realEdit)
  if(shotsDir) mkdirSync(shotsDir,{recursive:true})
  const shot=async(name)=>{if(!shotsDir||!show)return;try{await page.screenshot({path:join(shotsDir,name),timeout:5000})}catch{}}
  const footer=page.locator('.campaign-form-save-footer')
  // Hộp "Lưu thay đổi" cũng dùng khung .campaign-feedback-modal: loại nó ra.
  const feedback=page.locator('.campaign-feedback-modal').filter({hasNotText:/^\s*Lưu thay đổi/})
  const nameInput=page.getByPlaceholder('Nhập tên chiến dịch...')
  const saveDialog=page.getByRole('dialog',{name:'Lưu thay đổi',exact:true})
  // Đóng form chưa lưu (bị chặn bởi kiểm tra); form chưa tạm dừng nên không hỏi chạy tiếp.
  const closeForm=async()=>{await footer.getByRole('button',{name:'Huỷ',exact:true}).click();await page.locator('.campaign-form-save-footer').waitFor({state:'hidden'})}
  const result={ok:0,unchangedNotice:0,blocked:[],failed:[],byStatus:{}}
  const statuses=['chờ xử lý','tạm dừng','đang chạy']
  for(const [index,row] of samples.entries()){
   const status=statuses[index%3]
   const tag=`#${index} ${row.action_id} (${status})`
   let stepName='open'
   const shotThis=index<3
   try{
    await page.evaluate(([row,status])=>window.realEdit.load(row,status),[row,status])
    const tableRow=page.locator('.campaign-table-row').first()
    await tableRow.waitFor()
    await tableRow.getByRole('button',{name:'Hành động',exact:true}).click()
    await page.getByText('Xem chiến dịch',{exact:true}).click()
    await page.getByText('Bạn đang xem chiến dịch. Bấm "Sửa" để thay đổi thông tin.',{exact:true}).waitFor()
    const originalName=await nameInput.inputValue()
    await nameInput.click({force:true}).catch(()=>{});await page.keyboard.type('XYZ')
    assert.equal(await nameInput.inputValue(),originalName,'view mode blocks typing')
    assert.equal(await footer.getByRole('button',{name:'Lưu chiến dịch',exact:true}).count(),0,'no save button in view mode')
    if(shotThis) await shot(`desktop-${index}-1-xem.png`)
    stepName='edit';await footer.getByRole('button',{name:'Sửa',exact:true}).click()
    await footer.getByRole('button',{name:'Lưu chiến dịch',exact:true}).waitFor()
    if(status==='đang chạy') await page.getByText('Chiến dịch đang chạy. Khi bạn lưu thay đổi, chiến dịch sẽ tạm dừng trong giây lát để cập nhật.',{exact:true}).waitFor()
    await page.waitForTimeout(700)
    assert.equal(await page.evaluate(()=>window.realEdit.state.pauses),0,'opening edit does not pause')
    if(shotThis) await shot(`desktop-${index}-2-sua.png`)
    stepName='unchanged-save'
    // Lưu khi chưa đổi gì.
    await footer.getByRole('button',{name:'Lưu chiến dịch',exact:true}).click()
    let outcome=await Promise.race([saveDialog.waitFor().then(()=>'dialog'),feedback.waitFor().then(()=>'feedback')]).catch(()=>'timeout')
    const feedbackText=outcome==='feedback'?(await feedback.innerText()).replace(/\s+/g,' '):''
    if(feedbackText.includes('Chưa có thay đổi nào để lưu.')){result.unchangedNotice++;if(shotThis)await shot(`desktop-${index}-3-chua-doi.png`);await feedback.getByRole('button',{name:'Đóng',exact:true}).click()}
    else if(outcome==='feedback'){
     result.blocked.push({tag,step:'unchanged-save',text:feedbackText.slice(0,200)})
     const close=feedback.getByRole('button',{name:/^(Đóng|Quay lại sửa)$/})
     await close.first().click()
     assert.deepEqual(await page.evaluate(()=>[window.realEdit.state.writes.length,window.realEdit.state.pauses]),[0,0],'blocked save writes nothing, no pause')
     await closeForm();continue
    } else throw Error(`unchanged save gave ${outcome}`)
    assert.deepEqual(await page.evaluate(()=>[window.realEdit.state.writes.length,window.realEdit.state.pauses]),[0,0],'unchanged save writes nothing, no pause')
    stepName='changed-save'
    // Đổi tên rồi lưu.
    await nameInput.fill(originalName+' (sửa)')
    await footer.getByRole('button',{name:'Lưu chiến dịch',exact:true}).click()
    let out2
    for(let round=0;round<3;round++){
     out2=await Promise.race([saveDialog.waitFor().then(()=>'dialog'),feedback.waitFor().then(()=>'feedback')]).catch(()=>'timeout')
     if(out2!=='feedback')break
     // Cảnh báo nội dung có sẵn (không do lần sửa này): "Vẫn lưu" như khách.
     const keep=feedback.getByRole('button',{name:'Vẫn lưu',exact:true})
     if(await keep.count()){result.contentWarnings=(result.contentWarnings||0)+1;await keep.click();await keep.waitFor({state:'hidden'});continue}
     break
    }
    if(out2==='feedback'){
     const text=(await feedback.innerText()).replace(/\s+/g,' ').slice(0,200)
     result.blocked.push({tag,step:'changed-save',text});await feedback.getByRole('button',{name:'Đóng',exact:true}).click()
     assert.deepEqual(await page.evaluate(()=>[window.realEdit.state.writes.length,window.realEdit.state.pauses]),[0,0],'blocked save writes nothing, no pause')
     await closeForm();continue
    }
    assert.equal(out2,'dialog','save dialog appears')
    const expectedDefault=status==='tạm dừng'?'Lưu, để tạm dừng':'Lưu và chạy tiếp'
    assert.equal(await saveDialog.getByRole('button',{name:expectedDefault,exact:true}).evaluate(el=>el===document.activeElement),true,'default button follows status before edit')
    if(shotThis) await shot(`desktop-${index}-4-hop-luu.png`)
    stepName='choose'
    if(status==='đang chạy'){
     await page.evaluate(()=>{window.realEdit.state.autoPause=false})
     await saveDialog.getByRole('button',{name:'Lưu và chạy tiếp',exact:true}).click()
     await saveDialog.getByText('Đang chờ chiến dịch làm xong việc đang dở rồi tạm dừng…',{exact:true}).waitFor()
     if(shotThis) await shot(`desktop-${index}-5-cho-dung.png`)
     assert.equal(await page.evaluate(()=>window.realEdit.state.writes.length),0,'no write before paused')
     await page.waitForTimeout(800)
     // Bộ chạy xong việc dở rồi dừng; danh sách tải lại (campaignsReadAt) thì hộp chờ đọc lại cấu hình.
     await page.evaluate(()=>{const c=window.realEdit.current();c.status='tạm dừng';window.realEdit.state.autoPause=true;window.realEdit.listReloaded()})
     await page.getByText('Đã lưu thay đổi. Chiến dịch chạy tiếp.',{exact:true}).waitFor({timeout:15000})
    } else {
     await saveDialog.getByRole('button',{name:expectedDefault,exact:true}).click()
     await page.getByText(expectedDefault==='Lưu, để tạm dừng'?'Đã lưu thay đổi. Chiến dịch đang tạm dừng.':'Đã lưu thay đổi. Chiến dịch chạy tiếp.',{exact:true}).waitFor({timeout:15000})
    }
    if(shotThis) await shot(`desktop-${index}-6-da-luu.png`)
    const st=await page.evaluate(()=>({writes:window.realEdit.state.writes.map(w=>w.keys),pauses:window.realEdit.state.pauses,resumes:window.realEdit.state.resumes,status:window.realEdit.current().status,errors:window.realEdit.state.errors}))
    assert.equal(st.writes.length,1,'one write')
    assert.deepEqual(st.writes[0],['name'],'only the changed field is written')
    assert.equal(st.pauses,status==='tạm dừng'?0:1,'pause only if not already paused')
    assert.equal(st.resumes,status==='tạm dừng'?0:1,'resume only for Lưu và chạy tiếp')
    assert.equal(st.status,status==='tạm dừng'?'tạm dừng':'chờ xử lý')
    assert.deepEqual(st.errors,[],'no page errors')
    await feedback.getByRole('button',{name:'Đóng',exact:true}).click()
    await page.locator('.campaign-full-modal').waitFor({state:'hidden'})
    result.ok++;result.byStatus[status]=(result.byStatus[status]||0)+1
   }catch(e){
    result.failed.push({tag,step:stepName,error:String(e.message||e).split('\n')[0].slice(0,300),pageErrors:(await page.evaluate(()=>window.realEdit?.state.errors||[]).catch(()=>[])).map(x=>String(x).slice(0,400))})
    await shot(`desktop-fail-${index}.png`)
    await page.reload();await page.waitForFunction(()=>!!window.realEdit)
   }
  }
  console.log(JSON.stringify({samples:samples.length,...result},null,1))
  if(result.failed.length) process.exitCode=1
 }finally{if(app)await app.close();rmSync(dir,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1})
