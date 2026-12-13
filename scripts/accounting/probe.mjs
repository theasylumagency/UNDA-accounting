import http from 'node:http'
import assert from 'node:assert/strict'
// Invalid opaque envelope must be rejected before any network call.
const req=http.request({socketPath:'/run/unda-bank-v2.sock',method:'POST',path:'/read',signal:AbortSignal.timeout(8000)},res=>{
 let raw=''
 res.on('data',b=>raw+=b)
 res.on('end',()=>{assert.equal(JSON.parse(raw).error,'locked');console.log('UNDA_BANK_READER_OK')})
})
req.on('error',()=>{process.exitCode=1})
req.end(JSON.stringify({company:'0'.repeat(36),bank:'TBC',sealed:'invalid'}))
