const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const text=file=>fs.readFileSync(file,'utf8')
const bar={dataset:{}},box={isConnected:true,append(el){this.details=el}}
let stamp=600, running=true, delay=410, calls=0
const scope={root:{},active:'home',statusNames:{global:'全局'},q:(s,node)=>s==='#protection'?bar:s==='#live-lines'?box:node?.details,
 window:{addEventListener(){}},document:{addEventListener(){},createElement:()=>({})},btn:k=>k,div:s=>s,flex:s=>s,esc:x=>String(x).replaceAll('<','&lt;'),
 rpc:async(k,a)=>{
  assert.equal(k,'get_status');assert.equal(a.inspect,'lines');calls++
  return {clock:660,when:new Date(stamp*1000).toISOString(),delay,confirmed:running,mode:'global',selected:'<demo>',
    lines:[{name:'<demo>',kind:'vless'},{name:'two',kind:'anytls'}]}
 }}
vm.runInNewContext('let info;'+text('web/inspect.js'),scope)
;(async()=>{
 const state={selected:'<demo>',guard:true,hooks:true,running:true,enabled:true,saved:'one',active:'one'}
 scope.syncProtection(state);assert.equal(bar.innerHTML,'')
 scope.syncProtection({...state,enabled:false,running:false})
 assert.match(bar.innerHTML,/断网保护/);assert.match(bar.innerHTML,/release/)
 scope.syncProtection({...state,enabled:false,running:false,firstRun:true})
 assert.equal(bar.innerHTML,'');await scope.readLines({firstRun:true});assert.equal(calls,0)
 scope.syncProtection({...state,active:'two'});assert.match(bar.innerHTML,/尚未生效/)
 scope.syncProtection({...state,pending:true});assert.doesNotMatch(bar.innerHTML,/release/)
 await scope.readLines(state)
 const rendered=()=>box.details.innerHTML
 assert.match(rendered(),/410 ms/);assert.match(rendered(),/未放行/);assert.doesNotMatch(rendered(),/<demo>/)
 stamp=300;await scope.readLines(state);assert.doesNotMatch(rendered(),/410 ms/)
 stamp=800;await scope.readLines(state);assert.doesNotMatch(rendered(),/410 ms/)
 stamp=600;delay=0;await scope.readLines(state);assert.match(rendered(),/最近测试失败/)
 running=false;await scope.readLines(state);assert.doesNotMatch(rendered(),/最近测试失败|未放行/)
 const lua=text('router/carbon.lua')
 const inspect=lua.slice(lua.indexOf('local function process_snapshot'),lua.indexOf('local function line_snapshot'))
 assert(inspect.includes('fs.dir("/proc")'));assert(!/cmdline|environ|os.execute|io.popen/.test(inspect))
 assert(!/rpc\('update'/.test(text('web/inspect.js')))
 console.log('Read-only process fields, privacy, protection, first run and stale results OK')
})().catch(e=>{console.error(e);process.exitCode=1})

const line={running:true,mode:'global',healthKey:'sample'}
vm.runInNewContext("flagKey='sample';showFlag('pass',495)",scope)
assert.equal(scope.currentDelay(line),'495 ms')
assert.equal(scope.currentDelay({...line,healthKey:'other'}),'检测中…')
assert.equal(scope.currentDelay({...line,mode:'direct'}),'')
assert.equal(scope.currentDelay({...line,running:false}),'')
scope.showFlag('fail')
assert.equal(scope.currentDelay(line),'检测失败')
