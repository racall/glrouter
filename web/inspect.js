let lastProtection=0
function syncProtection(s){
  info=s
  lastProtection=Date.now()
  const bar=q('#protection',root)
  if(!bar)return
  const locked=!!(s.pending||s.coreUpdate?.busy)
  syncFlag(s)
  const block=!s.enabled&&s.guard&&!s.firstRun
  const pending=s.saved!==s.active && !s.firstRun
  const alert=s.pending?'上一次切换尚未完成，请检查核心状态。':
    block?'代理已关闭，断网保护正在阻断外网直连。':
    s.enabled&&!s.running&&!s.coreUpdate?.busy?'代理核心未运行，请检查服务状态。':
    s.running&&(!s.guard||!s.hooks)?'转发保护或代理规则未加载，请检查核心。':''
  const buttons=block && !locked ? flex(btn('start','开启代理','power','primary')+btn('release','解除保护并直连','','stop')):''
  const html=(alert?div('<span>'+alert+'</span>'+buttons,'protect'):'')+
    (pending&&active!=='core'?div('配置已保存，尚未生效。'+(active==='edit'&&s.enabled&&!locked&&!alert&&edit?.ref===s.saved?btn('reload','应用已保存配置'):'请在核心管理中核对。'),'protect waiting'):'')
  if(bar.dataset.state!==html){bar.innerHTML=html;bar.dataset.state=html}
}
async function readLines(s){
  const box=q('#live-lines',root)
  if(!box||s.firstRun)return
  const rev=box.rev=(box.rev||0)+1
  try{
    const v=await rpc('get_status',{inspect:'lines'})
    if(!box.isConnected||box.rev!==rev)return
    if(!Array.isArray(v.lines)){box.textContent='';return}
    const current=v.confirmed&&s.running&&s.hooks&&s.guard&&s.selected===v.selected&&!s.pending
    const stamp=Date.parse(v.when)
    const recent=current&&Number.isFinite(stamp)&&v.clock*1000>=stamp&&v.clock*1000-stamp<300000
    const note=recent?(v.delay>0?'最近测得 '+v.delay+' ms':'最近测试失败'):'暂无近期测速'
    const list=v.lines.map(n=>{
      const selected=n.name===v.selected
      const text=selected?(current?note:'尚未确认线路'):(current&&v.mode==='global'?'未放行 · 切换后放行':'未选用')
      return '<li class="'+(selected?'selected-line':'')+'"><b>'+esc(n.name)+'</b><small>'+esc(n.kind.toUpperCase())+'</small><span>'+esc(text)+'</span></li>'
    }).join('')
    const html='<summary>当前配置 · '+v.lines.length+' 个节点</summary><ul>'+list+'</ul><small>仅显示核心最近 5 分钟的测速记录。可在控制面板手动测速。</small>'
    let details=q('details',box)
    if(!details){box.textContent='';details=document.createElement('details');details.open=v.lines.length<=5;box.append(details)}
    if(details.lastHTML!==html){details.innerHTML=html;details.lastHTML=html}
  }catch{if(box.isConnected&&box.rev===rev)box.textContent='节点状态暂不可用，导入功能仍可使用。'}
}
function inspectProcesses(sort){
  if(dialog||active!=='home')return
  const el=document.createElement('dialog')
  el.className='inspect'
  el.setAttribute('aria-labelledby','proc-title')
  const cols=[['name','进程名'],['pid','PID'],['cpu','CPU %','按整机所有核心总时间计算，首次采样后显示'],['rss','内存 MiB','常驻内存包含共享页。系统缓存可回收，请参考可用内存。'],['age','运行时长']]
  el.innerHTML='<div class="row"><h2 id="proc-title">系统进程</h2><button class="btn" data-close aria-label="关闭进程列表">关闭</button></div>'+
    '<div class="proc-info" aria-live="off"></div><div class="proc-tools"><input type="search" placeholder="搜索进程名或 PID" aria-label="搜索进程" autocomplete="off"><label><input type="checkbox"> 显示内核线程</label><button class="btn" data-pause>暂停刷新</button></div>'+
    '<div class="proc-msg" role="status"></div><div class="proc-scroll"><table><thead><tr>'+
    cols.map(([key,name,tip])=>'<th><button data-col="'+key+'" title="'+esc(tip||name)+'">'+'<span class="full">'+name+(tip?' ⓘ':'')+'</span><span class="mini">'+({cpu:'CPU',rss:'MiB',age:'时长'}[key]||name)+'</span><span class="arr"></span></button></th>').join('')+
    '</tr></thead><tbody>'+Array(6).fill('<tr><td colspan="5"><i class="proc-load"></i></td></tr>').join('')+'</tbody></table></div>'
  dialog=el
  frame.append(el)
  const get=s=>q(s,el), search=get('[type=search]'),kernel=get('[type=checkbox]'),body=get('tbody'),scroll=get('.proc-scroll')
  let prev,rows=[],ordered=[],dir=-1,paused=false,hover=false,chosen='',last='',err='',timeout,ctrl,stopped=false
  const ratio=(n,d)=>d>0&&n>=0?Math.min(100,100*n/d):null
  const pct=v=>v==null?'—':v.toFixed(1)+'%'
  const span=v=>[Math.floor(v/3600),Math.floor(v/60)%60,Math.floor(v)%60].map(x=>String(x).padStart(2,'0')).join(':')
  const mib=v=>(v/1024).toFixed(1)
  function draw(force=false){
    const lock=hover||!!chosen
    const term=search.value.trim().toLowerCase()
    const visible=rows.filter(x=>(kernel.checked||!x.kernel)&&(!term||x.name.toLowerCase().includes(term)||String(x.pid).includes(term)))
    if(lock&&!force&&ordered.length){
      const map=new Map(visible.map(x=>[x.key,x]))
      ordered=ordered.map(x=>map.get(x.key)||{...x,gone:true})
    }else ordered=visible.sort((x,y)=>{
      if(x[sort]==null||y[sort]==null)return (x[sort]==null)-(y[sort]==null)||x.pid-y.pid
      return dir*(sort==='name'?x.name.localeCompare(y.name):x[sort]-y[sort])||x.pid-y.pid
    })
    get('.proc-msg').innerHTML=err?esc(err)+(last?' · 数据截至 '+last:'')+' <button class="btn" data-retry>重试</button>':lock?'顺序已暂停 · 移出表格并取消选中后恢复':paused?'已暂停 · 数据截至 '+last:'只读 · 每 3 秒刷新'
    if(!prev){if(err)body.innerHTML='';return}
    get('.proc-info').textContent='进程 '+(prev.clipped?'≥':'')+rows.length+'（显示 '+visible.length+'） · CPU '+pct(prev.cpu)+' · 内存 '+pct(100*(1-prev.avail/prev.mem))+'（可用 '+mib(prev.avail)+' MiB） · 负载 '+prev.load
    for(const b of el.querySelectorAll('[data-col]')){
      const on=b.dataset.col===sort
      q('.arr',b).textContent=on?(dir<0?'↓':'↑'):''
      b.parentElement.setAttribute('aria-sort',on?(dir<0?'descending':'ascending'):'none')
    }
    body.innerHTML=ordered.map(x=>{
      const tag=x.state==='Z'?'僵尸':x.name==='sing-box'?'代理核心':['dnsmasq','netifd','nginx','hostapd','procd'].includes(x.name)?'系统':''
      const name=x.name.length>23&&chosen!==x.key?x.name.slice(0,12)+'…'+x.name.slice(-9):x.name
      const high=count=>count>=3?'<small class="heavy">持续偏高</small>':''
      return '<tr data-key="'+x.key+'" class="'+(x.key===chosen?'marked':'')+'"><td title="'+esc(x.name)+'">'+esc(name)+(tag?'<small>'+tag+'</small>':'')+'</td><td>'+x.pid+'</td>'+
        (x.gone?'<td colspan="3">已退出</td>':'<td>'+pct(x.cpu)+high(x.hot)+'</td><td>'+mib(x.rss)+high(x.big)+'</td><td>'+span(x.age)+'</td>')+'</tr>'
    }).join('')||'<tr><td colspan="5">没有匹配的进程</td></tr>'
  }
  async function sample(){
    clearTimeout(timeout)
    if(stopped||!el.isConnected||document.hidden||paused||ctrl)return
    ctrl=new AbortController()
    const deadline=setTimeout(()=>ctrl?.abort(),4500)
    try{
      const data=await rpc('get_status',{inspect:'processes'},ctrl.signal)
      if(stopped||document.hidden||paused)return
      if(!Array.isArray(data.items))throw Error()
      const delta=prev?data.total-prev.total:0
      const prior=new Map(rows.map(x=>[x.key,x]))
      data.cpu=prev?ratio(delta-data.idle+prev.idle,delta):null
      rows=data.items.map(x=>{
        const key=x.pid+'-'+x.start,old=prior.get(key)
        const cpu=old?ratio(x.ticks-old.ticks,delta):null
        return {...x,key,cpu,age:Math.max(0,data.up-x.start/100),hot:cpu>50?(old?.hot||0)+1:0,big:x.rss>data.mem/5?(old?.big||0)+1:0}
      })
      prev=data;last=new Date().toLocaleTimeString('zh-CN',{hour12:false});err=''
    }catch{if(!stopped&&!paused&&!document.hidden)err=prev?'刷新失败':'无法读取进程列表'}
    finally{
      clearTimeout(deadline);ctrl=null
      if(!stopped&&!paused&&!document.hidden&&el.isConnected){draw();timeout=setTimeout(sample,3000)}
    }
  }
  function cleanup(){
    if(stopped)return
    stopped=true;clearTimeout(timeout);ctrl?.abort()
    document.removeEventListener('visibilitychange',resume)
    window.removeEventListener('pagehide',close)
    observer.disconnect()
    el.remove()
    if(dialog===el)dialog=null
  }
  function close(){el.close();cleanup()}
  function resume(){if(document.hidden||paused){clearTimeout(timeout);ctrl?.abort()}else sample()}
  const observer=new MutationObserver(()=>{if(!el.isConnected)cleanup()})
  observer.observe(document.body,{childList:true,subtree:true})
  el.onclose=cleanup
  el.oncancel=e=>{e.preventDefault();if(search.value){search.value='';chosen='';draw(true)}else close()}
  el.onkeydown=e=>{if(e.key==='Escape'&&search.value){e.preventDefault();search.value='';chosen='';draw(true)}}
  el.onclick=e=>{
    const b=e.target.closest('button'),tr=e.target.closest('tr[data-key]')
    if(e.target===el){const r=el.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}
    if(tr){chosen=tr.dataset.key===chosen?'':tr.dataset.key;draw();return}
    if(!b)return
    if(b.hasAttribute('data-close'))return close()
    if(b.hasAttribute('data-pause')){paused=!paused;b.textContent=paused?'继续刷新':'暂停刷新';draw();resume()}
    if(b.hasAttribute('data-retry')){paused=false;get('[data-pause]').textContent='暂停刷新';sample()}
    if(b.dataset.col){dir=sort===b.dataset.col?-dir:-1;sort=b.dataset.col;chosen='';draw(true)}
  }
  search.oninput=kernel.onchange=()=>{chosen='';scroll.scrollTop=0;draw(true)}
  scroll.onmouseenter=()=>{hover=true;draw()}
  scroll.onmouseleave=()=>{hover=false;draw()}
  document.addEventListener('visibilitychange',resume)
  window.addEventListener('pagehide',close)
  el.showModal();sample()
}

