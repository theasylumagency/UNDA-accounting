import {request} from 'node:http'
import {createHash,randomUUID} from 'node:crypto'
import type {Pool,PoolClient} from 'pg'
import {analyse,respond,type Note,type Row,type Account,type Dashboard,type Bank} from './ledger'

type User={id:string;email:string;emailVerified:boolean}
type DB=Pool|PoolClient
type Grant={company:string;title:string;role:Dashboard['role'];last:'accounting'|'social'|null}
export class LedgerError extends Error{}
function check(b:unknown,code='invalid'):asserts b { if(!b)throw new LedgerError(code) }
export const identity=(user:User)=>createHash('sha256').update(user.id+'\0'+user.email.trim().toLowerCase()).digest('hex')
export async function grants(db:DB,user:User){
 if(!user.emailVerified)return []
 return (await db.query<Grant>(`SELECT m.company_id::text company,c.title,m.role,p.last_service AS last
 FROM ledger_members m JOIN ledger_companies c ON c.id=m.company_id
 JOIN auth_user u ON u.id=m.user_id LEFT JOIN app_preferences p ON p.user_id=m.user_id
 WHERE m.user_id=$1 AND m.enabled AND m.verified_identity=$2 AND u."emailVerified" IS TRUE AND lower(u.email)=lower($3)
 ORDER BY (m.company_id=p.company_id) DESC NULLS LAST,c.created_at,c.id`,[user.id,identity(user),user.email])).rows
}
export async function optionalAccess(db:DB,user:User){
 try{return await grants(db,user)}catch{return []}
}
const today=()=>new Date(Date.now()+14400000).toISOString().slice(0,10)
export async function loadBook(db:DB,g:Grant){
 const id=[g.company]
 const accounts=(await db.query<Account>(`SELECT connection_id::text AS connection,bank,account_hash AS account,tail,available::float8 AS available,
  sealed IS NOT NULL AS connected, to_char(synced_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at,
  date_from::text AS "from",date_to::text AS "to",error_code AS error,
  to_char(retry_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS retry FROM ledger_connections WHERE company_id=$1 ORDER BY bank DESC,tail,connection_id`,id)).rows
 const rows=(await db.query<Row>(`SELECT connection_id::text AS connection,bank,ref,booked::text AS day,amount::float8 AS amount,authorized,memo,partner,other_hash AS other,kind,
  foreign_hint AS "foreign",fingerprint AS fp FROM ledger_rows WHERE company_id=$1 AND present ORDER BY booked DESC,bank,ref`,id)).rows
 const notes=(await db.query<Note>(`SELECT id::text,case_key AS key, fingerprint AS fp,answer,response,decision,
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at FROM ledger_notes WHERE company_id=$1 ORDER BY id::bigint`,id)).rows
 const day=today()
 const book=analyse(rows,accounts,notes,day,v=>createHash('sha256').update(v).digest('hex'))
 const view:Dashboard={company:g.company,title:g.title,role:g.role,today:day,
   accounts:accounts.map(({connection,bank,connected,available,tail,at,from,to,error,retry})=>({connection,bank,connected,available,tail,at,from,to,error,retry})),
   ...book}
 return {view,rows}
}
type Snapshot={sealed:string;account:string;tail:string;available:number;from:string;to:string;requestedTo?:string;rows:Row[]}
type Failure={error:string;retry:number}
async function read(input:object):Promise<Snapshot|Failure>{
 return new Promise((resolve)=>{
  const fail=()=>resolve({error:'network',retry:65})
  const req=request({socketPath:'/run/unda-bank-v2.sock',method:'POST',path:'/read',agent:false,signal:AbortSignal.timeout(115000)},res=>{
   const parts:Buffer[]=[];let n=0
   res.on('error',fail)
   res.on('data',(b:Buffer)=>{n+=b.length;if(n>36000000)res.destroy(Error());else parts.push(b)})
   res.on('end',()=>{try{if(res.statusCode===200&&res.complete)return resolve(JSON.parse(Buffer.concat(parts).toString()))}catch{}fail()})
  })
  req.on('error',fail);req.end(JSON.stringify(input))
 })
}
async function writeSnapshot(db:PoolClient,c:string,bank:Bank,connection:string,data:Snapshot){
 const day=today()
 const previous=new Date(Date.parse(day)-86400000).toISOString().slice(0,10)
 const closed=bank==='BOG'&&data.requestedTo===day&&data.to===previous
 check((data.to===day&&data.requestedTo===undefined)||closed,'incomplete')
 check(Array.isArray(data.rows)&&data.rows.length<=20000&&Number.isSafeInteger(data.available)&&
   /^\d{4}-\d{2}-\d{2}$/.test(data.from)&&data.from<=data.to&&
   data.rows.every(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.day)&&r.day>=data.from&&r.day<=data.to),'incomplete')
 await db.query(`INSERT INTO ledger_connections (company_id,bank,account_hash,tail,sealed,available,synced_at,date_from,date_to,connection_id,retry_at)
  VALUES ($1,$2,$3,$4,$5,$6,now(),$7,$8,$10,clock_timestamp()+$9::int*interval '1 second') ON CONFLICT(company_id,bank,connection_id)
  DO UPDATE SET sealed=excluded.sealed,available=excluded.available,synced_at=clock_timestamp(),date_from=excluded.date_from,
  date_to=excluded.date_to,error_code=NULL,retry_at=excluded.retry_at`,[c,bank,data.account,data.tail,data.sealed,data.available,data.from,data.to,bank==='BOG'?65:15,connection])
 await db.query('UPDATE ledger_rows SET present=false WHERE company_id=$1 AND bank=$2 AND booked BETWEEN $3 AND $4 AND connection_id=$5',[c,bank,data.from,data.to,connection])
 for(let start=0;start<data.rows.length;start+=500){
  const batch=data.rows.slice(start,start+500)
  const result=await db.query(`INSERT INTO ledger_rows (company_id,bank,connection_id,ref,booked,amount,authorized,memo,partner,other_hash,kind,foreign_hint,fingerprint)
   SELECT $1,$2,$4,ref,day,amount,authorized,memo,partner,other,kind,"foreign",fp FROM jsonb_to_recordset($3::jsonb)
    AS t(ref text,day date,amount bigint,authorized boolean,memo text,partner text,other text,kind int,"foreign" boolean,fp text)
   ON CONFLICT(company_id,bank,ref) DO UPDATE SET booked=excluded.booked,amount=excluded.amount,authorized=excluded.authorized,
   memo=excluded.memo,partner=excluded.partner,other_hash=excluded.other_hash,kind=excluded.kind,
   foreign_hint=excluded.foreign_hint,fingerprint=excluded.fingerprint,present=true
   WHERE ledger_rows.connection_id=excluded.connection_id AND (NOT $5::boolean OR ledger_rows.booked BETWEEN $6::date AND $7::date)
   RETURNING 1`,[c,bank,JSON.stringify(batch),connection,closed,data.from,data.to])
  check(result.rows.length===batch.length,'incomplete')
 }
}
export async function action(pool:Pool,user:User,input:Record<string,unknown>,reader=read){
 const {company:c,op,bank}=input
 check(typeof c==='string'&&typeof op==='string')
 const db=await pool.connect()
 try{
  await db.query('BEGIN')
  const g=(await grants(db,user)).find(x=>x.company===c)
  check(g,'access')
  if(op==='session'){await db.query('COMMIT');return {}}
  if(op==='social'||op==='accounting'){
   await db.query(`INSERT INTO app_preferences(user_id,last_service,company_id) VALUES($1,$2,$3)
     ON CONFLICT(user_id) DO UPDATE SET last_service=excluded.last_service,company_id=excluded.company_id`,[user.id,op,c])
   await db.query('COMMIT');return {}
  }
  if(op==='view'){
   const {view}=await loadBook(db,g)
   await db.query('COMMIT');return {view}
  }
  check((await db.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1,927)) AS ok',[c])).rows[0].ok,'busy')
  let failure='',retryAfter=0
  let linkId:string|null=null
  if(op==='reply'){
   const {view,rows}=await loadBook(db,g)
   const key=input.key
   check(typeof key==='string'&&typeof input.answer==='string'&&input.answer.trim()&&input.answer.length<=1200)
   const source=rows.find(x=>x.ref===key.slice(5))
   const subject=view.cases.find(x=>x.key===key)??(key.startsWith('type:')&&source?.authorized&&view.entries.find(x=>x.ref===source.ref)?.category!=='transfer'?
     {key,ref:source.ref,kind:'type' as const,fp:source.fp,history:[],day:source.day,state:'ask' as const,evidence:[],question:'',subject:'',reason:''}:null)
   check(subject&&subject.fp===input.fp&&(subject.history.at(-1)?.id??'')===input.last,'changed')
   const row=rows.find(x=>x.ref===subject.ref)
   check(row,'changed')
   const result=respond(subject,row,input.answer,typeof input.choice==='string'?input.choice:'',input.remember===true)
   await db.query(`INSERT INTO ledger_notes(company_id,case_key,fingerprint,author,answer,response,decision)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,[c,key,subject.fp,user.id,input.answer.trim(),result.response,JSON.stringify(result.decision)])
  }else if(op==='company'){
   check(g.role==='owner'&&typeof input.title==='string'&&input.title.trim().length>0&&input.title.length<=100)
   g.title=input.title.trim()
   await db.query('UPDATE ledger_companies SET title=$2 WHERE id=$1',[c,g.title])
  }else{
   check(g.role==='owner'&&(bank==='TBC'||bank==='BOG')&&['connect','sync','disconnect'].includes(op))
   const links=(await db.query<{id:string;sealed:string|null;account_hash:string;wait:number}>(`
     SELECT connection_id::text id,sealed,account_hash,GREATEST(0,ceil(extract(epoch FROM retry_at-clock_timestamp())))::float8 AS wait
     FROM ledger_connections WHERE company_id=$1 AND bank=$2 FOR UPDATE`,[c,bank])).rows
   const old=links.find(x=>x.id===input.connection)
   // A stale browser must never pick one of several accounts implicitly.
   check(old||(op==='connect'&&input.connection==null),'choose_account')
   linkId=old?.id??randomUUID()
   if(op==='disconnect'){
    check(old?.sealed&&input.confirm===true)
    await db.query('UPDATE ledger_connections SET sealed=NULL,available=NULL,error_code=NULL,retry_at=NULL WHERE company_id=$1 AND bank=$2 AND connection_id=$3',[c,bank,linkId])
   }else{
    if(op==='sync')check(old?.sealed,'credentials')
    const source=links.find(x=>x.id===input.reuse)
    const reuse=input.reuse!=null
    if(reuse)check(op==='connect'&&!old&&bank==='BOG'&&source?.sealed,'credentials')
    if(op==='connect')check((reuse?[input.iban]:[input.id,input.secret,input.iban]).every(v=>typeof v==='string'&&v.length>0&&v.length<=2048),'credentials')
    if(old?.wait){
     const {view}=await loadBook(db,g)
     await db.query('COMMIT')
     return {view,failure:'cooldown',retryAfter:old.wait}
    }
    const secrets=op==='sync'?{sealed:old!.sealed,storedAccount:old!.account_hash}:
      reuse?{sealed:source!.sealed,storedAccount:source!.account_hash,newIban:input.iban}:
      {credentials:{id:input.id,secret:input.secret,iban:input.iban}}
    const snapshot=await reader({company:c,bank,...secrets,target:old?.account_hash,existing:links.filter(x=>x.id!==linkId).map(x=>x.account_hash)})
    check((await grants(db,user)).some(x=>x.company===c&&x.role==='owner'),'access')
    if('error' in snapshot){
     failure=snapshot.error
     retryAfter=Number.isSafeInteger(snapshot.retry)&&snapshot.retry>0?snapshot.retry:0
     if(old&&op==='sync')await db.query("UPDATE ledger_connections SET error_code=$3,retry_at=clock_timestamp()+$4::bigint*interval '1 second' WHERE company_id=$1 AND bank=$2 AND connection_id=$5",[c,bank,failure,Math.max(snapshot.retry||0,bank==='BOG'?65:15),linkId])
    }else{
     check(!old||old.account_hash===snapshot.account,'different')
     check(!links.some(x=>x.id!==linkId&&x.account_hash===snapshot.account),'duplicate')
     await writeSnapshot(db,c,bank,linkId,snapshot)
    }
   }
  }
  await db.query('INSERT INTO ledger_audit(company_id,actor,event,bank,connection_id) VALUES($1,$2,$3,$4,$5)',[c,user.id,failure?'failed':op,bank==='TBC'||bank==='BOG'?bank:null,linkId])
  const {view}=await loadBook(db,g)
  await db.query('COMMIT')
  return {view,failure,retryAfter}
 }catch(e){await db.query('ROLLBACK');throw e}finally{db.release()}
}
