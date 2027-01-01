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
// Use one rollup value per task. Never add RSS across related processes.
function processGroups(rows,term,kernel){
  const buckets=new Map()
  for(const x of rows){
    if(x.kernel&&!kernel)continue
    const id=(x.kernel?'k:':'u:')+x.name
    if(!buckets.has(id))buckets.set(id,[])
    buckets.get(id).push(x)
  }
  const groups=[]
  for(const [id,items] of buckets){
    const name=items[0].name
    const byPid=!!term&&!name.toLowerCase().includes(term)
    const matches=byPid?items.filter(x=>String(x.pid).includes(term)):items
    if(!matches.length)continue
    items.sort((a,b)=>a.pid-b.pid)
    const full=items.every(x=>Number.isFinite(x.pss))
    // Use a single metric for the whole group. Never present a partial sum.
    const metric=full?'pss':'rss'
    const mem=items.every(x=>Number.isFinite(x[metric]))?items.reduce((v,x)=>v+x[metric],0):null
    const cpu=items.every(x=>x.cpu!=null)?Math.min(100,items.reduce((v,x)=>v+x.cpu,0)):null
    groups.push({key:id,name,items,byPid,full,pid:items[0].pid,rss:mem,cpu,age:Math.max(...items.map(x=>x.age))})
  }
  return groups
}
function processState(state){
  return ({R:'运行',S:'休眠',D:'等待 I/O',T:'已暂停',t:'已暂停',Z:'僵尸',I:'空闲',X:'已退出'})[state]||state
}
function inspectProcesses(sort){
  if(dialog||active!=='home')return
  const el=document.createElement('dialog')
  el.className='inspect'
  el.setAttribute('aria-labelledby','proc-title')
  const cols=[['name','进程名'],['pid','PID'],['cpu','CPU %','按整机所有核心总时间计算，首次采样后显示'],['rss','内存 MiB','组内存优先合计 PSS，按比例分摊共享页。缺少 PSS 时合计 RSS，共享页可能重复计算。'],['age','运行时长','同名组显示运行最久的进程']]
  el.innerHTML='<div class="row"><h2 id="proc-title">系统进程</h2><button class="btn" data-close aria-label="关闭进程列表">关闭</button></div>'+
    '<div class="proc-info" aria-live="off"></div><div class="proc-tools"><input type="search" placeholder="搜索进程名或 PID" aria-label="搜索进程" autocomplete="off"><label><input type="checkbox"> 显示内核线程</label><button class="btn" data-pause>暂停刷新</button></div>'+
    '<div class="proc-msg" role="status"></div><div class="proc-scroll"><table><thead><tr>'+
    cols.map(([key,name,tip])=>'<th><button data-col="'+key+'" title="'+esc(tip||name)+'">'+'<span class="full">'+name+(tip?' ⓘ':'')+'</span><span class="mini">'+({cpu:'CPU',rss:'MiB',age:'时长'}[key]||name)+'</span><span class="arr"></span></button></th>').join('')+
    '</tr></thead><tbody>'+Array(6).fill('<tr><td colspan="5"><i class="proc-load"></i></td></tr>').join('')+'</tbody></table></div><div class="proc-foot">同名组显示 CPU 和内存合计。RSS 合计可能重复计算共享页，整机用量按系统统计。</div>'
  dialog=el
  frame.append(el)
  const get=s=>q(s,el), search=get('[type=search]'),kernel=get('[type=checkbox]'),body=get('tbody'),scroll=get('.proc-scroll')
  let prev,rows=[],ordered=[],dir=-1,paused=false,hover=false,chosen='',last='',err='',timeout,ctrl,stopped=false
  const ratio=(n,d)=>d>0&&n>=0?Math.min(100,100*n/d):null
  const pct=v=>v==null?'—':v.toFixed(1)+'%'
  const span=v=>[Math.floor(v/3600),Math.floor(v/60)%60,Math.floor(v)%60].map(x=>String(x).padStart(2,'0')).join(':')
  const mib=v=>(v/1024).toFixed(1)
  const expanded=new Set(),collapsedHits=new Set()
  function draw(force=false){
    const lock=hover||!!chosen
    const term=search.value.trim().toLowerCase()
    const groups=processGroups(rows,term,kernel.checked)
    const live=new Map(groups.map(g=>[g.key,g]))
    for(const k of expanded)if(!live.has(k)&&!term)expanded.delete(k)
    if(chosen&&!rows.some(x=>x.key===chosen))chosen=''
    if(lock&&!force&&ordered.length){
      ordered=ordered.map(g=>live.get(g.key)||{...g,gone:true})
    }else ordered=groups.sort((x,y)=>{
      if(x[sort]==null||y[sort]==null)return (x[sort]==null)-(y[sort]==null)||x.pid-y.pid
      return dir*(sort==='name'?x.name.localeCompare(y.name):x[sort]-y[sort])||x.pid-y.pid
    })
    const msg=err?esc(err)+(last?' · 数据截至 '+last:'')+' <button class="btn" data-retry>重试</button>':paused?'已暂停 · 数据截至 '+last:lock?'顺序已暂停 · 移出表格并取消选中后恢复':'只读 · 每 3 秒刷新'
    const notice=get('.proc-msg')
    if(notice.innerHTML!==msg)notice.innerHTML=msg
    if(!prev){if(err)body.innerHTML='';return}
    const count=groups.reduce((n,g)=>n+g.items.length,0)
    get('.proc-info').textContent='进程 '+(prev.clipped?'≥':'')+rows.length+'（显示 '+count+' 个，'+groups.length+' 组） · CPU '+pct(prev.cpu)+' · 内存 '+pct(100*(1-prev.avail/prev.mem))+'（可用 '+mib(prev.avail)+' MiB） · 负载 '+prev.load
    for(const b of el.querySelectorAll('[data-col]')){
      const on=b.dataset.col===sort
      q('.arr',b).textContent=on?(dir<0?'↓':'↑'):''
      b.parentElement.setAttribute('aria-sort',on?(dir<0?'descending':'ascending'):'none')
    }
    const mem=v=>v==null?'—':mib(v)
    const high=count=>count>=3?'<small class="heavy">持续偏高</small>':''
    const fields=(x,value,marker='')=>'<td>'+pct(x.cpu)+high(x.hot)+'</td><td>'+marker+mem(value)+high(x.big)+'</td><td>'+span(x.age)+'</td>'
    const label=x=>x.state==='Z'?'僵尸':x.name==='sing-box'?'代理核心':['dnsmasq','netifd','nginx','hostapd','procd'].includes(x.name)?'系统':''
    const selected=root.activeElement?.closest('tr[data-group]')?.dataset.group
    const top=scroll.scrollTop
    body.innerHTML=ordered.map(g=>{
      const group=g.items.length>1
      const open=group&&(g.byPid?!collapsedHits.has(g.key):expanded.has(g.key))
      const first=g.items[0],tag=label(group?g:first)
      const name=g.name.length>23&&!open&&chosen!==first.key?g.name.slice(0,12)+'…'+g.name.slice(-9):g.name
      const badge=tag?'<small>'+tag+'</small>':''
      if(g.gone)return '<tr><td>'+esc(name)+'</td><td colspan="4">已退出</td></tr>'
      const child=(x)=>{
        const role=g.name==='nginx'&&group?(g.items.some(y=>y.pid===x.ppid)?'工作进程':g.items.some(y=>y.ppid===x.pid)?'主进程':''):''
        const details=[processState(x.state),x.threads?x.threads+' 线程':'',Number.isInteger(x.ppid)?'父 PID '+x.ppid:''].filter(Boolean).join(' · ')
        const picked=x.key===chosen
        const hit=g.byPid&&String(x.pid).includes(term)
        return '<tr data-key="'+esc(x.key)+'" class="'+(group?'subproc ':'')+(picked?'marked ':'')+(hit?'pid-hit':'')+'"><td title="'+esc(x.name+' · '+details)+'">'+
          esc(role||name)+(group?'':badge)+((group||picked)?'<div class="proc-meta">'+esc(details)+'</div>':'')+'</td><td>'+x.pid+'</td>'+
          fields(x,g.full?x.pss:x.rss)+'</tr>'
      }
      if(!group)return child(first)
      const title=g.full?'共享页按比例分摊后的 PSS 合计':'组内常驻内存合计，共享页可能重复计算'
      const marker='<span class="mem-kind" title="'+title+'">'+(g.full?'PSS 合计':'RSS 合计')+'</span>'
      return '<tr class="proc-parent" data-group="'+esc(g.key)+'"><td title="'+esc(g.name)+'"><button type="button" aria-expanded="'+open+'" aria-label="'+esc(g.name)+'，'+g.items.length+' 个进程"><span class="proc-caret" aria-hidden="true"></span><b>'+esc(name)+'</b><span class="proc-n">'+g.items.length+'</span></button>'+badge+'</td><td>—</td>'+
        fields(g,g.rss,g.rss==null?'':marker)+'</tr>'+
        (open?g.items.map(child).join(''):'')
    }).join('')||'<tr><td colspan="5">没有匹配的进程</td></tr>'
    if(selected)Array.from(body.querySelectorAll('tr[data-group]')).find(tr=>tr.dataset.group===selected)?.querySelector('button')?.focus({preventScroll:true})
    if(!force)scroll.scrollTop=top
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
  el.oncancel=e=>{e.preventDefault();if(search.value){search.value='';collapsedHits.clear();chosen='';draw(true)}else close()}
  el.onkeydown=e=>{if(e.key==='Escape'&&search.value){e.preventDefault();search.value='';collapsedHits.clear();chosen='';draw(true)}}
  el.onclick=e=>{
    const b=e.target.closest('button'),tr=e.target.closest('tr[data-key]')
    if(e.target===el){const r=el.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}
    const parent=e.target.closest('tr[data-group]')
    if(parent){
      const id=parent.dataset.group
      const g=ordered.find(x=>x.key===id)
      if(!g||g.gone)return
      const toggles=g.byPid?collapsedHits:expanded
      if(toggles.has(id))toggles.delete(id)
      else toggles.add(id)
      chosen=''
      draw()
      return
    }
    if(tr){chosen=tr.dataset.key===chosen?'':tr.dataset.key;draw();return}
    if(!b)return
    if(b.hasAttribute('data-close'))return close()
    if(b.hasAttribute('data-pause')){paused=!paused;b.textContent=paused?'继续刷新':'暂停刷新';draw();resume()}
    if(b.hasAttribute('data-retry')){paused=false;get('[data-pause]').textContent='暂停刷新';sample()}
    if(b.dataset.col){dir=sort===b.dataset.col?-dir:-1;sort=b.dataset.col;chosen='';draw(true)}
  }
  search.oninput=kernel.onchange=()=>{collapsedHits.clear();chosen='';scroll.scrollTop=0;draw(true)}
  scroll.onmouseenter=()=>{hover=true;if(!paused&&!err&&prev)get('.proc-msg').textContent='顺序已暂停 · 移出表格并取消选中后恢复'}
  scroll.onmouseleave=()=>{hover=false;if(!paused&&!err&&!chosen&&prev)get('.proc-msg').textContent='只读 · 每 3 秒刷新'}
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
