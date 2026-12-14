import test from 'node:test'
import {bind} from '../scripts/accounting/enrol.mjs'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {identity,grants,action} from '../src/lib/accounting/store'
import type {Pool} from 'pg'

test('Postgres: membership, isolation, atomic imports, refresh, replies, revoke',async()=>{
 const mod=process.env.UNDA_TEST_PGLITE||'@electric-sql/pglite'
 const {PGlite}=await import(mod)
 const db=new PGlite()
 try{
 await db.exec('CREATE TABLE auth_user(id text PRIMARY KEY, email text, "emailVerified" boolean);')
 await db.exec(await readFile('db/migrations/0025_accounting.sql','utf8'))
 await db.exec(await readFile('db/migrations/0026_ledger_accounts.sql','utf8'))
 const user={id:'owner-1',email:'owner@example.test',emailVerified:true},other={...user,id:'other',email:'other@example.test'}
 for(const u of [user,other])await db.query('INSERT INTO auth_user VALUES ($1,$2,true)',[u.id,u.email])
 await db.query('BEGIN')
 await bind(db,identity(user))
 await bind(db,identity(user))
 await db.query('COMMIT')
 const company=(await db.query('SELECT id FROM ledger_companies')).rows[0].id
 const all=await db.query('SELECT user_id FROM ledger_members')
 assert.equal(all.rows.length,1)
 assert.equal(all.rows[0].user_id,user.id)
 await assert.rejects(bind(db,identity(other)),/member/)
 const client={query:db.query.bind(db),release(){}}
 const pool={query:client.query,connect:async()=>client} as unknown as Pool
 assert.equal((await grants(pool,user)).length,1)
 assert.equal((await grants(pool,other)).length,0)
 assert.equal((await grants(pool,{...user,email:'new@example.test'})).length,0)
 assert.equal((await grants(pool,{...user,emailVerified:false})).length,0)
 await assert.rejects(action(pool,other,{op:'view',company}),/access/)
 const day=new Date(Date.now()+14400000).toISOString().slice(0,10)
 const snapshot={account:'abc',sealed:'opaque-marker',tail:'0000',available:23400,from:day,to:day,rows:[{connection:'unused',ref:'1',fp:'abc',memo:'vendor',partner:'vendor',amount:-45,authorized:true,bank:'TBC' as const,kind:30,day,other:'',foreign:false}]}
 const inp={company,op:'connect',bank:'TBC',iban:'test',id:'fixture',secret:'fixture'}
 const capture=async()=>snapshot
 assert.deepEqual((await action(pool,user,{op:'view',company})).view?.accounts,[])
 await action(pool,user,{op:'accounting',company})
 assert.equal((await grants(pool,user))[0]?.last,'accounting')
 const limited=await action(pool,user,{...inp,bank:'BOG'},async()=>({error:'statement_rate',retry:118}))
 assert.equal(limited.retryAfter,118)
 assert.equal(limited.view?.accounts.length,0)
 assert.equal((await db.query('SELECT count(*)::int n FROM ledger_connections')).rows[0].n,0)
 const first=(await action(pool,user,inp,capture)).view!
 assert.equal(first.entries.length,1)
 assert.ok(!JSON.stringify(first).includes('opaque-marker'))
 const connection=first.accounts[0]!.connection
 const paused=await action(pool,user,{company,op:'sync',bank:'TBC',connection},async()=>{throw Error('must not call bank')})
 assert.equal(paused.failure,'cooldown')
 assert.ok((paused.retryAfter??0)>0)
 const c=first.cases[0]!
 const msg={op:'reply',company,key:c.key,last:'',fp:c.fp,answer:'ოფისის ქირა',remember:true}
 const second=(await action(pool,user,msg)).view!
 assert.equal(second.entries[0]?.category,'expense')
 await assert.rejects(action(pool,user,msg),/changed/)
 const reset=async()=>{await db.exec("UPDATE ledger_connections SET retry_at=null")}
 await reset()
 const duplicate=await action(pool,user,{bank:'TBC',op:'sync',company,connection},capture)
 assert.equal(duplicate.view?.entries.length,1)
 assert.equal(duplicate.view?.cases[0]?.history.length,1)
 await reset()
 await assert.rejects(action(pool,user,{...inp,connection},async()=>({...snapshot,account:'new'})),/different/)
 await assert.rejects(action(pool,user,{...inp,connection},async()=>({...snapshot,rows:[...snapshot.rows,...snapshot.rows]})))
 const fail=await action(pool,user,{bank:'TBC',op:'sync',company,connection},async()=>({error:'rate',retry:75}))
 assert.equal(fail.view?.entries.length,1)
 assert.equal(fail.view?.accounts[0]?.available,23400)
 assert.equal(fail.failure,'rate')
 const gone=await action(pool,user,{op:'disconnect',company,connection,bank:'TBC',confirm:true})
 assert.equal(gone.view?.accounts[0]?.connected,false)
 assert.equal((await db.query('SELECT sealed FROM ledger_connections')).rows[0].sealed,null)
 const bog={...inp,bank:'BOG'}
 const add=(id:string)=>({...snapshot,tail:'001'+id,account:'unique'+id,sealed:'protected'+id,rows:[{...snapshot.rows[0]!,ref:'bog'+id,bank:'BOG' as const}]})
 const a=(await action(pool,user,bog,async()=>add('1'))).view!.accounts.find(x=>x.bank==='BOG')!
 const res=await action(pool,user,{company,op:'connect',bank:'BOG',iban:'second',reuse:a.connection},async data=>{
   assert.equal((data as {sealed:string}).sealed,'protected1')
   return add('2')
 })
 assert.equal(res.view!.accounts.length,3)
 assert.ok(!JSON.stringify(res.view).includes('protected'))
 assert.ok(!JSON.stringify(res.view).includes('unique1'))
 assert.equal(res.view!.entries.length,3)
 const b=res.view!.accounts.find(x=>x.tail==='0012')!
 await assert.rejects(action(pool,user,bog,async()=>add('2')),/duplicate/)
 await assert.rejects(action(pool,user,{...bog,reuse:connection},async()=>add('3')),/credentials/)
 await assert.rejects(action(pool,user,{op:'disconnect',bank:'BOG',company,confirm:true}),/choose_account/)
 await reset()
 const refresh=await action(pool,user,{company,op:'sync',bank:'BOG',connection:b.connection},async()=>({...add('2'),rows:[]}))
 assert.deepEqual(refresh.view!.entries.map(e=>e.ref).sort(),['1','bog1'])
 assert.equal(refresh.view!.entries.find(e=>e.ref==='bog1')!.connection,a.connection)
 // A closed statement must not delete or move an already imported current-day row.
 const previous=new Date(Date.parse(day)-86400000).toISOString().slice(0,10)
 const closed={...add('1'),from:previous,to:previous,requestedTo:day,
   rows:[{...add('1').rows[0]!,ref:'prior',day:previous}]}
 const sync={company,op:'sync',bank:'BOG',connection:a.connection}
 await reset()
 await assert.rejects(action(pool,user,sync,async()=>({...closed,requestedTo:previous})),/incomplete/)
 await assert.rejects(action(pool,user,sync,async()=>({...closed,rows:add('1').rows})),/incomplete/)
 await assert.rejects(action(pool,user,sync,async()=>({...closed,rows:[{...closed.rows[0]!,ref:'bog1'}]})),/incomplete/)
 await assert.rejects(action(pool,user,{...inp,connection},async()=>({...closed,account:snapshot.account})),/incomplete/)
 const covered=(await action(pool,user,sync,async()=>closed)).view!
 assert.equal(covered.accounts.find(x=>x.connection===a.connection)?.to,previous)
 assert.equal(covered.entries.find(x=>x.ref==='bog1')?.day,day)
 assert.equal(covered.entries.find(x=>x.ref==='prior')?.day,previous)
 await reset()
 const updated=(await action(pool,user,sync,async()=>({...add('1'),from:previous,rows:[...closed.rows,...add('1').rows]}))).view!
 assert.equal(updated.accounts.find(x=>x.connection===a.connection)?.to,day)
 assert.deepEqual(updated.entries.map(x=>x.ref).sort(),['1','bog1','prior'])
 const disconnected=await action(pool,user,{op:'disconnect',bank:'BOG',company,connection:a.connection,confirm:true})
 assert.deepEqual(disconnected.view!.accounts.filter(x=>x.connected).map(x=>x.connection),[b.connection])
 await db.exec('UPDATE ledger_members SET enabled=false')
 await assert.rejects(action(pool,user,{op:'view',company}),/access/)
 }finally{await db.close()}
})

