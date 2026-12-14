import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {fetchAccount,interval,createStatementLimit} from '../scripts/accounting/reader.mjs'
import {analyse,respond,type Row,type Account,type Note} from '../src/lib/accounting/ledger'
import {salary,amount} from '../src/lib/accounting/money'
const today='2026-12-13',date=new Date(today+'T10:00Z')
const row:Row={connection:'tb',ref:'r1',bank:'TBC',day:'2026-11-10',fp:'f1',amount:-10000,authorized:true,other:'',kind:30,memo:'',partner:'',foreign:false}
const acc=(bank:'BOG'|'TBC',account:string):Account=>({bank,account,connection:account,tail:'1234',available:50000,from:'2026-11-01',to:today,error:null,retry:null,at:today,connected:true})
const accounts=[acc('TBC','tb'),acc('BOG','bg')]
test('Tbilisi calendar rolls December into January',()=>{
 assert.deepEqual(interval(new Date('2026-12-31T20:00:00Z')),{from:'2026-12-01',to:'2027-01-01'})
})
test('money uses integer tetri in both directions',()=>{
 assert.equal(amount('1,01'),101);assert.equal(amount('2.123'),null)
 for(let n=1;n<=100000;n++)for(const flag of [false,true]){
  const p=salary(n,true,flag)
  assert.equal(p.net,n);assert.equal(p.total,n+p.tax+p.pension)
 }
})
test('pair reciprocal IBANs only, flag duplicate candidates, ignore pending transfer',()=>{
 const one={...row,other:'bg'},two:Row={...row,connection:'bg',bank:'BOG',ref:'r2',other:'tb',amount:10000}
 const same=analyse([{...one,bank:'BOG'},two],[acc('BOG','tb'),acc('BOG','bg')],[],today)
 assert.deepEqual(same.entries.map(r=>r.paired),['r2','r1'])
 const {entries}=analyse([one,two],accounts,[],today)
 assert.deepEqual(entries.map(r=>r.paired),['r2','r1'])
 assert.ok(entries.every(r=>r.category==='transfer'))
 const many=analyse([one,two,{...two,ref:'r3'}],accounts,[],today)
 assert.ok(many.entries.every(r=>!r.paired))
 assert.equal(analyse([one,{...two,authorized:false}],accounts,[],today).entries[0]?.paired,null)
 assert.equal(analyse([row,{...two,other:''}],accounts,[],today).entries.some(r=>r.paired),false)
})
test('a period answer does not discharge another month, bank evidence reopens a changed case',()=>{
 const pension={...row,memo:'საპენსიო ფონდში'},pay={...row,ref:'p',fp:'fp',memo:'შრომის ანაზღაურება'}
 const q=analyse([pension,pay],accounts,[],today).cases.find(c=>c.kind==='period')!
 const note=(answer:string):Note=>({key:q.key,fp:q.fp,id:'3',at:today,answer,...respond(q,pension,answer,'')})
 assert.equal(note('არ ვიცი').decision.state,'ask')
 assert.equal(note('ეგ ოქტომბრის იყო').decision.period,'2026-10')
 const cases=analyse([pension,pay],accounts,[note('ეგ ოქტომბრის იყო')],today).cases
 assert.equal(cases.find(c=>c.kind==='period')?.state,'done')
 const fund=cases.find(c=>c.kind==='fund')!
 assert.equal(fund.state,'ask')
 const negative=respond(fund,pay,'არა, ჯერ არ გადამიხდია','')
 assert.equal(negative.decision.state,'todo')
 const log:Note={...negative,key:fund.key,fp:fund.fp,answer:'ჯერ არა',at:today,id:'4'}
 const next=analyse([pay,pension],accounts,[log,note('2026-11')],today).cases.find(c=>c.kind==='fund')!
 assert.equal(next.state,'check');assert.deepEqual(next.evidence,[row.ref])
 assert.equal(next.history[0]?.answer,'ჯერ არა')
})
test('payment is not VAT evidence; rules are consented, scoped and reversible',()=>{
 const a={...row,partner:'example partner'}
 const q=analyse([a],accounts,[],today).cases[0]!
 const stored=respond(q,a,'უცხოური სერვისი','foreign',true)
 const note:Note={key:q.key,fp:q.fp,id:'1',at:today,answer:'სერვისი',...stored}
 const b={...a,ref:'r2',fp:'f2'}
 const v=analyse([a,b],accounts,[note],today)
 assert.equal(v.cases.filter(c=>c.kind==='vat'&&c.state==='ask').length,2)
 assert.equal(analyse([b],accounts,[],today).entries[0]?.category,'review')
 assert.equal(respond(q,a,'არ ვიცი','').decision.state,'ask')
 assert.equal(respond(q,a,'ადგილობრივი','expense').decision.remember,undefined)
})
function iban(bank:string,last='0'){
 const body=bank+'0'.repeat(15)+last,n=BigInt((body+'GE00').replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55)))
 return 'GE'+String(BigInt(98)-n%BigInt(97)).padStart(2,'0')+body
}
const key=randomBytes(32),company='f'.repeat(36)
for(const bank of ['TBC','BOG']){
 const tb=bank==='TBC',number=iban(tb?'TB':'BG')
 const credentials={id:'fake-id',secret:'dummy-bytes',iban:number}
 const req={bank,company,credentials}
 function gateway(mode:string){
  let index=0
  return async(url:string,init:RequestInit)=>{
   assert.equal(init.redirect,'error')
   if(url.endsWith('/token')){
    assert.equal(init.method,'POST')
    const body=init.body as URLSearchParams
    if(tb)assert.equal(body.get('scope'),'bab_accounts')
    else assert.equal(body.get('client_id'),credentials.id)
    return Response.json({access_token:'token',token_type:'bearer',scope:mode==='scope'?'bab_accounts bab_transfers':'bab_accounts'})
   }
   assert.equal(init.method,'GET')
   if(url.includes('/balances/')||url.includes('/api/accounts/'))return Response.json(tb?{availableBalance:99.99,currency:'GEL'}:{AvailableBalance:99.99})
   if(mode==='busy')return new Response('',{status:429,headers:{'Retry-After':'110'}})
   const page=index++
   if(mode==='empty')return Response.json(tb?{total:0,transactions:[]}:{count:0,totalCount:0,records:[]})
   if(mode==='partial'&&page)return Response.json(tb?{total:2,transactions:[]}:{totalCount:2,records:[]})
   const id=mode==='repeat'?1:page+1,iban=mode==='wrong'?'other':number
   if(tb){
    assert.equal(new URL(url).searchParams.get('PageIndex'),String(page))
    return Response.json({total:2,transactions:[{movementId:String(id),date:today,statusCode:0,currency:'GEL',amount:1.15,isDebit:!page,customerAccountInfo:{accountIban:iban},purpose:'test'}]})
   }
   if(page)assert.match(url,/\/91\/2$/)
   return Response.json({id:91,totalCount:2,count:1,records:[{entryId:id,entryAccountNumber:iban,entryDate:today,entryAmountDebit:page?0:1.15,entryAmountCredit:page?1.15:null}]})
  }
 }
 const read=(mode:string,input:object=req)=>fetchAccount(input,key,gateway(mode) as typeof fetch,date,undefined,createStatementLimit())
 test(bank+': two pages, cents, sealed key and no raw credentials',async()=>{
  const snap=await read('normal')
  assert.deepEqual(snap.rows.map((r:Row)=>r.amount),[-115,115]);assert.equal(snap.available,9999)
  for(const x of Object.values(credentials))assert.ok(!JSON.stringify(snap).includes(x))
  const restored=await read('normal',{company,bank,sealed:snap.sealed})
  assert.deepEqual(restored,snap)
  await assert.rejects(read('normal',{company:'e'.repeat(36),bank,sealed:snap.sealed}),/locked/)
  assert.equal((await read('empty')).rows.length,0)
 })
 test(bank+': reject partial, duplicate, non-matching, rate-limited and expanded scope responses',async()=>{
  for(const mode of ['partial','repeat','wrong','busy',...(tb?['scope']:[])])await assert.rejects(read(mode))
 })
}

