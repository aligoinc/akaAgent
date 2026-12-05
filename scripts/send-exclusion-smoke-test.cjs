const assert = require('node:assert/strict')
const {readFileSync, mkdtempSync, rmSync} = require('node:fs')
const {tmpdir} = require('node:os')
const {join, resolve} = require('node:path')
const {buildSync} = require('esbuild')
const dir=mkdtempSync(join(tmpdir(),'send-exclusion-'))
async function main(){
 buildSync({entryPoints:[resolve(__dirname,'../src/shared/campaignSendExclusion.ts')],outfile:join(dir,'core.cjs'),bundle:true,platform:'node',format:'cjs'})
 const core=require(join(dir,'core.cjs')), page=require('./fixtures/send-exclusion-ui-page.json')
 assert.equal(readFileSync(resolve(__dirname,'../src/shared/campaignSendExclusion.ts'),'utf8'),readFileSync(resolve(process.env.CHAT_REPO||resolve(__dirname,'../../akaAgentChatApi'),'packages/runtime-protocol/src/campaignSendExclusion.ts'),'utf8'),'Both runtimes use the same contract')
 const {catalog}=page
 const field=code=>catalog.fields.find(f=>f.code===code),op=code=>catalog.operators.find(o=>o.code===code)
 const rule=(code,operator,value)=>({fieldId:field(code).id,operatorId:op(operator).id,value,isEnabled:true,sortOrder:0})
 const snapshot=(rules,mode='and',blocklistUids=[])=>({catalog,group:{id:1,accountId:100,name:'Nhóm',matchMode:mode,revision:1,rules},blocklistUids})
 let calls=[]
 const run=async(snap,facts)=>core.evaluateSendExclusion(snap,'u1',async key=>{calls.push(key);if(facts[key] instanceof Error)throw facts[key];return facts[key]})
 assert.deepEqual(await run(snapshot([rule('fixture_gender','equals',1)]),{zalo_profile:{gender:1}}),{decision:'excluded',note:'Thỏa điều kiện loại trừ của nhóm “Nhóm”.'})
 assert.equal((await run(snapshot([rule('fixture_gender','not_equals',1)]),{zalo_profile:{gender:'1'}})).decision,'unknown')
 assert.equal((await run(snapshot([rule('fixture_gender','not_equals',1)]),{})).decision,'unknown')
 const friend=rule('zalo_friend_status','equals','friend'),tag=rule('zalo_tag','contains',['7']),aka=rule('akabiz_tag','contains',['8'])
 calls=[]; assert.equal((await run(snapshot([tag,aka]),{akabiz_contact:{ids:[]}})).decision,'allowed');assert.deepEqual(calls,['akabiz_contact'])
 calls=[]; assert.equal((await run(snapshot([tag,aka],'or'),{akabiz_contact:{ids:['8']}})).decision,'excluded');assert.deepEqual(calls,['akabiz_contact'])
 assert.equal((await run(snapshot([friend,tag]),{zalo_friendship:null,zalo_labels:{ids:[],availableValues:['7']}})).decision,'allowed')
 assert.equal((await run(snapshot([friend,tag],'or'),{zalo_friendship:null,zalo_labels:{ids:['7'],availableValues:['7']}})).decision,'excluded')
 assert.equal((await run(snapshot([friend,tag],'or'),{zalo_friendship:null,zalo_labels:{ids:[],availableValues:['7']}})).decision,'unknown')
 assert.equal((await run(snapshot([rule('zalo_tag','not_contains',['7'])]),{zalo_labels:{ids:[],availableValues:['7']}})).decision,'excluded')
 assert.equal((await run(snapshot([rule('zalo_tag','not_contains',['7'])]),{zalo_labels:{ids:[],availableValues:[]}})).decision,'allowed')
 // Confirmed deletion removes only native Zalo tag operands, without mutating the saved group.
 for(const operator of ['contains','not_contains']){
  const selected=snapshot([rule('zalo_tag',operator,['7','deleted'])]),before=structuredClone(selected)
  for(const [ids,expected] of [[['7'],operator==='contains'?'excluded':'allowed'],[[],operator==='contains'?'allowed':'excluded']]){
   assert.equal((await run(selected,{zalo_labels:{ids,availableValues:[7]}})).decision,expected)
  }
  assert.deepEqual(selected,before)
  for(const mode of ['and','or']){
   for(const availableValues of [[],['8']]){
    assert.equal((await run(snapshot([rule('zalo_tag',operator,['deleted'])],mode),{zalo_labels:{ids:[],availableValues}})).decision,'allowed')
   }
   // Removing the entire tag condition preserves the other conditions and their unknown state.
   for(const [status,expected] of [['friend','excluded'],['stranger','allowed'],[null,'unknown']]){
    assert.equal((await run(snapshot([rule('zalo_tag',operator,['deleted']),friend],mode),{
     zalo_labels:{ids:[],availableValues:[]},zalo_friendship:status===null?null:{status}
    })).decision,expected)
   }
  }
 }
 for(const facts of [null,undefined,new Error('offline'),{ids:[]},{ids:[],availableValues:null},{availableValues:[]},{ids:null,availableValues:[]},{ids:[],availableValues:[{}]},{ids:[{}],availableValues:[]},{ids:[],availableValues:['']}]){
  assert.equal((await run(snapshot([tag]),{zalo_labels:facts})).decision,'unknown')
 }
 assert.equal((await run(snapshot([aka]),{akabiz_contact:{ids:[],availableValues:[]}})).decision,'unknown','Missing akaBiz tags retain their existing semantics')
 const noLabels=new core.CampaignLabelContext(async()=>({version:1,labelData:[]}))
 assert.equal((await core.evaluateSendExclusion(snapshot([tag]),'u1',()=>noLabels.ids('u1'))).decision,'allowed')
 const unreadableLabels=new core.CampaignLabelContext(async()=>({version:1,labelData:null}))
 assert.equal((await core.evaluateSendExclusion(snapshot([tag]),'u1',()=>unreadableLabels.ids('u1'))).decision,'unknown')
 for(const id of [{},[],true,' ',NaN,Infinity]){
  const malformedLabels=new core.CampaignLabelContext(async()=>({version:1,labelData:[{id,conversations:[]}]}))
  assert.equal((await core.evaluateSendExclusion(snapshot([tag]),'u1',()=>malformedLabels.ids('u1'))).decision,'unknown','Malformed tag IDs cannot prove a selected tag was deleted')
 }
 const sourceErrors=[]
 assert.equal((await core.evaluateSendExclusion(snapshot([tag]),'u1',async()=>{throw new Error('HTTP 429')},()=>{},async(source,error)=>sourceErrors.push([source,error.message]))).decision,'unknown')
 assert.deepEqual(sourceErrors,[['zalo_labels','HTTP 429']])
 calls=[];assert.equal((await run(snapshot([tag],'and',['u1']),{})).decision,'excluded');assert.equal(calls.length,0)
 for (const [key,actual,expected] of [['text_contains','hello world',true],['text_not_contains','world',true],['text_starts_with','hello',true],['text_not_starts_with','world',true]]) assert.equal(core.evaluateFilter(key,actual,'hello'),expected)
 assert.equal(core.evaluateFilter('lt','2026-09-28','2026-09-29','date'),true)
 assert.equal(core.evaluateFilter('lt','2026-02-30','2026-03-03','date'),null)
 for(const raw of [{},null,{is_friend:0},{is_friend:'garbage'}]) assert.equal(core.readFriendship(raw),null)
 assert.deepEqual(core.readFriendship({is_friend:0,is_requesting:0,is_requested:0}),{status:'stranger'})
 // Cờ của Zalo mô tả người được tra: is_requested = tài khoản đã mời họ, is_requesting = họ đang mời tài khoản.
 for(const [flag,status] of [['is_friend','friend'],['is_requested','request_sent'],['is_requesting','request_received']])assert.deepEqual(core.readFriendship({[flag]:1}),{status})
 assert.deepEqual(core.readFriendship({is_friend:0,is_requested:1,is_requesting:0}),{status:'request_sent'})
 assert.deepEqual(core.readFriendship({is_friend:0,is_requested:0,is_requesting:1}),{status:'request_received'})
 assert.deepEqual(core.readFriendship({profile:{is_friend:'0',is_requested:'1',is_requesting:'0'}}),{status:'request_sent'})
 assert.deepEqual(core.readFriendship({is_friend:1,is_requested:1,is_requesting:1}),{status:'friend'})
 assert.throws(()=>core.validateExclusionGroup(catalog,{name:'x',matchMode:'and',rules:[friend,friend]}))
 assert.throws(()=>core.validateExclusionGroup(catalog,{name:'x',matchMode:'and',rules:[rule('recent_delivery','within_days',0)]}))
 assert.throws(()=>core.validateExclusionGroup({...catalog,fields:catalog.fields.map(f=>f.id===friend.fieldId?{...f,sourceKey:'arbitrary_sql'}:f)},{name:'x',matchMode:'and',rules:[friend]}))
 let reads=0;const labels=new core.CampaignLabelContext(async()=>{reads++;return{version:3,labelData:[{id:7,text:'VIP',conversations:['u1']}]}})
 await Promise.all([labels.ids('u1'),labels.ids('u2'),labels.current()]);assert.equal(reads,1)
 labels.commit({version:4,labelData:[{id:7,text:'VIP',conversations:['u2']}]})
 assert.deepEqual((await labels.ids('u1')).ids,['7']);assert.equal((await labels.current()).version,4);assert.equal(reads,1)
 let failures=0;const broken=new core.CampaignLabelContext(async()=>{failures++;throw new Error('offline')})
 await assert.rejects(broken.current());await assert.rejects(broken.current());assert.equal(failures,1)
 for(const action of core.SEND_EXCLUSION_ACTIONS){assert.equal(core.supportsSendExclusion(action,{enableMessage:true}),true);assert.equal(core.supportsSendExclusion(action,{enableMessage:false}),['zalo_message_friend','zalo_message_birthday'].includes(action))}
 assert.throws(()=>core.exclusionSelection({zaloSendExclusionsByAccountId:{100:{groupId:1,blocklistIds:[]}}},101))
 console.log('PASS: DB-defined gender without field-code branches, 3-valued AND/OR/negation, lazy sources, removed tags, dates, unknown data, immutable/single-flight labels, supported actions and account isolation.')
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>rmSync(dir,{recursive:true,force:true}))
