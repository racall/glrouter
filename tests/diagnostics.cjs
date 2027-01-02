// Offline only. Set PLAYWRIGHT_MODULE to the local playwright or playwright-core package for layout tests.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const read=f=>fs.readFileSync(path.join(__dirname,'../web',f),'utf8')
const icons=read('icons.json')
const base=read('base.js')
const controls=base.slice(base.indexOf('const q '),base.indexOf('function panelUrl'))
const scripts=['update','core','nodes','actions'].map(f=>read(f+'.js')).join('\n')
const fixture={enabled:true,running:true,mode:'global',selected:'Example',healthKey:'demo',
  active:'v1',saved:'v1',profile:'demo',profileName:'默认配置',guard:true,hooks:true,
  coreVersion:'1.14.13',age:5600,rss:51324,use:'1.2',sys:{time:500,total:100,idle:56,rx:1000,tx:1800}}
const sample={
  delay:{delay:105},dns:{country:'US',regions:['US','US','US']},
  rtc:{ip:'8.8.8.8'},ip:{country:'US',ipquery:{score:0,vpn:true,proxy:false,tor:false,datacenter:true},
    proxycheck:{score:89,vpn:false,proxy:true,tor:false,datacenter:true,compromised:true}}}
const events={},el={},calls=[]
let change,queue=[],closed=0,waiting=false,silent=false,running=0,clock=1000
const loadUI=`const icons=${icons};\n`+controls+'\n'+scripts+`
profileList={profiles:[{id:'demo',name:'默认配置'}],selected:'demo',expires:1e10,saved:'v1'}
const currentDelay=()=> '43 ms'
`
const scope={URL,AbortController,Date:{now:()=>clock},setTimeout:(fn,ms)=>setTimeout(fn,ms===8500?30:200),clearTimeout,
  active:'core',info:{...fixture},busy:false,dialog:null,host:{isConnected:true},root:{},
  document:{hidden:false,addEventListener:(name,fn)=>{events[name]=fn}},
  window:{addEventListener:(name,fn)=>{events[name]=fn}},location:{href:'http://localhost/#/proxy-core'},
  async rpc(method,args,signal){
    assert.equal(method,'update')
    assert.deepEqual(Object.keys(args).sort(),['action','ref'])
    assert.equal(args.ref,scope.info.healthKey)
    const k=args.action.slice(5)
    assert(Object.hasOwn(sample,k))
    calls.push(k)
    assert.equal(++running,1)
    try{
      if(waiting)await new Promise((_,reject)=>signal.addEventListener('abort',reject,{once:true}))
      const r=change?change(k):sample[k]
      return {ok:true,key:args.ref,...r}
    }finally{running--}
  },
  RTCPeerConnection:class{
    constructor(o){assert.equal(o.iceServers[0].urls,'stun:stun.cloudflare.com:3478')}
    createDataChannel(){}
    async createOffer(){return {}}
    async setLocalDescription(){
      for(const c of queue)this.onicecandidate?.({candidate:c})
      if(!silent)this.onicecandidate?.({candidate:null})
    }
    close(){closed++}
  }}
