// No vendor token or full IBAN crosses the return boundary. All amounts are integer tetri.
import {createCipheriv,createDecipheriv,createHmac,randomBytes,createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
export class Refusal extends Error {
  constructor(code,retry=0){super(code);this.retry=retry}
}
const requireThat=(ok,code='format')=>{if(!ok)throw new Refusal(code)}
const compact=v=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim()
const mask=v=>compact(v).replace(/GE\d{2}[A-Z]{2}\d{16}|\d{9,}/gi,'••••').slice(0,450)
const clean=v=>compact(v).toUpperCase().replace(/\s/g,'')
// Preserve every digit, bank code and checksum. Only accept a complete Georgian IBAN.
const plain=v=>clean(v).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'')
const geAccount=v=>{
 const value=plain(v)
 const normalized=value.replace(/^IBAN:?/,'').replace(/[-‐‑–—]/gu,'')
 const match=/^(?:GEL[:/]?)?(GE\d{2}[A-Z]{2}\d{16})(?:[./:]?GEL|\(GEL\))?$/.exec(normalized)
 return match?match[1]:value
}
const isIbanShape=v=>/^GE\d{2}[A-Z]{2}\d{16}$/.test(v)
const validGe=v=>isIbanShape(v)&&BigInt((v.slice(4)+v.slice(0,4)).replace(/[A-Z]/g,c=>String(c.charCodeAt(0)-55)))%97n===1n
const isGel=v=>['GEL','981'].includes(plain(v))
function checkBogEntry(row,iban){
 if(row.entryaccountnumber!=null&&typeof row.entryaccountnumber!=='string')throw new Refusal('statement_shape')
 const raw=plain(row.entryaccountnumber)
 requireThat(raw,'statement_missing')
 const full=geAccount(raw)
 if(full!==iban&&!isIbanShape(full)){
  if(raw.startsWith(iban)&&/^[.:/-]?[A-Z]{3}$/.test(raw.slice(22)))throw new Refusal('statement_currency')
  if(/[*•]/.test(raw))throw new Refusal('statement_masked')
  if(/^(BG)?\d+(GEL)?$/.test(raw))throw new Refusal('statement_local')
  throw new Refusal('statement_shape')
 }
 for(const code of [row.entrycurrency,row.entrycurrencycode]){
  if(code!=null&&code!=='')requireThat(isGel(code),'statement_currency')
 }
 return full
}
const hash=v=>createHash('sha256').update(v).digest('hex')
function tetri(v){
  requireThat(['string','number'].includes(typeof v)&&/^-?\d{1,12}(?:\.\d{1,2}0*)?$/.test(String(v)))
  const [whole,frac='']=String(v).replace('-','').split('.')
  return (Number(whole)*100+Number(frac.padEnd(2,'0').slice(0,2)))*(Number(v)<0?-1:1)
}
function verified(bank,raw){
  const iban=geAccount(raw?.iban),id=raw?.id,secret=raw?.secret
  requireThat(/^GE\d{2}[A-Z]{2}\d{16}$/.test(iban),'iban')
  requireThat(iban.slice(4,6)===(bank==='TBC'?'TB':'BG'),'iban_bank')
  requireThat(validGe(iban),'iban_checksum')
  requireThat([id,secret].every(v=>typeof v==='string'&&/^[!-~]{1,2048}$/.test(v))&&!id.includes(':'),'credentials')
  return {iban,id,secret}
}
function seal(k,context,data){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',k,iv)
  cipher.setAAD(Buffer.from(context))
  const output=Buffer.concat([cipher.update(JSON.stringify(data)),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),output]).toString('base64')
}
function open(k,context,value){
  try{
    const b=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',k,b.subarray(0,12))
    cipher.setAAD(Buffer.from(context));cipher.setAuthTag(b.subarray(12,28))
    return JSON.parse(Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString())
  }catch{throw new Refusal('locked')}
}
export function interval(now=new Date()){
  const end=new Date(now.valueOf()+4*3600000).toISOString().slice(0,10)
  const first=new Date(end.slice(0,7)+'-01T00:00:00Z')
  first.setUTCMonth(first.getUTCMonth()-1)
  return {from:first.toISOString().slice(0,10),to:end}
}
const TBC='https://api.tbcbank.ge', BOG='https://api.businessonline.ge/api',AUTH='https://account.bog.ge/auth/realms/bog/protocol/openid-connect/token'
const lower=v=>Object.fromEntries(Object.entries(v??{}).map(([k,value])=>[k.toLowerCase(),value]))
const validId=v=>typeof v==='string'?v.trim().length>0&&v.length<180:Number.isSafeInteger(v)
async function readJson(fetcher,url,authorization,body){
  const stage=body?'auth':url.includes('/statement/summary/')?'summary':url.includes('/api/accounts/')||url.includes('/balances/')?'balance':'statement'
  try{return await readResponse(fetcher,url,authorization,body)}
  catch(e){
    // Only predefined codes cross the broker boundary. No error text, bank payload, headers, token or URL.
    if(e instanceof Refusal)throw new Refusal(stage+'_'+e.message,e.retry)
    throw new Refusal(stage+(e instanceof SyntaxError?'_json':'_network'))
  }
}
async function readResponse(fetcher,url,authorization,body){
  const res=await fetcher(url,{method:body?'POST':'GET',redirect:'error',cache:'no-store',
    headers:{Accept:'application/json',Authorization:authorization,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},
    body:body||undefined,signal:AbortSignal.timeout(20000)})
  if(res.status===429){
    const seconds=Number(res.headers.get('retry-after'))
    await res.body?.cancel().catch(()=>{})
    throw new Refusal('rate',Number.isFinite(seconds)&&seconds>0?Math.min(2147483647,Math.ceil(seconds)):65)
  }
  requireThat(res.status===200,Number.isInteger(res.status)?'http'+res.status:'provider')
  const chunks=[];let n=0
  for await(const block of res.body){n+=block.length;requireThat(n<=8e6,'limit');chunks.push(block)}
  // Large entry IDs must not be silently rounded by JSON.parse.
  return JSON.parse(Buffer.concat(chunks).toString('utf8'),(key,value,ctx)=>
    typeof value==='number'&&!/^(entry)?accountnumber$/i.test(key)&&
    (!Number.isSafeInteger(value)||/amount|balance|debitsum|creditsum/i.test(key))&&ctx?.source?ctx.source:value)
}
// EntryAccountNumber is a posting field. Never choose the account from that
// field or make another request for an identifier returned by the bank.
// Only an exact, directional match of BOTH parties is eligible for reconciliation.
function relation(row,iban,posted,debit){
  const party=details=>{
    const value=lower(details).accountnumber
    return typeof value==='string'?geAccount(value):''
  }
  const own=party(debit?row.senderdetails:row.beneficiarydetails)
  const peer=party(debit?row.beneficiarydetails:row.senderdetails)
  if(!validGe(posted))return 'I'
  if(peer===iban)return 'R'
  if(own===iban)return peer===posted?'P':'O'
  if(validGe(own))return 'X'
  return peer===posted?'C':'N'
}
// Whitelist labels around one complete IBAN. Neither substring presence nor
// a matching sum authorizes an unknown label or a second identifier.
function labelledIban(raw,iban){
  if(raw.length>128)return false
  const [left,right,...more]=raw.split(iban)
  if(right===undefined||more.length)return false
  const labels=part=>part.toLowerCase().replace(/[\s:;.,/=|_()[\]{}№#‐‑–—-]+/gu,'')
  const currency=/^(?:(?:ვალუტა|currency)?(?:ქართულილარი|ლარი|₾|gel){1,2})?$/u
  return currency.test(labels(left).replace(/^(?:iban|ანგარიშისნომერი|ანგარიში)/u,''))&&currency.test(labels(right))
}
// Diagnostic alphabet only. No characters copied from the input, including
// account fragments, bank-specific free text, names, numeric codes or dates.
function annotationCode(value,iban){
  const parts=plain(value).split(iban)
  if(parts.length!==2)return 'AB'
  function kind(part){
    if(!part)return 'E'
    if(/GE\d{2}[A-Z]{2}\d{16}/.test(part))return 'B'
    const tokens=part.slice(0,100).toLowerCase().match(/gel|ლარი|₾|usd|eur|gbp|rub|try|[a-z]+|[ა-ჰ]+|\d+|[.:;/|=,_-]+|./gu)??[]
    let result=''
    for(const token of tokens){
      const code=/^(gel|ლარი|₾)$/.test(token)?'G':/^(usd|eur|gbp|rub|try)$/.test(token)?'F':
        /^\d/.test(token)?'N':/^[a-z]/.test(token)?'L':/^[ა-ჰ]/.test(token)?'K':/^[.:;/|=,_-]/.test(token)?'S':'U'
      if(!result.endsWith(code))result+=code
      if(result.length>=6)break
    }
    return result||'U'
  }
  return 'A'+kind(parts[0])+'X'+kind(parts[1])
}
// Only the summary of a BOG request may use the complete domestic identifier.
// Never infer an account from a suffix, a masked value or an opaque bank ID.
// A supplied bank code or GE checksum must never be discarded.
function summaryAccount(value,iban,postings){
  if(value==null||value==='')return 'missing'
  if(typeof value==='number')return 'numeric'
  if(typeof value!=='string')return 'shape'
  const raw=plain(value)
  if(!raw)return 'missing'
  if(/[*•…]/u.test(raw))return 'masked'
  // AEXGUNU describes categories only. Require an exact full account, an
  // explicit GEL label and the actual numeric GEL code in matched brackets.
  // Never use the diagnostic pattern itself as an account match.
  if(raw.startsWith(iban)){
    const tag=/^(?:gel|ლარი|₾)(?:\((\d+)\)|\[(\d+)\]|\{(\d+)\}|（(\d+)）)$/u.exec(raw.slice(iban.length).toLowerCase())
    if(tag)return tag.slice(1).find(Boolean)==='981'?'':'qualifier'
  }
  const number=raw.replace(/^(?:GEL[.:/_-]?|981[.:/_-])/,'')
    .replace(/(?:[.:/_-]?GEL|[.:/_-]981|\((?:GEL|981)\))$/,'')
  const full=number.replace(/^IBAN:?/,'').replace(/[-‐‑–—]/gu,'')
  if(isIbanShape(full)){
    if(full===iban)return ''
    if(!validGe(full))return 'checksum'
    return postings.has(full)?'posting':'account'
  }
  if(/^(?:BG)?\d{16}$/.test(number)){
    if(iban.slice(4,6)==='BG'&&(number===iban.slice(4)||number===iban.slice(6)))return ''
    return 'domestic'
  }
  if(/^(?:BG)?\d{1,15}$/.test(number)&&number.replace(/^BG/,'').padStart(16,'0')===iban.slice(6))return 'short'
  if(/^(?:BG)?\d+$/.test(number))return 'numeric'
  if(labelledIban(raw,iban))return ''
  if(number.includes(iban))return 'decorated'
  return 'shape'
}
// The requested interval is made of Tbilisi civil days. A bare date (or time
// without offset) already refers to local time. Explicit offsets describe instants.
function bogDay(value){
  if(typeof value!=='string'||value.length>64)return ''
  const match=/^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(Z|[+-](?:[01]\d|2[0-3]):?\d{2})?)?$/.exec(value.trim())
  if(!match)return ''
  const [,day,offset]=match
  const calendar=Date.parse(day)
  if(!Number.isFinite(calendar)||new Date(calendar).toISOString().slice(0,10)!==day)return ''
  if(!offset)return day
  const instant=Date.parse(match[0].replace(' ','T'))
  return Number.isFinite(instant)?new Date(instant+4*3600000).toISOString().slice(0,10):''
}
function periodCode(global,from,to,active,days){
  const sorted=[...active].sort(),first=sorted[0],last=sorted.at(-1)
  const boundary=(value,wanted,edge)=>{
    if(value==null||value==='')return 'U'
    const day=bogDay(value)
    if(!day)return 'F'
    if(day===wanted)return 'M'
    if(day==='0001-01-01')return 'Z'
    const delta=(Date.parse(day)-Date.parse(wanted))/86400000
    if(delta===-1)return 'P'
    if(delta===1)return 'N'
    if(day===edge)return 'T'
    return delta<0?'B':'A'
  }
  const start=bogDay(global.startdate),end=bogDay(global.enddate)
  const transactions=start===from&&end===to?'R':start===first&&end===last?'T':'U'
  const span=(Date.parse(to)-Date.parse(from))/86400000+1
  const coverage=days.size===span?'C':days.has(from)&&days.has(to)?'B':'S'
  return 'D'+boundary(global.periodstartdate,from,first)+boundary(global.periodenddate,to,last)+transactions+coverage
}
function reconcileBog(payload,iban,from,to,rows,kinds,postings){
  const summary=lower(payload)
  const global=lower(summary.globalsummary)
  // Finish independent checks in one pass. Report only fixed categories,
  // never values, account fragments, response text or the request URL.
  const hint=kinds.size===1?[...kinds][0]:'M'
  const failures=[]
  const accountIssue=summaryAccount(global.accountnumber,iban,postings)
  if(accountIssue)failures.push(accountIssue)
  if(!global.currency&&!accountIssue)failures.push('missing')
  else if(!['string','number'].includes(typeof global.currency)||!isGel(global.currency))failures.push('currency')
  // A request ending today can return a statement through the last closed
  // Tbilisi day. Only certify the shorter window if the entire response fits.
  // Do not filter out rows, fill a gap, or mark the requested day as imported.
  const end=bogDay(global.periodenddate)
  const yesterday=new Date(Date.parse(to)-86400000).toISOString().slice(0,10)
  const closed=end===yesterday&&end>=from&&rows.every(r=>r.day<=end)&&
    Array.isArray(summary.dailysummaries)&&summary.dailysummaries.every(d=>bogDay(lower(d).date)<=end)
  if(bogDay(global.periodstartdate)!==from||!(end===to||closed))failures.push('period')
  const atDay=new Map()
  const empty=()=>({credit:0n,debit:0n,count:0})
  const total=empty()
  for(const row of rows){
    if(!atDay.has(row.day))atDay.set(row.day,empty())
    for(const item of [total,atDay.get(row.day)]){
      item[row.amount>0?'credit':'debit']+=BigInt(Math.abs(row.amount))
      item.count++
    }
  }
  const agrees=(r,sum)=>{
    try{
      return BigInt(tetri(r.creditsum))===sum.credit&&BigInt(tetri(r.debitsum))===sum.debit
    }catch{return false}
  }
  if(!agrees(global,total))failures.push('totals')
  const dates=new Set(),active=new Set(atDay.keys())
  function dailyMatches(){
    if(!Array.isArray(summary.dailysummaries))return false
    for(const data of summary.dailysummaries){
      const d=lower(data),day=bogDay(d.date)
      if(!day||day<from||day>to||dates.has(day))return false
      dates.add(day)
      const expected=atDay.get(day)??empty()
      if(d.entrycount!==expected.count||!agrees(d,expected))return false
      atDay.delete(day)
    }
    return atDay.size===0
  }
  if(!dailyMatches())failures.push('daily')
  if(!failures.length&&hint!=='P')failures.push('party')
  if(failures.length){
    // Preserve legacy missing-response codes for a completely absent summary.
    const extra=global.accountnumber&&failures.length>1?'_'+failures.slice(1).map(f=>f[0].toUpperCase()).join(''):''
    const accountHint=accountIssue==='decorated'?'~'+annotationCode(global.accountnumber,iban):''
    const dateHint=failures.includes('period')&&global.accountnumber?'~'+periodCode(global,from,to,active,dates):''
    throw new Refusal('bog_'+failures[0]+'_'+hint+extra+accountHint+dateHint)
  }
  return end
}
// One bank reader process serves every web worker and tab. Never retain identifiers,
// credentials or statement content here. Only keyed digests and expiry times.
export function createStatementLimit(clock=Date.now){
  const until=new Map()
  const remaining=key=>Math.max(0,Math.ceil(((until.get(key)??0)-clock())/1000))
  function block(key,seconds) {
    const now=clock()
    for(const [k,expiry] of until)if(expiry<=now)until.delete(k)
    until.set(key,Math.max(until.get(key)??0,now+seconds*1000))
  }
  function check(key){
    const seconds=remaining(key)
    if(seconds)throw new Refusal('statement_cooldown',seconds)
  }
  return {remaining,block,check}
}
const activeLimit=createStatementLimit()
export async function fetchAccount(req,master,fetcher=fetch,now=new Date(),pace=ms=>wait(ms),limit=activeLimit){

  const {company,bank}=req
  requireThat(/^[a-f0-9-]{36}$/.test(company)&&['TBC','BOG'].includes(bank)&&master.length===32)
  const ctx='unda:v2:'+company+':'+bank
  const stored=req.sealed?open(master,ctx,req.sealed):null
  if(req.newIban!==undefined)requireThat(bank==='BOG'&&stored&&typeof req.newIban==='string','credentials')
  const creds=verified(bank,stored?{...stored,iban:req.newIban??stored.iban}:req.credentials)
  const {iban,id,secret}=creds,tbc=bank==='TBC'
  const account=v=>v?createHmac('sha256',master).update('account:'+company+':'+geAccount(v)).digest('hex'):''
  if(stored)requireThat(!req.storedAccount||req.storedAccount===account(stored.iban),'locked')
  if(req.target)requireThat(req.target===account(iban),'different')
  if(req.existing?.includes(account(iban)))throw new Refusal('duplicate')
  const key='BOG:GEL:'+account(iban)
  if(!tbc)limit.check(key)
  let requested=false
  try{
    return await load()
  }catch(e){
    if(!tbc&&e instanceof Refusal){
      if(e.message.endsWith('_rate'))limit.block(key,e.retry+1)
      if(requested||e.message.endsWith('_rate'))e.retry=Math.max(e.retry,limit.remaining(key))
    }
    throw e
  }
  async function load(){
    const {from,to}=interval(now)
    let coveredThrough=to
    const params=new URLSearchParams({grant_type:'client_credentials',...(tbc?{scope:'bab_accounts'}:{client_id:id,client_secret:secret})})
    const token=await readJson(fetcher,tbc?TBC+'/oauth/token':AUTH,'Basic '+Buffer.from(id+':'+secret).toString('base64'),params)
    requireThat(typeof token.access_token==='string'&&/^[!-~]{1,32768}$/.test(token.access_token)&&
      (!token.token_type||String(token.token_type).toLowerCase()==='bearer'),'auth_token')
    if(tbc)requireThat(token.scope?.trim()==='bab_accounts','scope')
    const get=path=>readJson(fetcher,(tbc?TBC:BOG)+path,'Bearer '+token.access_token)
    const rows=[],seen=new Set()
    function add(rawId,date,amount,authorized,memo,partner,other,kind,foreign){
      requireThat(validId(rawId)&&typeof date==='string'&&amount!==0&&Number.isSafeInteger(amount))
      const day=date.slice(0,10),ref=hash(bank+':'+iban+':'+String(rawId))
      requireThat(day>=from&&day<=to&&/^\d{4}-\d\d-\d\d$/.test(day)&&new Date(day).toISOString().slice(0,10)===day&&!seen.has(ref),'incomplete')
      seen.add(ref)
      const row={ref,day,amount,authorized,memo:mask(memo),partner:mask(partner),other:account(other),kind:Number.isInteger(kind)?kind:null,foreign:!!foreign}
      rows.push({...row,fp:hash(JSON.stringify(row))})
    }
    if(tbc){
      let total
      for(let page=0;page<40;page++){
        const params=new URLSearchParams({AccountNumber:iban,AccountCurrencyCode:'GEL',PeriodFrom:from+'T00:00:00',PeriodTo:to+'T23:59:59',PageIndex:String(page),PageSize:'700'})
        const data=await get('/bab/v1/accounts/movements?'+params)
        if(page===0)total=data.total
        requireThat(Number.isInteger(total)&&total>=0&&total<=20000&&total===data.total&&Array.isArray(data.transactions),'incomplete')
        for(const r of data.transactions){
          requireThat(r.currency==='GEL'&&(!r.customerAccountInfo?.accountIban||clean(r.customerAccountInfo.accountIban)===iban)&&
            typeof r.isDebit==='boolean'&&[0,1,2].includes(r.statusCode),'account')
          const amount=tetri(r.amount);requireThat(amount>0)
          const p=r.partnerAccountInfo,other=p?.accountIban
          add(r.movementId,r.date,(r.isDebit?-1:1)*amount,r.statusCode===0,r.purpose||r.additionalDescription,p?.partnerName,
            other,r.transactionType,other&&/^[A-Z]{2}\d\d/.test(other)&&!other.startsWith('GE'))
        }
        if(rows.length===total)break
        requireThat(data.transactions.length>0&&rows.length<total&&page<39,'incomplete')
      }
    }else{
      const root='/v2/statement/'+iban+'/GEL/'
      const kinds=new Set(),postings=new Set()
      // Reserve synchronously after auth. Pagination uses a separate endpoint and
      // continues within this one reservation, even for multi-page statements.
      limit.check(key)
      limit.block(key,65)
      requested=true
      let result=lower(await get(root+from+'/'+to)),page=1
      const total=result.totalcount,statement=result.id
      requireThat(Number.isInteger(total)&&total>=0&&total<=20000,'incomplete')
      for(;;){
        if(total===0&&result.records==null)result.records=[]
        requireThat(result.totalcount===total&&Array.isArray(result.records)&&
          (result.count==null||result.count===result.records.length),'incomplete')
        for(const record of result.records){
          const r=lower(record)
          const posted=checkBogEntry(r,iban)
          const debit=tetri(r.entryamountdebit??0),credit=tetri(r.entryamountcredit??0)
          requireThat(debit>=0&&credit>=0&&((debit>0)!==(credit>0)))
          if(posted!==iban){
            kinds.add(relation(r,iban,posted,debit))
            postings.add(posted)
          }
          const p=lower(debit?r.beneficiarydetails:r.senderdetails),other=p.accountnumber
          add(r.entryid,bogDay(r.entrydate),credit-debit,true,r.entrycomment||r.documentnomination||r.documentinformation,p.name,
             other,null,(other&&/^[A-Z]{2}\d\d/.test(other)&&!other.startsWith('GE'))||
             [r.documentsourcecurrency,r.documentdestinationcurrency].some(c=>c&&c!=='GEL'))
        }
        if(rows.length===total)break
        requireThat(rows.length<total&&result.records.length>0&&/^\d+$/.test(String(statement))&&page<25,'incomplete')
        await pace(275)
        result=lower(await get(root+statement+'/'+(++page)))
      }
      if(kinds.size){
        // The summary endpoint has its own quota. One lookup for the entire
        // requested period, after all pages have passed the normal checks.
        await pace(275)
        limit.block(key,65)
        const summary=await get('/v2/statement/summary/'+iban+'/GEL/'+from+'/'+to)
        coveredThrough=reconcileBog(summary,iban,from,to,rows,kinds,postings)
      }
    }
    const balance=await get(tbc?'/bab/v1/accounts/'+iban+'/balances/GEL':'/accounts/'+iban+'/GEL')
    if(tbc)requireThat(balance.currency==='GEL','account')
    let available
    try{available=tetri(lower(balance).availablebalance)}catch{throw new Refusal('balance_format')}
    return {sealed:stored&&req.newIban===undefined?req.sealed:seal(master,ctx,creds),account:account(iban),tail:iban.slice(-4),
      available,from,to:coveredThrough,...(coveredThrough!==to?{requestedTo:to}:{}),rows}
  }
}
