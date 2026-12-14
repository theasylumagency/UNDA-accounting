'use client'
import {useRouter} from 'next/navigation'
import {useEffect,useState,useRef} from 'react'
import {categories,states,gel,names,formatMonth,monthShift,type Bank,type Case,type Dashboard,type Entry} from '../../lib/accounting/ledger'
import {amount,salary} from '../../lib/accounting/money'
import {Chat,LinkBank,Refresh,type Run} from './dialog'
const errors:Record<string,string>={
 statement_cooldown:'ამ ანგარიშზე ამონაწერი ცოტა ხნის წინ მოითხოვე. ბანკში განმეორებითი მოთხოვნა არ გაგზავნილა.',
 duplicate:'ეს ანგარიში უკვე დამატებულია. განახლება ან ხელახლა დაკავშირება მის ბარათზე შეგიძლია.',
 choose_account:'ანგარიშის მონაცემები განახლდა. გადატვირთე გვერდი და აირჩიე კონკრეტული ანგარიში.',
 iban_bank:'IBAN სხვა ბანკს ეკუთვნის. შეამოწმე ბანკის არჩევანი.',
 iban_checksum:'IBAN-ის საკონტროლო ციფრები არ ემთხვევა. თავიდან დააკოპირე სრული ნომერი.',
 statement_iban:'გატარების ნომერი მითითებულ IBAN-ს არ დაემთხვა. განაახლე ამონაწერი შესადარებლად. (BG-01)',
 statement_currency:'ამონაწერის ვალუტა ლარს არ ემთხვევა. ოპერაციები არ ჩატვირთულა. (BG-02)',
 statement_missing:'ამონაწერის ჩანაწერს ანგარიშის ნომერი აკლია. იმპორტი შეჩერდა. (BG-03)',
 statement_masked:'ბანკმა დაფარული ნომერი დააბრუნა. სრული IBAN ვერ შევადარე. (BG-04)',
 statement_local:'ამონაწერში IBAN-ის ნაცვლად შიდა ნომერია. იმპორტი შეჩერდა. (BG-05)',
 statement_shape:'ამონაწერში ანგარიშის ნომრის ფორმატი ვერ ამოვიცანი. იმპორტი შეჩერდა. (BG-06)',
 auth_token:'ბანკმა მოქმედი ავტორიზაციის ტოკენი არ დააბრუნა.',
 balance_format:'ამონაწერი მიღებულია. ბანკის პასუხში ნაშთი ვერ წავიკითხე.',
 credentials:'შეამოწმე ID და გასაღები.',iban:'შეამოწმე IBAN და არჩეული ბანკი.',permission:'ბანკმა მოთხოვნა არ მიიღო. გადაამოწმე IBAN, ბიზნეს API-ის წვდომა და გასაღები.',
 different:'ანგარიშის შეცვლა არ შეიძლება გასაღების განახლებისას. გამოიყენე იგივე IBAN.',
 rate:'ბანკის მოთხოვნების ლიმიტი ამოიწურა. ცოტა ხანში სცადე.',scope:'ბანკმა მხოლოდ წაკითხვის უფლება ვერ დაადასტურა.',
 changed:'მონაცემები შეიცვალა. განაახლე გვერდი და გადაამოწმე საკითხი.',busy:'მიმდინარეობს განახლება. ცოტა ხანში სცადე.',
 incomplete:'ამონაწერი არასრულია. წინა მონაცემები შენარჩუნდა.',cooldown:'განახლება ცოტა ხნის წინ უკვე სცადე. გაიმეორე მოგვიანებით.',
 network:'ბანკთან კავშირი ვერ მოხერხდა. შეამოწმე სერვისის მდგომარეობა.',format:'ბანკის პასუხი ვერ დამუშავდა. მონაცემები არ შეცვლილა.',
 account:'ამონაწერის ანგარიში ან ვალუტა არ ემთხვევა.',locked:'შენახული გასაღები ვერ გაიხსნა. დაუკავშირდი ადმინისტრატორს.'
}
const summaryIssue:Record<string,[string,string]>={
 account:['11','შეჯამებაში სხვა სრული IBAN აღმოჩნდა. სთხოვე ბანკს, გადაამოწმოს, რომელი ანგარიში ბრუნდება ველში GlobalSummary.AccountNumber.'],
 missing:['12','ბანკის შეჯამებაში ანგარიშის ნომერი ან ვალუტა არ ჩანს.'],
 currency:['13','ბანკის შეჯამებაში ვალუტა ლარს არ ემთხვევა.'],
 period:['14','ბანკის შეჯამების პერიოდი ვერ დავადასტურე.'],
 totals:['15','ბანკის შეჯამება და ოპერაციების ჯამი ერთმანეთს არ დაემთხვა.'],
 daily:['16','დღიური თანხები ან ჩანაწერების რაოდენობა ვერ დავადასტურე.'],
 party:['17','ანგარიში და ჯამები ემთხვევა, თუმცა ყველა გატარების კუთვნილება ვერ დადასტურდა.'],
 checksum:['18','შეჯამებაში მითითებული IBAN-ის საკონტროლო ციფრები არასწორია.'],
 domestic:['19','შეჯამებაში ანგარიშის 16-ციფრიანი ნომერი არჩეულ ანგარიშს არ ემთხვევა.'],
 masked:['20','შეჯამებაში ანგარიშის ნომერი ნაწილობრივ დაფარულია.'],
 numeric:['21','შეჯამებაში რიცხვითი კოდია. მისი კავშირი არჩეულ IBAN-თან ვერ დავადასტურე.'],
 shape:['22','ბანკის შეჯამებაში ანგარიშის ნომრის ფორმატი ვერ ამოვიცანი.'],
 short:['23','შეჯამებაში ნომერი შემოკლებულია. ანგარიშის დასადასტურებლად სრული ნომერია საჭირო.'],
 decorated:['24','შეჯამებაში IBAN-ს დამატებითი აღნიშვნა ახლავს. მისი მნიშვნელობა გადასამოწმებელია.'],
 qualifier:['26','შეჯამებაში IBAN ემთხვევა, მაგრამ ლარის აღნიშვნას 981-ისგან განსხვავებული რიცხვი ახლავს. ბანკს ჰკითხე, რას აღნიშნავს ეს რიცხვი ამონაწერის შეჯამების ველში GlobalSummary.AccountNumber.'],
 posting:['25','შეჯამებაში მითითებული IBAN ემთხვევა ერთ-ერთი გატარების განსხვავებულ ნომერს. სთხოვე ბანკს, გადაამოწმოს GlobalSummary.AccountNumber.']
}
const checks:Record<string,string>={C:'ვალუტა',P:'პერიოდი',T:'ჯამები',D:'დღიური მონაცემები'}
const boundaries:Record<string,string>={
 M:'ემთხვევა',U:'აკლია',F:'ფორმატი ამოუცნობია',Z:'საწყისი მნიშვნელობაა',P:'ერთი დღით ადრეა',
 N:'ერთი დღით გვიანაა',B:'უფრო ადრეა',A:'უფრო გვიანაა',T:'ემთხვევა ოპერაციის თარიღს'
}
function fail(code:string){
 if(Object.hasOwn(errors,code))return errors[code]!
 const match=/^bog_([a-z]+)_([PIROXCNM])(?:_([CPTD]{1,4}))?(?:~(A(?:B|[EBGFNLKSU]{1,6}X[EBGFNLKSU]{1,6})))?(?:~(D[MUFZPNBAT]{2}[RTU][CBS]))?$/.exec(code)
 if(match&&Object.hasOwn(summaryIssue,match[1]!)){
  const [id,detail]=summaryIssue[match[1]!]!
  const extra=match[3]??'',annotation=match[4],dates=match[5]
  const other=extra?' ასევე ვერ დადასტურდა '+[...extra].map(c=>checks[c]).join(', ')+'.':''
  const period=dates?' პერიოდის დასაწყისი '+boundaries[dates[1]!] +', დასასრული '+boundaries[dates[2]!] +'.':''
  const label=['BG',id,match[2],extra,annotation,dates].filter(Boolean).join('-')
  const help=dates||annotation?' მხარდაჭერას გაუზიარე მხოლოდ შეცდომის კოდი.':''
  return detail+other+period+' ოპერაციები არ ჩატვირთულა.'+help+' ('+label+')'
 }
 const parts=/^(auth|statement|summary|balance)_(http[0-9]{3}|rate|network|json|limit|provider)$/.exec(code)
 if(!parts)return 'მოთხოვნა ვერ შესრულდა. წინა მონაცემები გადაამოწმე.'
 const [,step,reason]=parts
 const label=step==='summary'?'ამონაწერის შეჯამების შემოწმება':step==='auth'?'ავტორიზაცია':step==='balance'?'ნაშთის წაკითხვა':'ამონაწერის წაკითხვა'
 if(reason==='rate')return label+' · ბანკის ლიმიტი ამოიწურა. ხელახლა სცადე უკუთვლის დასრულების შემდეგ.'
 if(reason==='network')return label+' · ბანკთან კავშირი შეწყდა. სცადე მოგვიანებით.'
 if(!reason?.startsWith('http'))return label+' · ბანკის პასუხი ვერ დამუშავდა.'
 const info=step==='summary'?'გადაამოწმე თანამშრომლის წვდომა ამონაწერის შეჯამებაზე. გადარიცხვის უფლება საჭირო არ არის.':step==='auth'?'გადაამოწმე API კლიენტის ტიპი, ID და გასაღები.':
   'გადაამოწმე არჩეული ანგარიშის ნომერი და ამ ანგარიშზე შესაბამისი API უფლება.'
 return label+' · HTTP '+reason.slice(4)+' · '+(['http400','http401','http403','http404'].includes(reason)?info:'ბანკმა მოთხოვნა ვერ შეასრულა.')
}
const tabs=['მიმოხილვა','საკითხები','ოპერაციები','ბანკები','გეგმა']
const banks:Bank[]=['TBC','BOG']
function dateTime(s:string){return new Date(s).toLocaleString('ka-GE',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tbilisi'})}
async function post(company:string,params:Record<string,unknown>){
 const response=await fetch('/accounting/action',{method:'POST',cache:'no-store',redirect:'error',mode:'same-origin',headers:{'Content-Type':'application/json','X-UNDA':'accounting'},body:JSON.stringify({...params,company})})
 if(response.status===401||response.status===403){document.body.replaceChildren();location.replace('/accounting');throw Error()}
 return await response.json() as {view?:Dashboard;failure?:string;retryAfter?:number}
}
function hypothetical(entry:Entry):Case{
 return {subject:'ოპერაციის კატეგორია',reason:entry.why,question:'რომელ ჯგუფს მიეკუთვნება?',state:'ask',history:[],key:'type:'+entry.ref,kind:'type',ref:entry.ref,day:entry.day,fp:entry.fp,evidence:[]}
}
export function Desk({company,companies}:{company:string;companies:{id:string;name:string}[]}){
 const router=useRouter()
 const [view,show]=useState<Dashboard|null>(null),[notice,message]=useState(''),[busy,working]=useState(false)
 const [tab,go]=useState(0),[linkBank,link]=useState<{bank:Bank;connection?:string}|null>(null),[selected,select]=useState('')
 const [query,filter]=useState(''),[state,byState]=useState('open'),[period,periodOf]=useState('all'),[more,limit]=useState(60)
 const [accountFilter,filterAccount]=useState('')
 const inFlight=useRef(false)
 const run:Run=async (input,onWait)=>{
  if(inFlight.current)return false
  inFlight.current=true;working(true);message('')
  try{
   const data=await post(company,input)
   if(data.view)show(data.view)
   if(data.failure){
    if(data.retryAfter&&data.retryAfter>0)onWait?.(data.retryAfter)
    message(fail(data.failure));return false
   }
   return true
  }catch{message(fail('service'));return false}
  finally{inFlight.current=false;working(false)}
 }
 useEffect(()=>{
  let cancelled=false
  async function start(){
   try{
    const result=await post(company,{op:'view'})
    if(cancelled||!result.view){if(!cancelled)message(fail('service'));return}
    const data=result.view
    show(data)
    if(data.role!=='owner')return
    inFlight.current=true;working(true)
    for(const a of data.accounts){
     if(cancelled)break
     if(!a.connected||Date.now()-Date.parse(a.at)<90000||Date.parse(a.retry||'')>Date.now())continue
     const res=await post(company,{op:'sync',bank:a.bank,connection:a.connection})
     if(res.view&&!cancelled)show(res.view)
     if(res.failure&&!cancelled)message(names[a.bank]+' ••'+a.tail+' · '+fail(res.failure))
    }
   }catch{if(!cancelled)message(fail('network'))}
   finally{if(!cancelled){inFlight.current=false;working(false)}}
  }
  void start()
  const check=async()=>{
   if(document.hidden){document.documentElement.style.visibility='hidden';return}
   try{const r=await post(company,{op:'session'});if(r.failure)throw Error();if(!document.hidden)document.documentElement.style.visibility=''}
   catch{location.replace('/accounting')}
  }
  const away=()=>{document.documentElement.style.visibility='hidden'}
  const timer=setInterval(check,60000)
  window.addEventListener('pagehide',away);window.addEventListener('pageshow',check)
  document.addEventListener('visibilitychange',check)
  return()=>{cancelled=true;clearInterval(timer);window.removeEventListener('pagehide',away);window.removeEventListener('pageshow',check);document.removeEventListener('visibilitychange',check);document.documentElement.style.visibility=''}
 },[company])
 useEffect(()=>{const node=document.getElementById('ledger-feedback');if(node)node.textContent=notice},[notice,linkBank,selected])
 if(!view)return <div className="ac" role="status">{notice||'ვხსნი ბუღალტერიას…'}{notice&&<button className="ac-sub" onClick={()=>location.reload()}>თავიდან ცდა</button>}</div>
 const owner=view.role==='owner'
 const connected=view.accounts.filter(a=>a.connected)
 const open=view.cases.filter(c=>c.state!=='done')
 const total=connected.reduce((s,a)=>s+a.available,0)
 const start=view.today.slice(0,7)
 const periods=[...new Set([start,monthShift(start,-1),...view.entries.map(e=>e.day.slice(0,7))])]
 const relevant=view.entries.filter(e=>period==='all'||e.day.startsWith(period))
 const flow=relevant.filter(e=>e.authorized&&e.category!=='transfer')
 const incoming=flow.filter(e=>e.amount>0).reduce((a,e)=>a+e.amount,0),outgoing=-flow.filter(e=>e.amount<0).reduce((a,e)=>a+e.amount,0)
 const click=(t:number)=>{go(t);message('');limit(60);filter('');if(t===1)byState('open')}
 const byRef=new Map(view.entries.map(e=>[e.ref,e]))
 const chosen=view.cases.find(c=>c.key===selected)
 const entry=byRef.get(chosen?.ref??selected.slice(5))
 const now=chosen??(entry&&hypothetical(entry))
 const badge=busy?'მიმდინარეობს განახლება':view.accounts.some(a=>a.error)?'ბოლო განახლება ვერ დასრულდა':connected.length?'მხოლოდ წაკითხვა':'მზადაა დასაკავშირებლად'
 const labelFor=(key:string)=>{
   const a=view.accounts.find(x=>x.connection===key)
   return a?a.bank+' ••'+a.tail+(view.accounts.some(b=>b.connection!==key&&b.bank===a.bank&&b.tail===a.tail)?' · '+key.slice(0,5):''):''
 }
 const earlier=connected.filter(a=>a.bank==='BOG'&&a.to<view.today&&(!accountFilter||tab!==2||accountFilter===a.connection))
 const coverage=earlier.length>0&&(period==='all'||period===start)&&<p role="note">
   {earlier.map(a=>labelFor(a.connection)+' · ამონაწერი '+a.to+'-ის ჩათვლით.').join(' ')} დღევანდელი ოპერაციები ამ ამონაწერში არ შედის. ნაშთი ცალკე ახლდება.
 </p>
 const cards=<div className="ac-banks">{banks.map(bank=>{
   const linked=view.accounts.filter(x=>x.bank===bank)
   return <article className="ac-panel" key={bank}>
    <div className="ac-row"><span className={'ac-bank '+bank}>{bank}</span><h3>{names[bank]}</h3><small>{linked.length?linked.filter(x=>x.connected).length+' აქტიური':'დაუკავშირებელია'}</small></div>
    {!linked.length&&<p>დააკავშირე ლარის ანგარიში. დაგჭირდება ბიზნეს ბანკის API კლიენტის მონაცემები და IBAN.</p>}
    {linked.map(a=><section className="ac-connection" key={a.connection}>
     <div className="ac-row"><b>{labelFor(a.connection)}</b><small>{a.connected?'მიბმულია':'გათიშულია'}</small></div>
     <strong className="ac-value">{a.connected?gel(a.available):'კავშირი გამორთულია'}</strong>
     <p>{a.connected?'ნაშთი განახლდა':'ბოლო განახლება'} · {dateTime(a.at)}<br/>ამონაწერი · {a.from} — {a.to}</p>
     {bank==='BOG'&&a.connected&&a.to<view.today&&<small>ბოლო ამონაწერში დღევანდელი ოპერაციები არ შედის.</small>}
     {a.error&&<p role="alert">ძველი ნაშთი · {fail(a.error)}</p>}
     {owner&&<div className="ac-tools">
      {a.connected&&<Refresh retry={a.retry} busy={busy} start={()=>run({op:'sync',bank,connection:a.connection})}/>}
      <button className="ac-sub" disabled={busy} onClick={()=>{link({bank,connection:a.connection});message('')}}>{a.connected?'გასაღების შეცვლა':'ხელახლა დაკავშირება'}</button>
      {a.connected&&<button className="ac-danger" disabled={busy} onClick={()=>{if(confirm(labelFor(a.connection)+' · გავთიშო მხოლოდ ეს ანგარიში? მისი გასაღები წაიშლება. სხვა ანგარიშები, ოპერაციები და პასუხები შენარჩუნდება.'))void run({op:'disconnect',bank,connection:a.connection,confirm:true})}}>გათიშვა</button>}
     </div>}
    </section>)}
    {owner&&<button className={linked.length?'ac-sub':'ac-primary'} disabled={busy} onClick={()=>{link({bank});message('')}}>{linked.length?'+ ანგარიშის დამატება':'დაკავშირება'}</button>}
   </article>
 })}</div>
 const issues=(items:Case[])=><div>{items.map(c=>{
  const row=byRef.get(c.ref)
  return <button key={c.key} className="ac-line" onClick={()=>{message('');select(c.key)}}>
   <div><strong>{c.subject}</strong><p>{c.reason}</p><small>{c.day} · {row?labelFor(row.connection):''} {c.kind!=='fund'&&c.kind!=='tax'&&row?gel(row.amount):''}</small>
   {c.evidence.slice(0,5).map(ref=>{const e=byRef.get(ref);return e&&<small key={ref}><br/>{labelFor(e.connection)} · {e.day} · {gel(e.amount)}</small>})}</div>
   <span className={'ac-state s-'+c.state}>{states[c.state]}</span></button>
 })}{!items.length&&<p>ამ სიაში საკითხები ჯერ არ არის.</p>}</div>
 const list=view.cases.filter(c=>state==='open'?c.state!=='done':state==='all'||c.state===state)
 const results=relevant.filter(e=>(!accountFilter||e.connection===accountFilter)&&[labelFor(e.connection),names[e.bank],e.bank,e.day,e.memo,e.partner,categories[e.category],String(e.amount/100)].join(' ').toLowerCase().includes(query.toLowerCase()))
 const picker=<select aria-label="ამონაწერის პერიოდი" value={period} onChange={e=>periodOf(e.target.value)}><option value="all">ყველა თვე</option>{periods.map(m=><option key={m} value={m}>{formatMonth(m)}</option>)}</select>
 return <main className="ac">
  <header className="ac-intro"><div><span>{view.title||'UNDA Accounting'}</span><h1>ბუღალტერია</h1></div>
   <div className="ac-tools">{companies.length>1&&<select aria-label="კომპანია" value={company} onChange={e=>router.push('/accounting?company='+encodeURIComponent(e.target.value))}>{companies.map((c,i)=><option key={c.id} value={c.id}>{c.name||'კომპანია '+(i+1)}</option>)}</select>}<small role="status">{badge}</small></div>
  </header>
  <nav className="ac-tabs" aria-label="ბუღალტერია">{tabs.map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>click(i)}>{name}{i===1&&open.length>0&&<b>{open.length}</b>}</button>)}</nav>
  {notice&&<p role="alert" className="ac-alert">{notice}</p>}
  {tab===0&&(!view.accounts.length?<><div className="ac-welcome"><h2>რომელი ბანკით დავიწყოთ?</h2><p>პირველი კავშირისას წავიკითხავ წინა და მიმდინარე თვის ამონაწერს. შემდეგ შევადარებ ყველა დამატებული ანგარიშის ოპერაციებს.</p></div>{cards}</>:<>
    <div className="ac-line ac-top"><h2>ანგარიშები</h2>{picker}</div>
    {coverage}
    <div className="ac-stats">
     <button onClick={()=>click(3)}><span>ბოლო ნაშთი · {connected.length} ანგარიში</span><b>{connected.length?gel(total):'—'}</b><small>{connected.map(a=>labelFor(a.connection)+' · '+dateTime(a.at)+(a.error?' · ძველი':'')).join(' / ')}</small></button>
     <div><span>ჩარიცხვები</span><b>{gel(incoming)}</b><small>შიდა გადატანების გარეშე</small></div>
     <div><span>გადახდები</span><b>{gel(outgoing)}</b><small>მოლოდინში მყოფი თანხების გარეშე</small></div>
    </div>
    <section className="ac-panel"><div className="ac-row"><h2>ღია საკითხები · {open.length}</h2><button className="ac-link" onClick={()=>click(1)}>ყველას ნახვა</button></div>{issues(open.slice(0,4))}</section>
    {owner&&<button className="ac-sub" onClick={()=>click(3)}>ანგარიშის დამატება</button>}
  </>)}
  {tab===1&&<section className="ac-panel"><div className="ac-row"><h2>საკითხები</h2><select value={state} aria-label="საკითხის სტატუსი" onChange={e=>byState(e.target.value)}><option value="open">ყველა ღია</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}<option value="all">სრული ისტორია</option></select></div>{issues(list.slice(0,more))}{list.length>more&&<button className="ac-sub" onClick={()=>limit(more+60)}>მეტის ჩვენება</button>}</section>}
  {tab===2&&<section className="ac-panel"><div className="ac-row"><h2>ოპერაციები · {results.length}</h2>{picker}</div>
   {coverage}
   {view.accounts.length>1&&<select aria-label="ანგარიში" value={accountFilter} onChange={e=>{filterAccount(e.target.value);limit(60)}}><option value="">ყველა ანგარიში</option>{view.accounts.map(a=><option key={a.connection} value={a.connection}>{labelFor(a.connection)}</option>)}</select>}
   <input aria-label="ძიება" placeholder="მოძებნე პარტნიორი, თანხა ან კატეგორია" value={query} onChange={e=>filter(e.target.value)}/>
   {results.slice(0,more).map(e=><button key={e.ref} className="ac-line" disabled={e.category==='transfer'||!e.authorized} onClick={()=>select('type:'+e.ref)}>
    <div><small>{labelFor(e.connection)} · {e.day}</small><strong>{e.partner||categories[e.category]}</strong><p>{e.memo}</p><small>{categories[e.category]} · {e.why}</small></div>
    <strong className={e.amount>0?'s-done':''}>{gel(e.amount)}</strong></button>)}
   {!results.length&&<p>ოპერაცია არ მოიძებნა.</p>}{results.length>more&&<button className="ac-sub" onClick={()=>limit(more+60)}>მეტის ჩვენება</button>}
  </section>}
  {tab===3&&<>{cards}{owner&&<form className="ac-panel" onSubmit={e=>{e.preventDefault();void run({op:'company',title:new FormData(e.currentTarget).get('title')})}}>
   <label>კომპანიის სახელი<input name="title" defaultValue={view.title} maxLength={100} required/></label><button className="ac-sub" disabled={busy}>შენახვა</button></form>}
   <p>შეგიძლია ერთი ბანკის რამდენიმე ლარის ანგარიში დაამატო. გათიშვისას მხოლოდ არჩეული ანგარიშის გასაღები იშლება. გადმოტანილი ოპერაციები და პასუხები რჩება.</p></>}
  {tab===4&&<Plan total={connected.length&&!connected.some(a=>a.error)?total:null} view={view}/>}
  <footer>კატეგორიები წინასწარი შეფასებაა. გადარიცხვები და დეკლარაციები არ იგზავნება. მონაცემები გამოდის დამატებული ანგარიშებიდან. RS.ge ჯერ არ არის დაკავშირებული.</footer>
  {linkBank&&<LinkBank bank={linkBank.bank} connection={linkBank.connection} accounts={view.accounts} labelFor={labelFor} run={run} busy={busy} close={()=>link(null)}/>}
  {entry&&now&&<Chat key={now.key} task={now} entry={entry} accountLabel={labelFor(entry.connection)} close={()=>select('')} busy={busy} run={run}/>}
 </main>
}

