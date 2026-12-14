'use client'
import {useRef,useEffect,useState} from 'react'
import {categories,states,gel,names,monthShift,formatMonth,type Bank,type Dashboard,type Entry,type Case,type Category} from '../../lib/accounting/ledger'
type Speech={lang:string;start():void;abort():void;onresult:(e:{results:{transcript:string}[][]})=>void;onerror:()=>void;onend:()=>void}
type Browser=Window & {SpeechRecognition?:new()=>Speech;webkitSpeechRecognition?:new()=>Speech}
export type Run=(input:Record<string,unknown>,onWait?:(seconds:number)=>void)=>Promise<boolean>
function secondsLeft(until:number){
 return Math.max(0,Math.ceil((until-Date.now())/1000))
}
function useRetrySeconds(until:number){
 const [seconds,tick]=useState(()=>secondsLeft(until))
 useEffect(()=>{
  function update(){tick(secondsLeft(until))}
  const timer=setInterval(()=>{
   update()
   if(!secondsLeft(until))clearInterval(timer)
  },500)
  const first=setTimeout(update,0)
  return ()=>{clearTimeout(first);clearInterval(timer)}
 },[until])
 return seconds
}
export function Refresh({retry,busy,start}:{retry:string|null;busy:boolean;start:()=>void}){
 const seconds=useRetrySeconds(retry?Date.parse(retry)||0:0)
 return <button className="ac-primary" disabled={busy||seconds>0} onClick={start}>
  {seconds>0?'განახლება · '+seconds+' წმ':'განახლება'}
 </button>
}