test('The upgrade keeps existing envelopes and ledger rows and supports preflight rollback',async()=>{
 const {PGlite}=await import(process.env.UNDA_TEST_PGLITE||'@electric-sql/pglite')
 const db=new PGlite()
 try{
  await db.exec('CREATE TABLE auth_user(id text PRIMARY KEY); CREATE TABLE schema_migrations(name text PRIMARY KEY);')
  await db.exec(await readFile('db/migrations/0025_accounting.sql','utf8'))
  await db.exec(`INSERT INTO ledger_companies DEFAULT VALUES;
   INSERT INTO ledger_connections(company_id,bank,account_hash,tail,sealed,date_from,date_to) SELECT id,'TBC','test','0123','opaque',current_date,current_date FROM ledger_companies;
   INSERT INTO ledger_rows(company_id,bank,ref,booked,amount,authorized,memo,partner,other_hash,foreign_hint,fingerprint)
    SELECT id,'TBC','old',current_date,-1,true,'','','',false,'same' FROM ledger_companies`)
  const upgrade=await readFile('db/migrations/0026_ledger_accounts.sql','utf8')
  for(let n=0;n<2;n++){
   await db.exec(upgrade)
   assert.deepEqual((await db.query('SELECT ref,sealed FROM ledger_rows JOIN ledger_connections USING(company_id,bank,connection_id)')).rows,[{ref:'old',sealed:'opaque'}])
   await db.exec(await readFile('scripts/accounting/rollback-0026.sql','utf8'))
  }
 }finally{await db.close()}
})