test('BOG: separate authentication, statement and balance errors without leaking response data',async()=>{
 const req={bank:'BOG',company,credentials:{iban:iban('BG'),id:'demo',secret:'fake'}}
 for(const [idx,code] of ['auth_http401','statement_http403','balance_http403'].entries()){
  let i=0
  await assert.rejects(fetchAccount(req,key,async()=>{
   if(i++===idx)return new Response('never disclose',{status:idx===0?401:403})
   return Response.json({access_token:'token',totalCount:0,records:[]})
  },date,undefined,createStatementLimit()),{message:code})
 }
})
test('BOG: two GEL IBANs share an approved client only by request, sealed separately',async()=>{
 const number=iban('BG'),second=iban('BG','1')
 const gateway=(account:string)=>async(input:unknown)=>{
  const url=String(input)
  if(url.endsWith('/token'))return Response.json({access_token:'token'})
  assert.ok(url.includes('/'+account+'/GEL'))
  if(url.includes('/accounts/'))return Response.json({AvailableBalance:10})
  return Response.json({totalCount:1,records:[{entryId:'stable',entryAccountNumber:account+'GEL',entryDate:today,entryAmountCredit:'12.00'}]})
 }
 const base={bank:'BOG',company}
 const first=await fetchAccount({...base,credentials:{iban:'IBAN: '+number.slice(0,4)+'-'+number.slice(4)+' GEL',id:'demo',secret:'fake'}},key,gateway(number),date,undefined,createStatementLimit())
 const request={...base,sealed:first.sealed,storedAccount:first.account,newIban:second,existing:[first.account]}
 const next=await fetchAccount(request,key,gateway(second),date,undefined,createStatementLimit())
 assert.notEqual(first.sealed,next.sealed)
 assert.notEqual(first.rows[0].ref,next.rows[0].ref)
 await assert.rejects(fetchAccount({...request,newIban:number},key,gateway(number),date,undefined,createStatementLimit()),/duplicate/)
 await assert.rejects(fetchAccount({...request,newIban:second+'USD'},key,gateway(second),date,undefined,createStatementLimit()),/iban/)
 assert.deepEqual(await fetchAccount({...base,sealed:next.sealed},key,gateway(second),date,undefined,createStatementLimit()),next)
})