function Plan({total,view}:{total:number|null;view:Dashboard}){
 const [value,set]=useState(''),[pension,toggle]=useState(false),[mode,change]=useState('net'),[reserve,save]=useState(''),[base,update]=useState('')
 const sum=amount(value),vat=amount(base),pay=sum?salary(sum,mode==='net',pension):null
 const other=reserve?amount(reserve):0
 const result=total!==null&&pay&&other!==null?total-pay.total-other:null
 return <div className="ac-banks"><section className="ac-panel"><h2>ხელფასის გამოთვლა</h2>
  <label>თანხა ლარში<input inputMode="decimal" value={value} onChange={e=>set(e.target.value)}/></label>
  <select aria-label="თანხის ტიპი" value={mode} onChange={e=>change(e.target.value)}><option value="net">ხელზე მისაღები</option><option value="gross">დარიცხული</option></select>
  <label className="ac-check"><input type="checkbox" checked={pension} onChange={e=>toggle(e.target.checked)}/>საპენსიო სქემა · 2% + 2%</label>
  {pay?<>{Object.entries({დარიცხული:pay.gross,ხელზე:pay.net,საშემოსავლო:pay.tax,საპენსიო:pay.pension,'სრული ხარჯი':pay.total}).map(([k,v])=><div className="ac-row" key={k}><span>{k}</span><b>{gel(v)}</b></div>)}</>:<p>შეიყვანე დადებითი თანხა თეთრების სიზუსტით.</p>}
  <small>სტანდარტული გაანგარიშება · 20% · სხვა დაქვითვებისა და შეღავათების გარეშე.</small>
  </section><section className="ac-panel"><h2>გეგმის შემოწმება</h2>
  <p>ღია საკითხები · {view.cases.filter(c=>c.state!=='done').length}</p>
  <label>სხვა ვალდებულებებისთვის გადასადები თანხა, ₾<input inputMode="decimal" value={reserve} onChange={e=>save(e.target.value)}/></label>
  {result!==null&&<strong className="ac-value">{result<0?'დაგაკლდებოდა ':'დარჩებოდა '}{gel(Math.abs(result))}</strong>}
  <p>საფუძველია დაკავშირებული ანგარიშების ბოლო ნაშთი. უცნობი ვალდებულებები და საკომისიოები გამოთვლაში არ შედის.</p>
  <label>უკუდაბეგვრის დადასტურებული ბაზა, ₾<input inputMode="decimal" value={base} onChange={e=>update(e.target.value)}/></label>
  <div className="ac-row"><span>დღგ · 18%</span><b>{vat?gel(Math.floor((vat*18+50)/100)):'—'}</b></div>
  <small>ბაზა ავტომატურად არ განისაზღვრება საბანკო ჩამოჭრიდან. გეგმა მხოლოდ ამ ჩანართში ინახება.</small></section></div>
}
