import {authenticateAccountRequest} from '../../_server/auth'
import {getDatabasePool} from '../../_server/database'
import {action,LedgerError} from '../../../lib/accounting/store'
export const runtime='nodejs'
const respond=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export async function POST(request:Request){
 try{
  if(request.headers.get('content-type')!=='application/json'||request.headers.get('x-unda')!=='accounting')return respond({},403)
  const auth=await authenticateAccountRequest(request)
  if(auth.error)return respond({},auth.error.status)
  const raw=await request.text()
  if(raw.length>16000)return respond({},413)
  const body=JSON.parse(raw)
  if(!body||typeof body!=='object'||Array.isArray(body))return respond({},400)
  return respond(await action(getDatabasePool(),auth.session.user,body))
 }catch(e){
  if(e instanceof LedgerError)return respond({failure:e.message},e.message==='access'?403:409)
  return respond({failure:'service'},503)
 }
}