test('BOG checks every row, keeps full account identity and rejects mismatches before reading a balance',async()=>{
 const full=iban('BG','3')
 const req={bank:'BOG',company,credentials:{iban:full,id:'test',secret:'example'}}
 let balanceCalls=0
 const read=(entryAccountNumber:unknown,entryCurrency:unknown)=>fetchAccount(req,key,async(input:unknown)=>{
  const url=String(input)
   if(url.endsWith('/token'))return Response.json({access_token:'token'})
   if(url.includes('/accounts/')){balanceCalls++;return Response.json({availableBalance:12})}
   const row={entryAccountNumber:full,entryDate:today,entryAmountDebit:'5.00',entryId:1}
   return Response.json({totalCount:2,records:[row,{...row,entryId:2,entryAccountNumber,entryCurrency}]})
 },date,undefined,createStatementLimit())
 const failures=[
   [iban('BG','2')+'GEL','GEL','bog_missing_N'],[full+'USD','GEL','statement_currency'],
   [full,'USD','statement_currency'],[null,'GEL','statement_missing'],[full.slice(-16),'GEL','statement_local'],
   ['GE**BG****1234','GEL','statement_masked'],['invalid','GEL','statement_shape']
 ] as const
 for(const [account,currency,message] of failures)await assert.rejects(read(account,currency),{message})
 assert.equal(balanceCalls,0)
 for(const form of [full,full+' GEL',full+'/GEL',full+' (GEL)',full+'.GEL','GEL '+full,full.toLowerCase()]){
   assert.equal((await read(form,'gel ')).rows.length,2)
 }
 assert.equal((await read(full,981)).rows.length,2)
})

