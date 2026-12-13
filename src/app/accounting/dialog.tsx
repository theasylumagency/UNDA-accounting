'use client'
import {useRef,useEffect,useState} from 'react'
import {categories,states,gel,names,monthShift,formatMonth,type Bank,type Entry,type Case,type Category} from '../../lib/accounting/ledger'
type Speech={lang:string;start():void;abort():void;onresult:(e:{results:{transcript:string}[][]})=>void;onerror:()=>void;onend:()=>void}
type Browser=Window & {SpeechRecognition?:new()=>Speech;webkitSpeechRecognition?:new()=>Speech}
export type Run=(input:Record<string,unknown>)=>Promise<boolean>
export function Modal({close,children,title,busy}:{close:()=>void;children:React.ReactNode;title:string;busy:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close()},[])
 return <dialog ref={ref} className="ac-modal" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <header><h2>{title}</h2><button type="button" aria-label="დახურვა" disabled={busy} onClick={close}>×</button></header>{children}
 </dialog>
}
export function LinkBank({bank,run,busy,close,replace}:{bank:Bank;run:Run;busy:boolean;close:()=>void;replace:boolean}){
 const tbc=bank==='TBC'
 return <Modal title={names[bank]} close={close} busy={busy}>
  <p>მიუთითე კომპანიის ლარის ანგარიში. მონიშნე მხოლოდ ნაშთისა და ამონაწერის წაკითხვის უფლებები.</p>
  <a className="ac-link" href={tbc?'https://developers.tbcbank.ge/docs/bis-production-environment':'https://api.bog.ge/docs/en/bonline/introduction'} target="_blank" rel="noopener noreferrer">როგორ მივიღო წვდომა</a>
  <form autoComplete="off" onSubmit={async e=>{
   e.preventDefault()
   const el=e.currentTarget,form=new FormData(el)
   const ok=await run({op:'connect',bank,iban:String(form.get('iban')).trim(),id:String(form.get('client')).trim(),secret:String(form.get('key')).trim()})
   el.querySelector<HTMLInputElement>('[name=key]')!.value=''
   if(ok){el.reset();close()}
  }}>
   <label>IBAN · GEL<input name="iban" autoComplete="off" maxLength={34} placeholder={tbc?'GE•• TB…':'GE•• BG…'} required/></label>
   <label>Client ID<input name="client" autoComplete="off" spellCheck={false} maxLength={2048} required/></label>
   <label>Client Secret<input type="password" name="key" autoComplete="new-password" maxLength={2048} required/></label>
   <p>გასაღები დაშიფრულად შეინახება. ჩაიტვირთება წინა და მიმდინარე თვის ოპერაციები. გადარიცხვა გამორთულია.</p>
   <button className="ac-primary" disabled={busy}>{busy?'ბანკს ვუკავშირდები…':replace?'გასაღების შეცვლა':'ანგარიშის დაკავშირება'}</button>
  </form><div id="ledger-feedback" role="alert"/>
 </Modal>
}
export function Chat({task,entry,run,busy,close}:{task:Case;entry:Entry;run:Run;busy:boolean;close:()=>void}){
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
  <div className="ac-context">{names[entry.bank]} · {entry.day} · {gel(entry.amount)}<br/>{entry.partner} {entry.memo}</div>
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
