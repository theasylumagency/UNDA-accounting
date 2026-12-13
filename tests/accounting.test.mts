import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {fetchAccount,interval} from '../scripts/accounting/reader.mjs'
import {analyse,respond,type Row,type Account,type Note} from '../src/lib/accounting/ledger'
import {salary,amount} from '../src/lib/accounting/money'
const today='2026-12-13',date=new Date(today+'T10:00Z')
const row:Row={ref:'r1',bank:'TBC',day:'2026-11-10',fp:'f1',amount:-10000,authorized:true,other:'',kind:30,memo:'',partner:'',foreign:false}
const acc=(bank:'BOG'|'TBC',account:string):Account=>({bank,account,tail:'1234',available:50000,from:'2026-11-01',to:today,error:null,retry:null,at:today,connected:true})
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
 const one={...row,other:'bg'},two:Row={...row,bank:'BOG',ref:'r2',other:'tb',amount:10000}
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
function iban(bank:string){
 const body=bank+'0'.repeat(16),n=BigInt((body+'GE00').replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55)))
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
 const read=(mode:string,input:object=req)=>fetchAccount(input,key,gateway(mode) as typeof fetch,date)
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
