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
      if(!profileList||profileList.selected!==s.profile||profileList.expires<Date.now()||profileList.saved!==s.saved){
        const list=await rpc('get_config',{version:'profiles'})
        if(active!==p||busy||dialog)return
        profileList={...list,saved:s.saved,expires:Date.now()+30000}
      }
      watchCore(s.coreUpdate)
      if(root.activeElement?.id==='file-choice'&&!s.coreUpdate?.busy)return
      show(core(s))
      bindChoice(s)
    }else show(home(s))
  } catch (e) {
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
