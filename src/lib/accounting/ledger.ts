export type Bank='TBC'|'BOG'
export const names={TBC:'თიბისი',BOG:'საქართველოს ბანკი'}
export const categories={pay:'ხელფასი',tax:'გადასახადი',pension:'საპენსიო',foreign:'უცხოური სერვისი',
  fee:'საკომისიო',expense:'სხვა ხარჯი',income:'შემოსავალი',other:'სხვა ჩარიცხვა',transfer:'შიდა გადატანა',review:'გასარჩევი'}
export type Category=keyof typeof categories
export type Row={connection:string;bank:Bank;ref:string;fp:string;day:string;amount:number;authorized:boolean;memo:string;partner:string;other:string;kind:number|null;foreign:boolean}
export type Account={connection:string;bank:Bank;account:string;tail:string;available:number;connected:boolean;at:string;from:string;to:string;error:string|null;retry:string|null}
export const states={ask:'დასაზუსტებელია',todo:'შესასრულებელია',check:'მოწმდება',urgent:'გადაუდებელია',done:'მოგვარებულია'}
export type State=keyof typeof states
export type Decision={state:State;category?:Category;period?:string;remember?:string;manual?:boolean}
export type Note={key:string;fp:string;answer:string;response:string;decision:Decision;at:string;id:string}
export type Case={key:string;fp:string;subject:string;reason:string;state:State;question:string;ref:string;day:string;kind:'type'|'period'|'tax'|'fund'|'vat'|'waiting'|'transfer';history:Note[];evidence:string[]}
export type Entry=Omit<Row,'other'|'foreign'|'kind'> & {category:Category;why:string;paired:string|null}
export type Book={entries:Entry[];cases:Case[]}
export type Dashboard=Book & {company:string;title:string;role:'owner'|'reviewer';accounts:Omit<Account,'account'>[];today:string}
export const months=['იანვარ','თებერვალ','მარტ','აპრილ','მაის','ივნის','ივლის','აგვისტ','სექტემბ','ოქტომბ','ნოემბ','დეკემბ']
export const monthNames=['იანვარი','თებერვალი','მარტი','აპრილი','მაისი','ივნისი','ივლისი','აგვისტო','სექტემბერი','ოქტომბერი','ნოემბერი','დეკემბერი']
export const formatMonth=(period:string)=>monthNames[Number(period.slice(5,7))-1]+' '+period.slice(0,4)
export const gel=(tetri:number)=>new Intl.NumberFormat('ka-GE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(tetri/100)+' ₾'
export function monthShift(month:string,offset:number){
  const d=new Date(month+'-01T00:00Z')
  d.setUTCMonth(d.getUTCMonth()+offset)
  return d.toISOString().slice(0,7)
}
const normalize=(v:string)=>v.toLowerCase().normalize('NFKC').replace(/\s+/g,' ').trim()
function period(text:string,day:string){
  const t=normalize(text),m=day.slice(0,7)
  const nums=t.match(/\b20\d\d[-./](?:0[1-9]|1[012])\b/g)
  const found=months.flatMap((stem,i)=>t.includes(stem)?[i+1]:[])
  if(nums?.length===1&&!found.length)return nums[0]!.replace(/[./]/,'-')
  if(found.length===1&&!nums){
    const mm=found[0]!,yr=t.match(/\b20\d\d\b/)?.[0]||String(+day.slice(0,4)-(mm>+day.slice(5,7)?1:0))
    return yr+'-'+String(mm).padStart(2,'0')
  }
  if(!nums&&!found.length&&/წინა თვის|გასული თვის/.test(t))return monthShift(m,-1)
  return null
}
function tag(t:string):Category|undefined{
  if(/საპენსიო|პენსიი|pension/.test(t))return 'pension'
  if(/საშემოსავლო|დღგ|ხაზინა|საბიუჯეტო|ბიუჯეტში|treasury|income tax|გადასახად/.test(t))return 'tax'
  if(/ხელფას|სახელფას|შრომის ანაზღაურ|salary|payroll/.test(t))return 'pay'
  if(/საკომისიო|მომსახურების საკომ|commission|bank fee/.test(t))return 'fee'
  if(/უცხოურ|არარეზიდენტ|openai|anthropic|google (?:one|cloud|ads)|meta ads|facebook ads|ovh(?:cloud)?\b|amazon web services|digitalocean|hetzner/.test(t))return 'foreign'
  if(/სხვა ხარჯ|ჩვეულებრივი ხარჯ|ადგილობრივი|ქირა|ქირის|ინტერნეტ|კომუნალურ|კანცელარი|ოფისის|მასალების/.test(t))return 'expense'
  if(/სესხ|დაბრუნებ|კაპიტალ|შენატანი/.test(t))return 'other'
  if(/შემოსავალ|შემოსული|გაყიდვ/.test(t))return 'income'
}
const ruleToken=(r:Row)=>r.other||normalize(r.partner)
const partnerRule=(r:Row)=>ruleToken(r).length>=4?String(Math.sign(r.amount))+':'+ruleToken(r):''
const transferKey=(r:Row,account:string)=>[r.day,Math.abs(r.amount),r.amount<0?account:r.other,r.amount<0?r.other:account].join('/')
export function analyse(rows:Row[],accounts:Account[],notes:Note[],today:string,fingerprint:(s:string)=>string=v=>v):Book{
 const cases:Case[]=[],entries:Entry[]=[]
 const history=new Map<string,Note[]>(),rules=new Map<string,Category>()
 const rowById=new Map(rows.map(r=>[r.ref,r]))
 for(const n of notes){
  if(!history.has(n.key))history.set(n.key,[])
  history.get(n.key)!.push(n)
  const d=n.decision
  const source=rowById.get(n.key.slice(5))
  if(source&&n.key.startsWith('type:')&&source.fp===n.fp){
   const token=partnerRule(source)
   if(d.remember===token&&d.category)rules.set(token,d.category)
   else if(d.category||!d.remember)rules.delete(token)
  }
 }
 const make=(item:Omit<Case,'history'>)=>{
  const log=history.get(item.key)??[]
  const latest=log.at(-1)
  if(item.kind!=='waiting'&&item.kind!=='transfer'&&latest&&latest.fp===item.fp){
   item.state=latest.decision.state;item.question=latest.response
  }else if(latest&&item.fp!==latest.fp&&item.state!=='done'){
   item.reason+=' მონაცემები შეიცვალა. პასუხი გადასამოწმებელია.'
  }
  if(item.state==='todo'&&/სასწრაფო|ვადაგასული/.test(latest?.answer||''))item.state='urgent'
  cases.push({...item,history:log.map(n=>({...n,decision:{state:n.decision.state}}))})
 }
 const ids=new Map(accounts.map(a=>[a.connection,a.account]))
 const own=new Set(ids.values()),pairs=new Map<string,Row[]>()
 for(const r of rows){
  if(r.authorized&&r.other&&own.has(r.other)&&r.other!==ids.get(r.connection)){
   const k=transferKey(r,ids.get(r.connection)!)
   if(!pairs.has(k))pairs.set(k,[])
   pairs.get(k)!.push(r)
  }
 }
 const assigned=new Map<string,string>()
 for(const r of rows){
  const {day,ref,fp}=r,t=normalize(r.memo+' '+r.partner)
  const base={day,ref,fp,evidence:[] as string[]}
  const previous=history.get('type:'+ref)?.at(-1)
  const manual=previous?.fp===fp?previous.decision.category:undefined
  const rule=rules.get(partnerRule(r))
  let category:Category='review',why='დანიშნულება არასაკმარისია',paired:string|null=null
  if(!r.authorized){
   why='ავტორიზაციის მოლოდინშია'
   make({...base,key:'wait:'+ref,subject:'ოპერაცია ჯერ არ დასრულებულა',reason:why,state:'check',kind:'waiting',question:'განახლებისას სტატუსს ბანკთან შევადარებ.'})
  }else if((r.other&&own.has(r.other)&&r.other!==ids.get(r.connection))||r.kind===1){
   const group=pairs.get(transferKey(r,ids.get(r.connection)!))??[]
   const match=group.length===2?group.find(b=>b.amount===-r.amount&&b.connection!==r.connection):null
   category='transfer';paired=match?.ref??null
   why=match?'ორივე ჩანაწერში ემთხვევა ანგარიშები, თანხა და თარიღი':'საკუთარ ანგარიშებს შორის მოძრაობა გადასამოწმებელია'
   if(!match)make({...base,key:'pair:'+ref,subject:'მეორე ჩანაწერი ვერ დადასტურდა',reason:why,state:'check',kind:'transfer',question:'შეამოწმე მეორე ანგარიში. დამთხვევას განახლებისას გადავხედავ.'})
  }else{
   const auto=tag(t)
   if(manual){category=manual;why='შენი პასუხის მიხედვით'}
   else if(r.amount<0&&r.kind===32){category='tax';why='ბანკის საბიუჯეტო ოპერაცია'}
   else if(r.amount<0&&auto&&auto!=='income'&&auto!=='other'){category=auto;why='დანიშნულების ან მიმღების მიხედვით'}
   else if(r.amount<0&&r.foreign){category='foreign';why='უცხოური ანგარიშის ან ვალუტის ნიშანი'}
   else if(rule){category=rule;why='მომწოდებლის შენახული წესით'}
   else if(r.amount>0){category=auto==='other'?'other':'income';why='შემოსული თანხა, დანიშნულება გადაამოწმე'}
  }
  entries.push({ref,fp,day,connection:r.connection,bank:r.bank,amount:r.amount,authorized:r.authorized,partner:r.partner,memo:r.memo,category,why,paired})
  if(!r.authorized)continue
  if(category==='review'||previous||category==='income'&&!manual&&!rule&&!/ინვოის|გაყიდვ|invoice|მომსახურების/.test(t)){
   if(category!=='transfer')make({...base,key:'type:'+ref,kind:'type',subject:r.amount>0?'რისთვის ჩაირიცხა თანხა?':'რა ხარჯია?',reason:r.memo||r.partner||why,state:'ask',question:'მომწერე დანიშნულება ან აირჩიე კატეგორია.'})
  }
  if(category==='pension'){
   const key='period:'+ref,latest=history.get(key)?.at(-1)
   const explicit=latest?.fp===fp?latest.decision.period:undefined
   const month=explicit||period(r.memo,day)
   if(month)assigned.set(ref,month)
   if(!month||latest)make({...base,key,kind:'period',subject:'საპენსიო შენატანის პერიოდი',reason:'თარიღი გადახდის თვეს აჩვენებს. შენატანის პერიოდი დასაზუსტებელია.',state:'ask',question:'რომელ თვეს ეკუთვნის შენატანი?'})
  }
  if(category==='foreign'){
   make({...base,key:'vat:'+ref,kind:'vat',subject:'უცხოური მომსახურების შემოწმება',reason:why+'. გადახდა დღგ-ის მოწესრიგებას არ ადასტურებს.',state:'ask',question:'კომპანიის მომსახურებაა? გაქვს ინვოისი? გადასახადის სტატუსიც გადაამოწმე.'})
  }
 }
 const payByMonth=new Map<string,Entry[]>()
 for(const e of entries)if(e.category==='pay'&&e.authorized&&e.amount<0&&e.day<=today){
  const m=e.day.slice(0,7)
  if(!payByMonth.has(m))payByMonth.set(m,[])
  payByMonth.get(m)!.push(e)
 }
 for(const [month,pays] of payByMonth)for(const kind of ['tax','fund'] as const){
  const label=kind==='tax'?'საშემოსავლო':'საპენსიო შენატანი'
  const related=entries.filter(e=>e.authorized&&e.amount<0&&(kind==='fund'?assigned.get(e.ref)===month:
     e.category==='tax'&&/საშემოსავლო|income tax/i.test(e.memo)&&(period(e.memo,e.day)??e.day.slice(0,7))===month))
  const evidence=related.map(e=>e.ref),first=pays[0]!
  const missing=!related.length
  make({kind,key:kind+':'+month,fp:fingerprint([...pays,...related].map(e=>e.fp).sort().join('.')),day:first.day,ref:first.ref,evidence,
    subject:label+' · '+formatMonth(month),state:missing?'ask':'check',
    reason:pays.length+' სახელფასო ჩანაწერი. '+(missing?'შესაბამისი გადახდა ჯერ ვერ დავაკავშირე.':'ნაპოვნია '+related.length+' შესაძლო გადახდა. გადაამოწმე თანხა და პერიოდი.'),
    question:missing?'სხვა ანგარიშიდან ხომ არ გადაგიხდია?':'დაადასტურე, ფარავს თუ არა გადახდა ვალდებულებას. დეკლარაცია ცალკე მოწმდება.'})
 }
 // Older answers are retained even if another statement already resolved the question.
 const keys=new Set(cases.map(c=>c.key))
 for(const key of history.keys())if(!keys.has(key)){
  const ref=key.split(':')[1]!,r=rowById.get(ref)
  if(r)make({key,fp:'changed',ref,kind:'transfer',state:'done',day:r.day,subject:'შეკითხვა აღარ არის აქტუალური',reason:'ოპერაცია ხელახლა შეფასდა.',question:'იხილე ისტორია.',evidence:[]})
 }
 const order:State[]=['urgent','todo','ask','check','done']
 cases.sort((a,b)=>order.indexOf(a.state)-order.indexOf(b.state)||b.day.localeCompare(a.day))
 return {cases,entries}
}

export function respond(c:Case,r:Row,raw:string,choice:string,remember=false):{decision:Decision;response:string}{
 const text=normalize(raw)
 const result=(state:State,response:string,rest:Partial<Decision>={})=>({decision:{state,...rest},response})
 if(choice==='reopen')return result('ask','საკითხი ისევ ღიაა. რა უნდა შევასწოროთ?')
 if(choice==='urgent')return result('urgent','მონიშნულია სასწრაფო საქმედ. შესრულების შემდეგ მიუთითე შედეგი.')
 if(c.kind==='waiting'||c.kind==='transfer')return result('check','შენიშვნა შენახულია. ბანკის მონაცემებს განახლებისას შევამოწმებ.')
 if(choice==='typeReset')return result('ask','აირჩიე კატეგორია ან აღწერე ოპერაცია.')
 if(c.kind==='type'){
  const value=choice||(!/არ ვიცი|არ არის|არაა|ვერ ვიხსენებ|ალბათ|შეიძლება|\?/.test(text)?tag(text):undefined)
  const allowed=r.amount>0?['income','other','review']:['pay','tax','pension','fee','expense','foreign']
  if(!value||!allowed.includes(value)||value==='review')return result('ask','კატეგორიას ჯერ ვერ ვარჩევ. მიუთითე რა გადაიხადე ან რა თანხა მიიღე.')
  const category=value as Category
  const token=remember&&['expense','foreign','fee','income'].includes(category)?partnerRule(r):''
  return result('done',categories[category]+' · შენს განმარტებას დავეყრდენი.'+(token?' ამავე პარტნიორზე წესს დავიმახსოვრებ.':''),{category,...(token?{remember:token}:{})})
 }
 if(c.kind==='period'){
  const month=period(raw,r.day)
  if(!month||/არ ვიცი|არ იყო|შეიძლება|ალბათ|არაა| ან |\?/.test(text)||month>r.day.slice(0,7))return result('ask','ერთი კონკრეტული თვე და წელი მჭირდება. მაგალითად, „მარტი 2026“.')
  return result('done','შენი განმარტებით პერიოდია '+formatMonth(month)+'. ფონდის სტატუსი ცალკე გადაამოწმე.',{period:month})
 }
 if(choice==='confirm')return result('done','მონიშნულია შენი დადასტურებით. სახელმწიფო უწყების პასუხი არ შემიმოწმებია.',{manual:true})
 if(choice==='todo'||/არ გადამიხდია|არ გადამირიცხავს|გადასახდელია|ჯერ არა|დარჩა გადასახდელი|არ მაქვს ინვოისი|ჯერ ვერ გადავიხადე|^არა[.!]?$/.test(text))
  return result('todo',c.kind==='vat'?'მოიძიე ინვოისი და გადაამოწმე უკუდაბეგვრა.':'დააზუსტე დარჩენილი თანხა და შეასრულე გადახდა. ავტომატურად თანხას არ გავგზავნი.')
 if(c.kind==='vat'&&/ინვოის/.test(text))return result('check','ინვოისი აღვნიშნე. შემოწმებულია მომსახურების მიმღები და დღგ-ის სტატუსიც?')
 if(/გადავიხადე|გადახდილი|გადავრიცხე|სხვა ბანკ/.test(text))return result('check','გადახდის შესახებ პასუხი შენახულია. გადაამოწმე ამონაწერი და პერიოდი, შემდეგ დაადასტურე.')
 return result('ask',c.kind==='vat'?'დააზუსტე, ვისი ხარჯია და გაქვს თუ არა დოკუმენტი.':'მითხარი, გადახდა შესრულდა თუ ჯერ გადასახდელია.')
}
