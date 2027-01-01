const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const src=fs.readFileSync('web/actions.js','utf8')
const calls=[],prompts=[]
let confirm=false
const scope={statusNames:{global:'全局'},dirty:false,active:'core',busy:false,dialog:null,info:{saved:'demo'},frame:{setAttribute(){},removeAttribute(){}},message(){},
 ask:async(...a)=>{prompts.push(a);return confirm},
 rpc:async(method,args)=>calls.push([method,args.action,args.confirmDirect]),
 error:e=>{throw e},load:()=>{}}
vm.runInNewContext(src.slice(src.indexOf('async function perform'),src.indexOf('// Use the existing GL')),scope)
;(async()=>{
 await scope.perform('stop-direct');assert.equal(calls.length,0)
 assert.match(prompts[0][1],/真实公网出口/);assert.equal(prompts[0][2],'关闭并直连')
 confirm=true
 await scope.perform('stop-direct')
 assert.deepEqual(calls,[['update','stop-direct',true]])
 assert.equal(prompts.length,2)
 const core=fs.readFileSync('web/core.js','utf8')
 assert.match(core,/btn\('stop-direct', '关闭'/)
 const lua=fs.readFileSync('router/carbon.lua','utf8')
 assert.match(lua,/a\.confirmDirect~=true/)
 assert(!fs.readFileSync('router/carbon-proxy','utf8').includes('stop_direct'))
 assert(!fs.readFileSync('router/core-update','utf8').includes('stop_direct'))
 console.log('Explicit close confirmation, cancellation and maintenance separation OK')
})().catch(e=>{console.error(e);process.exitCode=1})
