import {cookies} from 'next/headers'
import {redirect,notFound} from 'next/navigation'
import {currentSession} from '../_server/auth'
import {getDatabasePool} from '../_server/database'
import {grants} from '../../lib/accounting/store'
import {CabinetShell} from '../cabinet/theme'
import {SignOutButton,SessionRefresh} from '../account/account-controls'
import {Switcher} from './switcher'
import {Desk} from './desk'
import '../cabinet/palette.css'
import './book.css'
export const metadata={title:'ბუღალტერია · UNDA',robots:{index:false,follow:false}}
export const dynamic='force-dynamic'
export default async function Accounting({searchParams}:{searchParams:Promise<{company?:string}>}){
 const s=await currentSession()
 if(!s?.user.emailVerified)redirect('/login?next=%2Faccounting')
 const options=await grants(getDatabasePool(),s.user)
 const {company}=await searchParams
 const g=company?options.find(x=>x.company===company):options[0]
 if(!g)notFound()
 const mode=(await cookies()).get('unda-theme')?.value
 return <CabinetShell initial={mode==='light'||mode==='dark'?mode:'auto'} header={<><Switcher company={g.company} active="accounting"/><a className="cab-profile" href="/account">{s.user.name||'ანგარიში'}</a><SignOutButton/></>}>
  <SessionRefresh/>
  <Desk key={g.company} company={g.company} companies={options.map(o=>({id:o.company,name:o.title}))}/>
 </CabinetShell>
}
