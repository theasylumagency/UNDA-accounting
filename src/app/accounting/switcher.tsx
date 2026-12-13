'use client'
import {useEffect} from 'react'
export function Switcher({company,active}:{company:string;active:'social'|'accounting'}){
 useEffect(()=>{
  void fetch('/accounting/action',{method:'POST',mode:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-UNDA':'accounting'},body:JSON.stringify({company,op:active})}).catch(()=>{})
 },[company,active])
 return <div className="unda-switch" role="group" aria-label="UNDA სერვისები">
  <a href="/cabinet" aria-current={active==='social'?'page':undefined}>Social</a>
  <a href="/accounting" aria-current={active==='accounting'?'page':undefined}>ბუღალტერია</a>
 </div>
}
