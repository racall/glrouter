async function load() {
  if (!active || dialog || document.hidden || polling || busy) return
  if ((active==='edit'&&edit)||(active==='nodes'&&importer)){
    if(Date.now()-lastProtection<10000)return
    const container=q('#protection',root)
    polling=true
    try{
      const s=await rpc('get_status')
      if(container===q('#protection',root)){
        syncProtection(s)
        if(active==='nodes' && !busy)readLines(s)
      }
    }catch{if(container===q('#protection',root))lastProtection=0}
    finally{polling=false}
    return
  }
  const p = active
  polling = true
  try {
    if (active === 'nodes') {
      if (!importer) await openImport()
      return
    }
    if (active === 'edit') {
      await loadEditor()
      if (active === 'edit')
        rpc('get_status')
          .then((s) => {
            if (active === 'edit') syncProtection(s)
          })
          .catch(() => {})
      return
    }
    const s = await rpc('get_status')
    if (active !== p || dialog || busy) return
    const sys = s.sys,
      dt = sys.time - (old?.sys.time || 0),
      dc = sys.total - (old?.sys.total || 0)
    if (old && dc > 0) {
      s.cpu = Math.min(100, Math.max(0, Math.round(100 * (1 - (sys.idle - old.sys.idle) / dc))))
      if (s.ticks != null && old.ticks != null && s.ticks >= old.ticks)
        s.use = ((100 * (s.ticks - old.ticks)) / dc).toFixed(1)
      if (dt > 0.2) {
        const r = [sys.rx - old.sys.rx, sys.tx - old.sys.tx]
        if (r.every((x) => x >= 0)) {
          lastRate = r.map((n) => (n * 8) / dt / 1e6)
          series.push(lastRate)
          series = series.slice(-61)
        }
      }
    }
    syncProtection(s)
    old = info = s

    const b = q('[data-cb="dashboard"]')
    if (b) b.disabled = !s.running
    const db = q('header [data-do="dashboard"]', root)
    if (db) db.disabled = !s.running
    if (p==='core') {
      syncLineTests(s)
      if(!profileList||profileList.selected!==s.profile||profileList.expires<Date.now()||profileList.saved!==s.saved){
        const list=await rpc('get_config',{version:'profiles'})
        if(active!==p||busy||dialog)return
        profileList={...list,saved:s.saved,expires:Date.now()+30000}
      }
      watchCore(s.coreUpdate)
      if(root.activeElement?.id==='file-choice'&&!s.coreUpdate?.busy){paintLineTests();return}
      const focus=root.activeElement?.dataset.do
      show(core(s))
      bindChoice(s)
      if(focus?.startsWith('diag_'))q('[data-do="'+CSS.escape(focus)+'"]',root)?.focus({preventScroll:true})
    }else show(home(s))
  } catch (e) {
    if(p==='core'&&active===p)resetLineTests('设备状态读取失败，请重新检测。')
    if (active === p && !edit)
      show(section(div(esc(e.message), 'errors') + btn('again', '重试', 'refresh-cw')))
  } finally {
    polling = false
    if(p!==active && active)load()
  }
}
function openDash() {
  window.open('/#/'+routes.dashboard, '_blank', 'noopener')
}
async function perform(k) {
  if (busy || dialog) return
  if(k.startsWith('diag_'))return runLineTests(k.slice(5))
  if(active==='core'&&typeof cancelLineTests==='function')cancelLineTests()
  if(k==='process:cpu'||k==='process:rss')return inspectProcesses(k.slice(8))
  if (k === 'dashboard') {
    openDash()
    return
  }
  if (k === 'core' || k === 'home' || k === 'edit' || k === 'nodes') {
    go(k)
    return
  }
  if (k === 'clients' || k === 'internet' || k === 'wireless') {
    go(k)
    return
  }
  if (k === 'again') {
    load()
    return
  }
  busy = true
  frame.setAttribute('aria-busy','true')
  let next
  try {
    if (k==='core_check'||k==='core_install'){await requestCoreUpdate(k);return}
    if (k === 'switch-file') {next=await manageProfiles(chosenProfile);return}
    if (active === 'nodes' && !['start','release'].includes(k)) {next=await importAction(k);return}
    if (active === 'edit' && !['start','release','reload'].includes(k)) {
      await editorAction(k)
      return
    }
    if (dirty && active==='edit')throw Error('请先保存或撤销当前修改。')
    let a = { action: k, ref: info?.saved }
    if (k.startsWith('node:') || k.startsWith('mode:')) {
      const mode = k.startsWith('mode:') ? k.slice(5) : info.mode,
        node = k.startsWith('node:') ? k.slice(5) : info.selected
      if (mode === info.mode && node === info.selected) return
      const text =
        mode === 'global'
          ? '全局仅连接所选节点，故障时阻断外网。'
          : mode === 'direct'
            ? '直连会暴露真实公网 IP。'
            : '规则命中的直连请求会使用真实公网 IP。'
      if (
        !(await ask(
          '切换至' + statusNames[mode] + ' · ' + node + '？',
          text + ' 现有连接将重新建立。',
          '切换',
        ))
      )
        return
      a = { action: 'select', mode, node }
    } else {
      const opt = {
        reload: ['重载已保存的配置？', '连接可能短暂中断。配置检查失败将保留当前运行版本。'],
        'stop-direct': ['关闭代理并恢复直连？', '将停止代理、关闭开机自启并解除断网保护。联网设备将使用真实公网出口，现有连接可能中断。', '关闭并直连'],
        release: ['解除断网保护？', '设备将可直接访问外网，使用真实公网出口。', '解除并直连'],
        start: ['开启代理？', info.firstRun?'将使用首个节点「'+info.firstNode+'」并启用开机自启。故障时阻断直连。':'加载已保存配置并启用开机自启。当前模式为' + statusNames[info.mode] + '。'],
        restart: ['重启代理？', '保持当前节点和已生效配置，连接将短暂中断。'],
      }
      if (!opt[k] || !(await ask(...opt[k]))) return
    }
    message('操作执行中…')
    if(k==='stop-direct')a.confirmDirect=true
    await rpc('update', a)
    old = null
    series = []
    lastRate = null
    lastProtection=0
    message(k==='stop-direct'?'代理已关闭，已恢复直连。':'操作成功。')
  } catch (e) {
    message('')
    await error(e)
  } finally {
    busy = false
    frame.removeAttribute('aria-busy')
    if(next && active !== next) go(next)
    else load()
  }
}
// Use the existing GL Vue Router and its authenticated home layout.
const routes={home:'device',core:'proxy-core',nodes:'proxy-nodes',edit:'proxy-edit',dashboard:'proxy-dashboard'}
const pageFor=to=>Object.keys(routes).find(k=>routes[k]===to?.name)||''
const sourceURL=new URL(location.href)
const oldPage=sourceURL.searchParams.get('carbon')
let initialPage=Object.hasOwn(routes,oldPage)?oldPage:Object.keys(routes).find(k=>sourceURL.hash==='#/'+routes[k])
let defaultHome=['','#/','#/login'].includes(sourceURL.hash)
if(oldPage){
  sourceURL.searchParams.delete('carbon')
  history.replaceState(history.state,'',sourceURL.href)
}
let glRouter
function bindRouter(){
  const r=q('#app')?.__vue__?.$router
  if(!r||r===glRouter||!r.addRoute)return
  glRouter=r
  const slot={render:h=>h('div',{class:'router-view'})}
  for(const name of Object.values(routes)){
    if(!r.getRoutes().some(x=>x.name===name))
      r.addRoute('home',{name,path:name,meta:{needAuth:true},component:slot})
  }
  r.beforeEach((to,from,next)=>{
    if(!host?.isConnected||!active||to.name==='login'||active===pageFor(to))return next()
    if(dialog){q('button',dialog)?.focus();return next(false)}
    if((dirty||busy)&&!confirm('有未保存的编辑或正在进行的操作，确定离开？'))return next(false)
    next()
  })
  r.afterEach(to=>{
    const p=pageFor(to)
    if(p==='dashboard')return location.replace(panelUrl())
    if(host?.isConnected && active!==p)renderPage(p)
  })
}
function go(p,method='push'){
  if(p==='dashboard')return openDash()
  if(!glRouter)return
  const name=routes[p]||p
  if(glRouter.currentRoute.name===name){
    if(active!==p && routes[p])renderPage(p)
    return
  }
  glRouter[method]({name})
}
function startPage(){
  bindRouter()
  if(!glRouter)return
  const route=glRouter.currentRoute
  const p=initialPage || pageFor(route) || (defaultHome && safe && route.name==='internet'?'home':'')
  initialPage=null
  defaultHome=false
  if(p && p!==pageFor(route))go(p,'replace')
  else if(p==='dashboard')location.replace(panelUrl())
  else renderPage(p)
}
function renderPage(p){
  resetLineTests()
  if(dialog?.tagName==='DIALOG')dialog.close()
  profileList=null
  chosenProfile=''
  importer=null
  clearInterval(timer)
  clearTimeout(updateTimer)
  serial++
  old = null
  series = []
  lastRate = null
  edit = null
  dirty = false
  notice = ''
  active = p
  document.body.classList.remove('cb-expanded')
  if (p) {
    for (const menu of document.querySelectorAll('.aside-wrapper .el-submenu.is-opened>.el-submenu__title'))
      menu.click()
    if (p === 'core' || p === 'edit' || p === 'nodes') {
      q('.sub', menuEl).hidden = false
      q('[data-cb=group]', menuEl).setAttribute('aria-expanded', 'true')
    }
  }

  host.classList.toggle('cb-editing', p === 'edit')
  frame.classList.toggle('editing', p === 'edit')
  host.parentNode.classList.toggle('cb-here', !!p)
  host.hidden = !p
  host.style.display = p ? 'block' : 'none'
  document.querySelectorAll('[data-cb]').forEach((b) => b.classList.toggle('selected', b.dataset.cb === p))
  document.body.classList.toggle('cb-custom', !!p)
  if (!p) {
    frame.innerHTML = ''
    return
  }
  host.parentNode.scrollTop = 0
  heading()
  show(div('正在读取设备状态…', 'muted'))
  load()
  timer = setInterval(load, 2000)
}

