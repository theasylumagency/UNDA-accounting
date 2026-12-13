import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {fetchAccount,Refusal} from './reader.mjs'
if(process.getuid()===0||process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=='1')throw Error('socket')
const key=readFileSync(process.env.CREDENTIALS_DIRECTORY+'/unda-accounting')
if(key.length!==32)throw Error('key')
const server=createServer({maxHeaderSize:2048,requestTimeout:15000},async(req,res)=>{
  res.setHeader('Content-Type','application/json')
  if(req.url!=='/read'||req.method!=='POST'){res.writeHead(404);res.end();return}
  try {
    const input=[];let size=0
    for await(const b of req){size+=b.length;if(size>16000)throw Error();input.push(b)}
    const result=await fetchAccount(JSON.parse(Buffer.concat(input).toString()),key)
    res.end(JSON.stringify(result))
  }catch(err){
    res.end(JSON.stringify({error:err instanceof Refusal?err.message:'network',retry:err instanceof Refusal?err.retry:0}))
  }
})
server.maxConnections=8
server.listen({fd:3})
