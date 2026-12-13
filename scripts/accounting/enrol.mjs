// Bind the pre-existing verified pilot identity to the first company, once.
// No address, personal data or bank information is seeded.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {Client} from 'pg'
export async function bind(db,digest) {
 if(!/^[a-f0-9]{64}$/.test(digest))throw Error('owner')
 const matches=await db.query(`SELECT id,email FROM auth_user WHERE "emailVerified" IS TRUE
   AND encode(sha256(convert_to(id,'UTF8') || decode('00','hex') || convert_to(lower(btrim(email)),'UTF8')),'hex')=$1`,[digest])
 if(matches.rows.length!==1)throw Error('identity')
 const user=matches.rows[0]
 if(createHash('sha256').update(user.id+'\0'+user.email.trim().toLowerCase()).digest('hex')!==digest)throw Error('identity')
 await db.query("SELECT pg_advisory_xact_lock(hashtextextended('unda-ledger-initial-owner',2))")
 const prior=await db.query('SELECT user_id,enabled,role,verified_identity FROM ledger_members')
 if(prior.rows.length){
  if(!prior.rows.some(r=>r.user_id===user.id&&r.enabled&&r.role==='owner'&&r.verified_identity===digest))throw Error('member')
  return
 }
 const company=(await db.query('INSERT INTO ledger_companies DEFAULT VALUES RETURNING id')).rows[0].id
 await db.query("INSERT INTO ledger_members(company_id,user_id,role,verified_identity) VALUES($1,$2,'owner',$3)",[company,user.id,digest])
 await db.query("INSERT INTO ledger_audit(company_id,actor,event) VALUES($1,$2,'enrol')",[company,user.id])
}
if(process.argv[2]==='--apply'){
 const db=new Client({connectionString:process.env.DATABASE_URL})
 try{
  const id=readFileSync(0,'utf8').trim()
  await db.connect()
  await db.query('BEGIN')
  await bind(db,id)
  await db.query('COMMIT')
  console.log('UNDA_ACCOUNTING_IDENTITY_OK')
 }catch{
  await db.query('ROLLBACK').catch(()=>{})
  console.error('UNDA_ACCOUNTING_CHECK_PRIOR_OWNER')
  process.exitCode=1
 }finally{await db.end()}
}