const ctx=vm.createContext(scope)
const run=s=>vm.runInContext(s,ctx)
scope.el=el
run(loadUI+'\nroot.querySelector=()=>el')
const html=()=>run('core(info)')
const click=k=>scope.perform('diag_'+k)
const status=(patch={})=>{scope.info={...fixture,...patch};return html()}
const host=address=>({type:'host',address})
const srflx=address=>({type:'srflx',address})
async function functional(){
  assert.match(html(),/线路检测/)
  assert.equal(calls.length,0)
  for(const patch of [{enabled:false},{running:false},{hooks:false},{guard:false},{pending:true},{healthKey:''},
    {coreUpdate:{busy:true}},{mode:'direct'}]){
    status(patch)
    await click('all');await click('delay');await click('rtc')
  }
  assert.equal(calls.length,0)
  status({mode:'rule'})
  for(const k of ['all','dns','rtc','ip','__proto__'])await click(k)
  assert.equal(calls.length,0)
  await click('delay')
  assert.match(html(),/105 ms/)
  assert.deepEqual(calls.splice(0),['delay','delay','delay'])
  status()
  let times=[120,50,100]
  change=k=>k==='delay'?{delay:times.shift()}:sample[k]
  queue=[host('127.0.0.1'),host('192.168.1.2'),host('100.64.0.1'),host('node.local'),host('fe80::1'),host('fd23::1'),srflx(sample.rtc.ip)]
  await click('all')
  assert.deepEqual(calls.splice(0),['delay','delay','delay','dns','rtc','ip'])
  assert.match(html(),/100 ms/)
  for(const t of ['地区一致','出口一致','0 / 100','数据中心'])assert(html().includes(t))
  assert(!html().includes(sample.rtc.ip))
  assert.equal(closed,1)
  change=null
  for(const [list,summary] of [
    [[], '无法确认'], [[host('device.local')],'无法确认'],[[host(sample.rtc.ip)],'无法确认'],
    [[srflx('10.0.0.1')],'无法确认'],[[srflx('1.1.1.1')],'出口不一致'],
    [[srflx(sample.rtc.ip),host('2606:4700:4700::1111')],'出口不一致'],
    [[srflx(sample.rtc.ip),host('::ffff:1.1.1.1')],'出口不一致'],
    [[{candidate:'candidate:1 1 udp 10 8.8.8.8 5099 typ srflx raddr 0.0.0.0 rport 0'}],'出口一致'],
    [[srflx(sample.rtc.ip),host('bad<address>')],'无法确认']]){
    queue=list
    await click('rtc')
    assert(html().includes(summary),summary)
    assert(!/8\.8\.8\.8|1\.1\.1\.1|2606:|device.local|bad<address>/.test(html()))
  }
  const peer=scope.RTCPeerConnection
  scope.RTCPeerConnection=undefined
  await click('rtc')
  assert.match(html(),/无法确认/)
  scope.RTCPeerConnection=peer
  silent=true;queue=[srflx(sample.rtc.ip)]
  await click('rtc')
  assert.match(html(),/无法确认/)
  const count=closed
  const inflight=click('rtc')
  await new Promise(resolve=>setImmediate(resolve))
  await click('cancel');await inflight
  assert.equal(closed,count+1)
  assert.match(html(),/已停止/)
  silent=false
  for(const [regions,label] of [[['US','US'],'样本不足'],[['TW','US','US'],'地区不一致'],[['US','<img>'],'样本不足'],[[], '样本不足']]){
    change=()=>({country:'US',regions})
    await click('dns')
    assert(html().includes(label))
    assert(!html().includes('<img>'))
  }
  change=()=>sample.ip
  await click('ip')
  assert.match(html(),/IPQuery.*0 \/ 100.*proxycheck.io.*89 \/ 100.*疑似失陷/)
  assert.doesNotMatch(html(),/44.5 \/ 100/)
  for(const provider of ['ipquery','proxycheck']){
    for(const value of [null,undefined,{...sample.ip[provider],score:101},{...sample.ip[provider],score:-1},
      {...sample.ip[provider],score:'<img>'},{...sample.ip[provider],tor:undefined}]){
      change=()=>({...sample.ip,country:'<svg>',[provider]:value})
      await click('ip')
      assert.equal(html().match(/服务不可用/g)?.length,1)
      assert(html().includes(provider==='ipquery'?'89 / 100':'0 / 100'))
      assert(!html().includes('<img>'))
    }
  }
  change=()=>({})
  await click('ip')
  assert.equal(html().match(/服务不可用/g)?.length,2)
  change=()=>{throw Error('两家风险服务均无有效结果，请稍后重试。')}
  await click('ip')
  assert.equal(html().match(/服务不可用/g)?.length,2)
  change=()=>{throw Error('未获取到递归解析器地区。')}
  await click('dns')
  assert.match(html(),/样本不足/)
  calls.length=0
  change=()=>({key:'wrong',delay:44})
  await click('all')
  assert.deepEqual(calls,['delay'])
  assert.match(html(),/线路已变化/)
  change=null
  await click('delay')
  assert.match(html(),/105 ms/)
  clock+=300001
  assert.match(html(),/已过期/)
  assert.doesNotMatch(html(),/105 ms/)
  await click('ip')
  assert.doesNotMatch(status({healthKey:'next'}),/0 \/ 100/)
  status()
  waiting=true
  calls.length=0
  const pending=click('all')
  assert.match(html(),/检测中 1\/3/)
  await click('all')
  assert.deepEqual(calls,['delay'])
  status({running:false})
  await pending
  assert(!run('lineState.job'))
  status()
  const background=click('all')
  scope.document.hidden=true
  events.visibilitychange()
  await background
  scope.document.hidden=false
  assert(!run('lineState.job'))
  assert.equal(running,0)
  console.log('PASS manual only, mode/protection, sequential requests, median, 9 ICE cases, unsupported/timeout/abort, DNS samples, IP score, XSS, stale key, stop and expiry')
}
async function browser(){
  if(!process.env.PLAYWRIGHT_MODULE)return
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE)
  const chrome=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking']})
  try{
    const p=await chrome.newPage()
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    await p.route('**/*',route=>route.fulfill({status:200,contentType:'text/html',body:'<body style="margin:0"><div id="host"></div>'}))
    await p.goto('http://localhost/#/proxy-core')
    await p.addStyleTag({content:read('vendor/carbon-tokens.css')+'body{background:var(--cc-bg)}'})
    const css=['panel','workbench','home','nodes','update','inspect'].map(f=>read(f+'.css')).join('\n')
    await p.evaluate(({code,css,state,sample})=>{
      window.fixture=state;window.sample=sample
      const r=document.querySelector('#host').attachShadow({mode:'open'})
      r.innerHTML='<style>'+css+'</style><main class="v2"><div id="content"></div></main>'
      new Function('const root=document.querySelector("#host").shadowRoot,host=root.host;let info=window.fixture,active="core",busy=false,dialog=null,old=null,polling=false,edit=null;'+code+`
      const syncProtection=()=>{},show=h=>q('#content',root).innerHTML=h
      const rpc=async(method,args)=>{
        if(method==='get_status')return info
        if(method==='get_config')return profileList
        return {ok:true,key:info.healthKey,...window.sample[args.action.slice(5)]}
      }
      window.RTCPeerConnection=undefined
      root.addEventListener('click',e=>perform(e.target.closest('button').dataset.do))
      window.refresh=load
      show(core(info));bindChoice(info)
      `)()
    },{code:loadUI,css,state:fixture,sample})
    await p.locator('[data-do=diag_all]').click()
    await p.locator('#line-tests').getByText('地区一致').waitFor({timeout:3000})
    await p.evaluate(()=>window.refresh())
    assert((await p.locator('#line-tests').innerText()).includes('105 ms'))
    for(const dark of [false,true])for(const width of [320,375,440,730,900,1080,1440]){
      await p.setViewportSize({width,height:920})
      const overflow=await p.evaluate(dark=>{
        const root=document.querySelector('#host').shadowRoot
        document.documentElement.className=dark?'cb-night':'cb-day'
        root.querySelector('main').classList.toggle('dark',dark)
        const panel=root.querySelector('#line-tests')
        if(!getComputedStyle(panel).getPropertyValue('--cc-accent'))throw Error('theme missing')
        return [panel,...panel.querySelectorAll('div,button,small')].filter(el=>el.scrollWidth>el.clientWidth+2||
          el.getBoundingClientRect().right>innerWidth+1).map(el=>el.className)
      },dark)
      assert.deepEqual(overflow,[],width+'px: '+overflow.join(','))
    }
    assert.deepEqual(errors,[])
    console.log('PASS Chrome click, status redraw, light/dark layouts 320–1440 px (14 cases)')
  }finally{await chrome.close()}
}
functional().then(browser).catch(e=>{console.error(e);process.exitCode=1})