export function Modal({close,children,title,busy}:{close:()=>void;children:React.ReactNode;title:string;busy:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close()},[])
 return <dialog ref={ref} className="ac-modal" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <header><h2>{title}</h2><button type="button" aria-label="დახურვა" disabled={busy} onClick={close}>×</button></header>{children}
 </dialog>
}
export function LinkBank({bank,run,busy,close,connection,accounts,labelFor}:{bank:Bank;run:Run;busy:boolean;close:()=>void;connection:string|undefined;accounts:Dashboard['accounts'];labelFor:(id:string)=>string}){
 const tbc=bank==='TBC'
 const linked=accounts.filter(x=>x.bank===bank&&x.connected)
 const [reuse,choose]=useState('')
 const [until,setUntil]=useState(0)
 const seconds=useRetrySeconds(until)
 return <Modal title={connection?labelFor(connection):names[bank]} close={close} busy={busy}>
  <p>მიუთითე კომპანიის ლარის ანგარიში. საჭიროა მხოლოდ ნაშთისა და ამონაწერის წაკითხვა.</p>
  {!tbc&&<details className="ac-how"><summary>როგორ გავმართო კავშირი საქართველოს ბანკში?</summary>
   <p>ბიზნეს ინტერნეტბანკში გახსენი „სერვისები“ → „API ინტეგრაცია“. ავტომატური კავშირისთვის აირჩიე APISecretKey და შესაბამისი თანამშრომელი.</p>
   <p>კომპანიის პროფილში გახსენი მომხმარებლების მართვა. არჩეული თანამშრომლის API უფლებებში გადაამოწმე ამონაწერი და ნაშთი თითოეულ საჭირო ანგარიშზე. გადარიცხვის უფლება არ დაგჭირდება.</p>
   <p>UNDA-ში შეიყვანე API კლიენტის მონაცემები. თანამშრომლის პაროლი და ერთჯერადი კოდი აქ არ ჩაწერო.</p>
  </details>}
  <a className="ac-link" href={tbc?'https://developers.tbcbank.ge/docs/bis-production-environment':'https://bonline.bog.ge/admin/api/'} target="_blank" rel="noopener noreferrer">{tbc?'როგორ მივიღო წვდომა':'ბანკის API ინტეგრაციის გახსნა'}</a>
  <form autoComplete="off" onSubmit={async e=>{
   e.preventDefault()
   if(busy||secondsLeft(until)>0)return
   const el=e.currentTarget,form=new FormData(el)
   const credentials=reuse?{reuse}:{id:String(form.get('client')).trim(),secret:String(form.get('key')).trim()}
   const key=el.querySelector<HTMLInputElement>('[name=key]')
   if(key)key.value=''
   const ok=await run({op:'connect',bank,connection,iban:String(form.get('iban')).trim(),...credentials},delay=>setUntil(Date.now()+delay*1000))
   if(ok){el.reset();close()}
  }}>
   <label>IBAN · GEL<input name="iban" onChange={()=>setUntil(0)} autoComplete="off" spellCheck={false} maxLength={48} placeholder={tbc?'GE•• TB…':'GE•• BG…'} required/></label>
   {!tbc&&!connection&&linked.length>0&&<label>API კლიენტი<select value={reuse} onChange={e=>choose(e.target.value)} disabled={busy}>
    <option value="">შევიყვან ID-ს და გასაღებს</option>
    {linked.map(x=><option key={x.connection} value={x.connection}>{labelFor(x.connection)} · იგივე კლიენტი</option>)}
   </select></label>}
   {reuse?<p>ეს ანგარიში იმავე თანამშრომლის API უფლებებით შემოწმდება. ორივე ანგარიშს ცალ-ცალკე მართავ.</p>:<>
    <label>Client ID<input name="client" autoComplete="off" spellCheck={false} maxLength={2048} required/></label>
    <label>Client Secret<input type="password" name="key" autoComplete="new-password" maxLength={2048} required/></label>
   </>}
   <p>გასაღები დაშიფრულად შეინახება. ჩაიტვირთება წინა და მიმდინარე თვის ოპერაციები. {!tbc&&'თუ ბანკის შეჯამება გუშინდელი დღით მთავრდება, ამონაწერიც გუშინდელი დღის ჩათვლით გამოჩნდება. '}გადარიცხვა გამორთულია.</p>
   <button className="ac-primary" disabled={busy||seconds>0}>{busy?'ბანკს ვუკავშირდები…':seconds>0?'ხელახლა ცდა · '+seconds+' წმ':connection?'კავშირის განახლება':'ანგარიშის დაკავშირება'}</button>
   {until>0&&<small>{seconds>0?'მოთხოვნა ავტომატურად არ განმეორდება.':'ლოდინი დასრულდა.'}{!reuse&&' გასაღების ველი გასუფთავდა.'}</small>}
  </form><div id="ledger-feedback" role="alert"/>
 </Modal>
}
export function Chat({task,entry,run,busy,close,accountLabel}:{task:Case;entry:Entry;accountLabel:string;run:Run;busy:boolean;close:()=>void}){
 const [answer,set]=useState(''),[recording,rec]=useState(false),[error,report]=useState(''),[remember,memo]=useState(false)
 const speech=useRef<Speech|null>(null)
 useEffect(()=>()=>{speech.current?.abort()},[])
 function dictate(){
  const w=window as Browser,Speech=w.SpeechRecognition??w.webkitSpeechRecognition
  if(!Speech){report('ბრაუზერს კარნახის მხარდაჭერა არ აქვს. პასუხი ჩაწერე ტექსტით.');return}
  if(recording){speech.current?.abort();rec(false);return}
  if(!confirm('ხმას ბრაუზერი ამოიცნობს და შესაძლოა აუდიო გარე სერვისს გადასცეს. არ უკარნახო საბანკო გასაღები ან პირადი ნომერი. დავიწყოთ?'))return
  try{
   const api=new Speech();api.lang='ka-GE';speech.current=api
   api.onresult=e=>set(v=>(v+' '+(e.results[0]?.[0]?.transcript||'')).trim().slice(0,1200))
   api.onerror=()=>{rec(false);report('ხმა ვერ ამოვიცანი. სცადე ხელახლა ან დაწერე.')}
   api.onend=()=>rec(false)
   report('');api.start();rec(true)
  }catch{report('მიკროფონი ვერ ჩაირთო. შეგიძლია დაწერო.')}
 }
 const send=async (value:string,choice='')=>{
  if(!busy&&value.trim()&&await run({op:'reply',key:task.key,fp:task.fp,last:task.history.at(-1)?.id??'',answer:value,choice,remember})){set('');memo(false)}
 }
 const isType=task.kind==='type',fixed=['waiting','transfer'].includes(task.kind)
 const picks:Category[]=entry.amount>0?['income','other']:['expense','foreign','pay','pension','tax','fee']
 return <Modal close={close} busy={busy} title={task.subject}>
  <div className="ac-context">{accountLabel} · {entry.day} · {gel(entry.amount)}<br/>{entry.partner} {entry.memo}</div>
  <div className="ac-thread" ref={node=>{if(node)node.scrollTop=node.scrollHeight}}>
   <p>{task.reason}</p>
   {task.history.map(n=><div key={n.id}><div className="ac-mine">{n.answer}</div><small>{n.at.slice(0,10)} · UNDA</small><p>{n.response}</p></div>)}
   {task.question!==task.history.at(-1)?.response&&<p>{task.question}</p>}
   <b className={'s-'+task.state}>{states[task.state]}</b>
  </div>
  {task.state==='done'&&!fixed?<button className="ac-sub" disabled={busy} onClick={()=>send('თავიდან განვიხილოთ','reopen')}>ხელახლა გახსნა</button>:<>
   {isType&&<><div className="ac-picks">{picks.map(k=><button key={k} disabled={busy} onClick={()=>send(categories[k],k)}>{categories[k]}</button>)}</div>
    <label className="ac-check"><input type="checkbox" checked={remember} onChange={e=>memo(e.target.checked)}/>დაიმახსოვრე ამ პარტნიორისთვის, თუ იდენტიფიცირდება</label>
    <small>წესი ვრცელდება ჩვეულებრივ ხარჯზე, შემოსავალზე, საკომისიოსა და უცხოურ სერვისზე.</small></>}
   {task.kind==='period'&&<div className="ac-picks">{[-2,-1,0].map(delta=>{
    const m=monthShift(task.day.slice(0,7),delta)
    return <button key={m} disabled={busy} onClick={()=>send(m)}>{formatMonth(m)}</button>})}</div>}
   {!fixed&&!isType&&task.kind!=='period'&&<div className="ac-picks"><button disabled={busy} onClick={()=>send('დარჩა შესასრულებელი','todo')}>შესასრულებელია</button>
    <button disabled={busy} onClick={()=>send('სასწრაფო საქმე','urgent')}>სასწრაფოა</button>
    <button disabled={busy} onClick={()=>send('შევამოწმე და ვადასტურებ','confirm')}>შევამოწმე და ვადასტურებ</button></div>}
   <form onSubmit={e=>{e.preventDefault();void send(answer)}}>
    <label>შენი პასუხი<textarea maxLength={1200} rows={3} value={answer} placeholder="დაწერე ან უკარნახე…" onChange={e=>set(e.target.value)}/></label>
    <div className="ac-tools"><button className="ac-sub" type="button" onClick={dictate} disabled={busy}>{recording?'შეჩერება':'კარნახი'}</button>
     <button className="ac-primary" disabled={busy||recording||!answer.trim()}>პასუხის გაგზავნა</button></div>
   </form><p role="status">{error||'პასუხს გაგზავნამდე გადაავლე თვალი. გასაღებებს აქ ნუ ჩაწერ.'}</p>
  </>}<div id="ledger-feedback" role="alert"/>
 </Modal>
}