test('BOG first link honours Retry-After across tabs without saving a credential or slowing a different account',async()=>{
 let now=0,statements=0,tokens=0
 const gate=createStatementLimit(()=>now)
 const read=(number:string)=>fetchAccount({company,bank:'BOG',credentials:{iban:number,id:'dummy',secret:'dummy'}},key,async(input:unknown)=>{
   const url=String(input)
   if(url.endsWith('/token')){tokens++;return Response.json({access_token:'fake'})}
   if(url.includes('/accounts/'))return Response.json({availableBalance:10})
   statements++
   if(statements===1)return new Response('',{status:429,headers:{'Retry-After':'110'}})
   return Response.json({totalCount:0,records:[]})
 },date,undefined,gate)
 const number=iban('BG')
 await assert.rejects(read(number),{message:'statement_rate',retry:111})
 now=61000
 await assert.rejects(read(number+' GEL'),{message:'statement_cooldown',retry:50})
 assert.equal(statements,1);assert.equal(tokens,1)
 await read(iban('BG','1'))
 now=111000
 await read(number)
 await assert.rejects(read(number),{message:'statement_cooldown',retry:65})
 assert.equal(statements,3)
})
test('BOG a parsing failure also consumes a statement slot and does not mask its original diagnostic',async()=>{
 const gate=createStatementLimit(()=>0)
 let requests=0
 const read=()=>fetchAccount({company,bank:'BOG',credentials:{iban:iban('BG'),id:'dummy',secret:'dummy'}},key,async(input:unknown)=>{
  requests++
  if(String(input).endsWith('/token'))return Response.json({access_token:'fake'})
  return Response.json({totalCount:1,records:[{entryAccountNumber:'***'}]})
 },date,undefined,gate)
 await assert.rejects(read(),{message:'statement_masked',retry:65})
 await assert.rejects(read(),{message:'statement_cooldown',retry:65})
 assert.equal(requests,2)
})

