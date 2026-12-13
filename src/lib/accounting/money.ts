export function amount(s:string){
 const cleaned=s.trim().replace(',','.').replace(/[\u00A0 ]/g,'')
 if(!/^\d{1,9}(\.\d\d?)?$/.test(cleaned))return null
 const [w,f='']=cleaned.split('.')
 return Number(w)*100+Number(f.padEnd(2,'0'))
}
const div=(a:number,b:number)=>Math.floor((a+b/2)/b)
export function salary(input:number,net:boolean,pension:boolean){
 let gross=net?div(input*1000,pension?784:800):input
 const parts=(g:number)=>{
  const share=pension?div(g,50):0
  const tax=div(g-share,5)
  return {gross:g,net:g-share-tax,tax,pension:share*2,total:g+share}
 }
 if(net&&parts(gross).net!==input)gross=parts(gross).net<input?gross+1:gross-1
 return parts(gross)
}