// Keep candidates and the comparison address local to this invocation.
function candidateIP(raw) {
  if(typeof raw!=='string')return null
  let ip=raw.toLowerCase()
  if(ip.endsWith('.local')||ip.endsWith('.local.'))return ''
  if(ip.includes(':')){
    try { ip=new URL('http://['+ip+']/').hostname.slice(1,-1) } catch { return null }
    const mapped=ip.match(/^::ffff:([a-f0-9]+):([a-f0-9]+)$/)
    if(mapped){
      const octets=mapped.slice(1).flatMap(v=>[parseInt(v,16)>>8,parseInt(v,16)&255])
      return candidateIP(octets.join('.'))
    }
    if(/^[23][a-f\d]{3}:/.test(ip)&&!ip.startsWith('2001:db8:'))return ip
    return ''
  }
  const parts=ip.split('.')
  if(parts.length!==4||!parts.every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&Number(n)<256))return null
  const [a,b,c]=parts.map(Number)
  if(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||
    a===100&&b>=64&&b<=127||a===192&&b===168||a===192&&b===0&&(c===0||c===2)||
    a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113)return ''
  return ip
}
function rtcResult(expected,signal){
  if(!candidateIP(expected)||expected.includes(':'))throw Error()
  return new Promise(resolve=>{
    let pc,timer,done=false,matched=false,unknown=false,mismatch=false
    const stop=()=>finish(false)
    function finish(complete){
      if(done)return
      done=true
      clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      if(pc){pc.onicecandidate=pc.onicegatheringstatechange=null;pc.close()}
      if(mismatch)return resolve(['warn','出口不一致','发现其他公网地址，存在泄露风险。'])
      if(!complete||unknown||!matched)return resolve(['idle','无法确认',
        !complete?'浏览器不支持或收集未完成。':unknown?'部分候选地址无法识别。':'未取得公网反射地址。'])
      resolve(['good','出口一致','本次公网候选均匹配代理出口。'])
    }
    if(signal.aborted)return stop()
    signal.addEventListener('abort',stop,{once:true})
    timer=setTimeout(stop,8500)
    try{
      pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]})
      pc.onicecandidate=({candidate:c})=>{
        if(!c)return finish(true)
        if(c.candidate==='')return
        const fields=(c.candidate||'').trim().split(/\s+/)
        const type=c.type||fields[7]
        if(!type){unknown=true;return}
        if(type!=='host'&&type!=='srflx')return
        const ip=candidateIP(c.address||fields[4])
        if(ip===null)unknown=true
        else if(ip&&ip!==expected)mismatch=true
        else if(ip===expected&&type==='srflx')matched=true
      }
      pc.onicegatheringstatechange=()=>{
        if(pc.iceGatheringState==='complete')finish(true)
      }
      pc.createDataChannel('probe')
      pc.createOffer().then(offer=>{if(!done)return pc.setLocalDescription(offer)}).catch(stop)
    }catch{stop()}
  })
}
function diagnosticResult(item,r,signal){
  const country=v=>typeof v==='string'&&/^[A-Z]{2}$/.test(v)&&v!=='ZZ'
  if(item==='rtc')return rtcResult(r.ip,signal)
  if(item==='dns'){
    if(!country(r.country))throw Error()
    const regions=Array.isArray(r.regions)?r.regions.filter(country).slice(0,3):[]
    const mismatch=regions.some(v=>v!==r.country)
    const few=regions.length<3
    return [mismatch?'warn':few?'idle':'good',mismatch?'地区不一致':few?'样本不足':'地区一致',
      '出口 '+r.country+' · DNS '+(regions.join(' / ')||'—')+(few?' · 样本不足 '+regions.length+'/3':'')]
  }
  const scores=['ipquery','proxycheck'].map(provider=>{
    const source=provider==='ipquery'?'IPQuery':'proxycheck.io'
    const flags={vpn:'VPN',proxy:'代理',tor:'Tor',datacenter:'数据中心'}
    if(provider==='proxycheck')flags.compromised='疑似失陷'
    const v=r[provider]
    if(!Number.isFinite(v?.score)||v.score<0||v.score>100||Object.keys(flags).some(k=>typeof v[k]!=='boolean'))
      return {source,score:'服务不可用'}
    const tags=Object.keys(flags).filter(k=>v[k]).map(k=>flags[k])
    return {source,score:v.score+' / 100',tags:tags.join(' / ')||'未标记风险类型'}
  })
  return ['plain','', (country(r.country)?'出口 '+r.country+' · ':'')+'风险分越低越好，两家标准不同。',scores]
}
function paintLineTests(){
  const el=active==='core'&&q('#line-tests',root)
  if(el)el.innerHTML=linePanel(info)
}
function cancelLineTests(){
  if(!lineState.job)return
  lineState.job.controller.abort()
  lineState.job=null
  lineState.note='已停止，未完成的检测不计入结果。'
  paintLineTests()
}
async function runLineTests(which){
  if(active!=='core'||document.hidden)return
  if(which==='cancel')return cancelLineTests()
  const s=info,line=lineIdentity(s)
  if(!line||line!==lineState.line||lineState.job||(which!=='delay'&&s.mode!=='global'))return
  if(which!=='all'&&!Object.hasOwn(lineTests,which))return
  const queue=which==='all'?Object.keys(lineTests):[which]
  const job=lineState.job={controller:new AbortController(),queue}
  const signal=job.controller.signal
  lineState.note=''
  for(const k of queue)delete lineState.results[k]
  const valid=()=>lineState.job===job&&!signal.aborted&&!document.hidden&&active==='core'&&
    lineIdentity(info)===line&&host?.isConnected
  async function sample(){
    const c=new AbortController(),stop=()=>c.abort()
    const timeout=setTimeout(stop,25000)
    signal.addEventListener('abort',stop,{once:true})
    try{
      const r=await rpc('update',{action:'diag_'+job.item,ref:s.healthKey},c.signal)
      if(!valid()||c.signal.aborted||!r?.ok)throw Error()
      if(r.key!==s.healthKey)throw Error('线路已切换')
      return r
    }finally{
      clearTimeout(timeout)
      signal.removeEventListener('abort',stop)
    }
  }
  try{
    while(queue.length&&valid()){
      const item=job.item=queue.shift()
      job.progress='检测中…'
      paintLineTests()
      let result
      try{
        if(item==='delay'){
          const delays=[]
          for(let n=1;n<=3;n++){
            job.progress='检测中 '+n+'/3'
            paintLineTests()
            const {delay}=await sample()
            if(!Number.isFinite(delay)||delay<=0)throw Error()
            delays.push(delay)
          }
          const median=[...delays].sort((a,b)=>a-b)[1]
          result=['plain',median+' ms','3 次中位数 · '+delays.join(' / ')+' ms']
        }else result=await diagnosticResult(item,await sample(),signal)
      }catch(e){
        if(!valid())break
        if(/^线路(已切换|或保护|发生变化)|^切换尚未完成/.test(e?.message)){
          resetLineTests('线路已变化，请确认当前节点后重测。')
          paintLineTests()
          break
        }
        if(item==='dns'&&e?.message==='未获取到递归解析器地区。')
          result=['idle','样本不足','未获得有效地区，请稍后重试。']
        else if(item==='ip'&&e?.message==='两家风险服务均无有效结果，请稍后重试。')
          result=diagnosticResult(item,{})
        else result=['idle','检测失败','请检查线路或稍后重试。']
      }
      if(!valid())break
      const [tone,value,detail,scores]=result
      lineState.results[item]={tone,value,detail,scores,time:Date.now()}
    }
  }finally{
    if(lineState.job===job){lineState.job=null;paintLineTests()}
  }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelLineTests()})
window.addEventListener('pagehide',cancelLineTests)