function bogReconciliation(asOf=date){
 const mine=iban('BG','1'),partner=iban('TB','2'),third=iban('BG','3')
 const req={company,bank:'BOG',credentials:{iban:mine,id:'fixture',secret:'fake'}}
 const firstDay='2026-11-05'
 const a={accountNumber:mine},b={accountNumber:partner}
 const records=[
  {entryId:31,entryAccountNumber:partner,entryDate:firstDay,entryAmountDebit:1.02,entryAmountCredit:0,senderDetails:a,beneficiaryDetails:b},
  {entryId:32,entryAccountNumber:partner+' GEL',entryDate:today,entryAmountCredit:'9.51',entryAmountDebit:0,senderDetails:b,beneficiaryDetails:a}]
 const globalSummary={accountNumber:mine,currency:'GEL',periodStartDate:'2026-11-01T00:00:00+04:00',periodEndDate:today,creditSum:9.51,debitSum:1.02}
 const dailySummaries=[
   {date:firstDay,creditSum:0,debitSum:1.02,entryCount:1},
   {date:today,creditSum:9.51,debitSum:0,entryCount:1}]
 const requests:string[]=[]
 const read=(status=200)=>fetchAccount(req,key,async(input:unknown)=>{
  const url=String(input)
  requests.push(url)
  if(url.endsWith('/token'))return Response.json({access_token:'fixture'})
  if(url.includes('/statement/summary/')){
   assert.ok(url.endsWith('/summary/'+mine+'/GEL/2026-11-01/'+interval(asOf).to))
   if(status!==200)return new Response('confidential',{status,headers:{'Retry-After':'132'}})
   return Response.json({globalSummary,dailySummaries})
  }
  if(url.includes('/accounts/'))return Response.json({availableBalance:'0.17'})
  return Response.json({id:91,count:1,totalCount:2,records:[records[url.endsWith('/91/2')?1:0]]})
 },asOf,async()=>{},createStatementLimit(()=>0))
 return {read,globalSummary,dailySummaries,records,requests,partner,mine,third}
}
test('BOG: exact GEL (981) and a fully reconciled previous-day cutoff retain the actual coverage',async()=>{
 // First instant of the next Tbilisi day. Earlier versions reported
 // BG-24-P-P-AEXGUNU-DMPUS for this synthetic response.
 const x=bogReconciliation(new Date('2026-12-13T20:00:00Z'))
 for(const suffix of [' GEL (981)','GEL[981]',' GEL {981}','₾(981)','ლარი (981)','GEL（981）']){
  x.requests.length=0
  x.globalSummary.accountNumber=x.mine+suffix
  const result=await x.read()
  assert.equal(result.to,today)
  assert.equal(result.requestedTo,'2026-12-14')
  assert.equal(result.from,'2026-11-01')
  assert.equal(result.available,17)
  assert.deepEqual(result.rows.map((r:Row)=>r.amount),[-102,951])
  assert.ok(result.rows.every((r:Row)=>r.day<=result.to))
  assert.equal(x.requests.length,5)
  assert.ok(x.requests[1]!.endsWith('/GEL/2026-11-01/2026-12-14'))
  assert.ok(!JSON.stringify(result).includes(x.mine))
 }
})
test('BOG: similar looking annotations, wrong IBANs and conflicting currencies cannot pass a closed statement',async()=>{
 const x=bogReconciliation(new Date('2026-12-14T09:00:00Z'))
 for(const suffix of ['GEL(840)','GEL(1)','ლარი [978]','GEL(0981)','GEL{123456789}']){
  x.globalSummary.accountNumber=x.mine+suffix
  await assert.rejects(x.read(),{message:'bog_qualifier_P',retry:65})
 }
 for(const value of [x.third+'GEL(981)',x.mine+'GEL(981]',x.mine+'USD(981)',x.mine+'GEL(981)1',x.mine+'GEL(981)'+x.third]){
  x.globalSummary.accountNumber=value
  await assert.rejects(x.read(),/^Error: bog_(?:shape|decorated)_P/)
 }
 x.globalSummary.accountNumber=x.mine+' GEL (981)'
 x.globalSummary.currency='USD'
 await assert.rejects(x.read(),{message:'bog_currency_P'})
 assert.ok(!x.requests.some(u=>u.includes('/accounts/')))
})
test('BOG: no rolling tolerance for stale periods, extra days, wrong parties or inaccurate totals',async()=>{
 const asOf=new Date('2026-12-14T09:00:00Z')
 const cases:[string,(x:ReturnType<typeof bogReconciliation>)=>void][]=[
  ['period',x=>{x.globalSummary.periodEndDate='2026-12-12'}],
  ['period',x=>{x.globalSummary.periodStartDate='2026-11-02'}],
  ['period',x=>{x.dailySummaries.push({date:'2026-12-14',creditSum:0,debitSum:0,entryCount:0})}],
  ['period',x=>{x.records[1]!.entryDate=x.dailySummaries[1]!.date='2026-12-14'}],
  ['party',x=>{x.records[0]!.senderDetails={accountNumber:x.third}}],
  ['totals',x=>{x.globalSummary.creditSum=9.50}],
  ['daily',x=>{x.dailySummaries.pop()}]
 ]
 for(const [reason,change] of cases){
  const x=bogReconciliation(asOf)
  x.globalSummary.accountNumber=x.mine+' GEL (981)'
  change(x)
  await assert.rejects(x.read(),new RegExp('^Error: bog_'+reason+'_'))
  assert.ok(!x.requests.some(u=>u.includes('/accounts/')))
 }
})
test('BOG: reconcile exact debit and credit parties against one independent summary after all pages',async()=>{
 const x=bogReconciliation()
 const snap=await x.read()
 assert.deepEqual(snap.rows.map((r:Row)=>r.amount),[-102,951])
 assert.equal(x.requests.length,5)
 assert.equal(x.requests.filter(url=>url.includes('/summary/')).length,1)
 assert.ok(x.requests.every(url=>!url.includes(x.partner)))
 assert.ok(!JSON.stringify(snap).includes(x.partner)&&!JSON.stringify(snap).includes(x.mine))
 assert.equal(snap.available,17)
})
test('BOG: the complete 16 digit BOG identifier is sufficient only in a reconciled GEL summary',async()=>{
 const x=bogReconciliation(),digits=x.mine.slice(6)
 const baseline=await x.read()
 for(const value of [digits,'BG'+digits,'bg '+digits+' / GEL',digits+' (GEL)',x.mine+'_GEL','981:'+x.mine,x.mine+'-981']){
  x.requests.length=0
  x.globalSummary.accountNumber=value
  const result=await x.read()
  assert.equal(result.account,baseline.account)
  assert.deepEqual(result.rows,baseline.rows)
  assert.equal(x.requests.length,5)
  assert.ok(x.requests.slice(1).every(url=>url.includes('/'+x.mine+'/GEL')))
  assert.ok(!JSON.stringify(result).includes(digits))
 }
})
test('BOG: other, malformed, abbreviated or masked summary numbers stop before a balance read',async()=>{
 const x=bogReconciliation(),digits=x.mine.slice(6)
 const cases:[unknown,string][]=[
   [x.third,'account'],[x.partner,'posting'],[x.third.slice(4),'domestic'],[x.third.slice(6),'domestic'],
   ['9'+digits.slice(1),'domestic'],['GE00'+x.mine.slice(4),'checksum'],['TB'+digits,'shape'],
   [digits.slice(1),'short'],[digits.slice(-4),'short'],['1234567','numeric'],[digits+'0','numeric'],
   ['GE**BG••••1234','masked'],['private text','shape'],[[x.mine],'shape'],[1,'numeric'],
   [9007199254740992,'numeric'],[null,'missing']
 ]
 for(const [value,reason] of cases){
  Object.assign(x.globalSummary,{accountNumber:value})
  await assert.rejects(x.read(),{message:'bog_'+reason+'_P',retry:65})
 }
 assert.equal(x.requests.some(u=>u.includes('/accounts/')),false)
})
test('BOG: only recognised GEL, IBAN and formatting labels may surround one complete IBAN',async()=>{
 const x=bogReconciliation()
 for(const value of [x.mine+' [GEL]',x.mine+' | GEL (₾)','IBAN = '+x.mine+' ; Currency: GEL',
   'ანგარიშის ნომერი № '+x.mine+' (ლარი)','GEL ['+x.mine+']',x.mine+' / ქართული ლარი']){
  x.globalSummary.accountNumber=value
  const result=await x.read()
  assert.equal(result.rows.length,2)
  assert.equal(result.to,today)
  assert.ok(!JSON.stringify(result).includes(x.mine))
 }
})
test('BOG: annotation diagnostics are bounded categories, never an account, foreign currency, number or raw name',async()=>{
 const x=bogReconciliation()
 const bad:[string,string][]=[
  ['other-'+x.mine,'ALSXE'],[x.mine+'/USD','AEXSF'],[x.mine+':'+x.third,'AEXB'],[x.mine+x.mine,'AB'],
  [x.mine+'1','AEXN'],['99'+x.mine,'ANXE'],[x.mine+' / GEL : 992211','AEXSGSN'],
  [x.mine+' / private','AEXSL'],['ტექსტი '+x.mine,'AKXE'],[x.mine+' | GEL [USD]','AEXSGUFU'],
  [x.mine+' 123456789'+'private'.repeat(500),'AEXNL']
 ]
 for(const [value,classification] of bad){
  x.globalSummary.accountNumber=value
  await assert.rejects(x.read(),{message:'bog_decorated_P~'+classification,retry:65})
 }
 assert.ok(!x.requests.some(u=>u.includes('/accounts/')))
})
test('BOG: timestamps for the period, entries and daily checks use the same Georgian calendar',async()=>{
 const x=bogReconciliation()
 x.globalSummary.accountNumber=x.mine+' [GEL]'
 x.globalSummary.periodStartDate='2026-10-31T20:00:00.0000000Z'
 x.globalSummary.periodEndDate='2026-12-12T21:00:00+01:00'
 x.records[0]!.entryDate='2026-11-04T23:00:00Z'
 x.dailySummaries[1]!.date='2026-12-12T20:00:00+0000'
 const snap=await x.read()
 assert.equal(snap.from,'2026-11-01')
 assert.equal(snap.to,today)
 assert.deepEqual(snap.rows.map((r:Row)=>r.day),['2026-11-05',today])
 assert.equal(x.requests.length,5)
 x.globalSummary.periodStartDate='2026-11-01 00:00:00'
 x.globalSummary.periodEndDate='2026-12-13T23:59:59.999999+04:00'
 assert.equal((await x.read()).to,today)
})
test('BOG: a date discrepancy is never waived by good totals or a complete IBAN inside unknown text',async()=>{
 const x=bogReconciliation()
 const start='2026-11-01'
 const cases:[unknown,unknown,string][]=[
  [start,'2026-12-12','MP'],[start,'2026-12-14T00:00:00+04:00','MN'],
  ['2026-10-31T19:59:59Z',today,'PM'],['2026-11-01T23:59:59Z',today,'NM'],
  [null,undefined,'UU'],['0001-01-01',today,'ZM'],['2026-11-05',today,'TM'],
  ['2026-11-01Tinvalid',today,'FM'],['2026-11-31',today,'FM'],[start,'2026-12-13T24:01:00','MF']
 ]
 Object.assign(x.globalSummary,{startDate:'2026-11-05',endDate:today})
 for(const [periodStartDate,periodEndDate,code] of cases){
  Object.assign(x.globalSummary,{periodStartDate,periodEndDate,accountNumber:x.mine+' / confidential'})
  await assert.rejects(x.read(),{message:'bog_decorated_P_P~AEXSL~D'+code+'TS',retry:65})
  x.globalSummary.accountNumber=x.mine
  await assert.rejects(x.read(),{message:'bog_period_P~D'+code+'TS',retry:65})
 }
 assert.ok(!x.requests.some(u=>u.includes('/accounts/')))
})
test('BOG: local summary matching never relaxes direction, currency, dates, totals or daily checks',async()=>{
 const x=bogReconciliation()
 x.globalSummary.accountNumber=x.mine.slice(6)
 x.records[0]!.senderDetails={accountNumber:x.third}
 await assert.rejects(x.read(),{message:'bog_party_M'})
 x.globalSummary.currency='USD'
 x.globalSummary.periodEndDate='2026-11-30'
 x.globalSummary.creditSum=99
 x.dailySummaries[1]!.entryCount=3
 await assert.rejects(x.read(),{message:'bog_currency_M_PTD~DMBUS'})
 x.globalSummary.accountNumber=x.third.slice(6)
 await assert.rejects(x.read(),{message:'bog_domestic_M_CPTD~DMBUS'})
 assert.equal(x.requests.some(u=>u.includes('/accounts/')),false)
 assert.equal(x.requests.filter(u=>u.includes('/summary/')).length,3)
})
test('BOG: account, period, currency, daily amounts, count and completeness must all be verified',async()=>{
 const cases:[string,(x:ReturnType<typeof bogReconciliation>)=>void][]=[
  ['account',x=>{x.globalSummary.accountNumber=x.third}],
  ['currency',x=>{x.globalSummary.currency='USD'}],
  ['period',x=>{x.globalSummary.periodStartDate='2026-11-02'}],
  ['totals',x=>{x.globalSummary.debitSum=1.01}],
  ['daily',x=>{x.dailySummaries[0]!.entryCount=2}],
  ['daily',x=>{x.dailySummaries[0]!.debitSum=1.01}],
  ['daily',x=>{x.dailySummaries.pop()}],
  ['daily',x=>{x.dailySummaries.push(x.dailySummaries[1]!)}]
 ]
 for(const [reason,mutate] of cases){
  const x=bogReconciliation()
  mutate(x)
  await assert.rejects(x.read(),{message:'bog_'+reason+'_P'+(reason==='period'?'~DNMUS':'')})
  assert.equal(x.requests.some(u=>u.includes('/accounts/')),false)
 }
})
test('BOG: a matching summary alone never authorizes a conflicting or ambiguous entry',async()=>{
 for(const mode of ['N','R','O','C','X','M']){
  const x=bogReconciliation()
  for(const [i,r] of x.records.entries()){
   if(mode==='M'&&i===1)continue
   r.senderDetails={...r.senderDetails};r.beneficiaryDetails={...r.beneficiaryDetails}
   const own=i?r.beneficiaryDetails:r.senderDetails,peer=i?r.senderDetails:r.beneficiaryDetails
   if(mode==='X')own.accountNumber=x.third
   if(mode==='O')r.entryAccountNumber=x.third
   if(mode==='C')own.accountNumber=''
   if(mode==='N'||mode==='M'){r.senderDetails={accountNumber:''};r.beneficiaryDetails={accountNumber:''}}
   if(mode==='R'){peer.accountNumber=x.mine;own.accountNumber=x.partner}
  }
  await assert.rejects(x.read(),{message:'bog_party_'+mode})
  assert.equal(x.requests.some(u=>u.includes('/accounts/')),false)
 }
})
test('BOG: summary access errors and retry times remain distinct and private',async()=>{
 await assert.rejects(bogReconciliation().read(403),{message:'summary_http403'})
 await assert.rejects(bogReconciliation().read(429),{message:'summary_rate',retry:133})
})