let flagTimer,flagRequest,flagKey,flagEpoch=0
let flagSample
function currentDelay(s){
  if(!s?.running||s.mode==='direct')return ''
  const fresh=flagSample&&s.healthKey&&s.healthKey===flagSample.key
  if(!fresh)return '检测中…'
  const {state,delay}=flagSample
  if(state==='pass'&&Number.isFinite(delay)&&delay>0)return delay+' ms'
  return ({fail:'检测失败',blocked:'未就绪',pending:'检测中…'})[state]||'—'
}
function showFlag(state,delay){
  flagSample={state,delay,key:flagKey}
  const target=q('#current-delay',root)
  if(target)target.textContent=currentDelay(info)
  const marker=q('.cb-nav i[data-flag]')
  if(!marker)return
  const label={
    off:'sing-box 已关闭',
    pass:'sing-box 运行中，当前节点可用 · '+delay+' ms',
    fail:'sing-box 运行中，当前节点连通性测试失败',
    blocked:'sing-box 运行中，转发规则未就绪',
    direct:'直连模式，未使用代理节点',
    pending:'正在检查代理状态',
    unknown:'暂时无法读取代理状态'
  }[state]||'正在检查代理状态'
  marker.setAttribute('role','img')
  marker.setAttribute('aria-label',label)
  marker.title=label
  marker.dataset.state=state
  marker.classList.toggle('ok',state==='pass')
  marker.style.background=state==='off'?'#e0505b':state==='pass'?'#20c88b':['pending','unknown'].includes(state)?'transparent':'#989eae'
  marker.style.boxShadow=['pending','unknown'].includes(state)?'inset 0 0 0 1px currentColor':''
}
function stopFlag(){
  clearTimeout(flagTimer)
  flagEpoch++
  flagRequest?.abort()
  flagRequest=null
}
function queueFlag(wait=0){
  clearTimeout(flagTimer)
  if(!document.hidden&&host?.isConnected)flagTimer=setTimeout(measureFlag,wait)
}
async function measureFlag(){
  if(document.hidden||!host?.isConnected||flagRequest)return
  const epoch=flagEpoch,controller=flagRequest=new AbortController()
  const limit=setTimeout(()=>controller.abort(),11500)
  let next=10000
  try{
    const health=await rpc('get_status',{inspect:'health'},controller.signal)
    if(epoch!==flagEpoch||!host?.isConnected)return
    if(!health.state){showFlag('unknown');return}
    flagKey=health.key
    showFlag(health.state,health.delay)
    next=health.state==='pending'?2500:health.state==='pass'?30500:10500
    if(active==='nodes'&&info?.healthKey===flagKey&&!busy)readLines(info)
  }catch{if(epoch===flagEpoch)showFlag('unknown')}
  finally{
    clearTimeout(limit)
    if(epoch===flagEpoch){flagRequest=null;queueFlag(next)}
  }
}
function syncFlag(s){
  if(!q('.cb-nav i[data-flag]'))return
  const key=s.healthKey||''
  const instant=!s.running?'off':s.mode==='direct'?'direct':s.pending?'pending':!s.guard||!s.hooks?'blocked':''
  const shown=q('.cb-nav i[data-flag]').dataset.state
  if(instant){
    if(shown!==instant||key!==flagKey){stopFlag();flagKey=key;showFlag(instant);queueFlag(10000)}
  }else if(flagKey!==key||['blocked','direct','off'].includes(shown)){
    stopFlag();flagKey=key;showFlag('pending');queueFlag()
  }
}
document.addEventListener('visibilitychange',()=>{
  stopFlag()
  if(!document.hidden){showFlag('pending');queueFlag()}
})
window.addEventListener('pagehide',stopFlag)
window.addEventListener('pageshow',e=>{if(e.persisted)queueFlag()})
