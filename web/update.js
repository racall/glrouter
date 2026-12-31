// The backend owns the job. A refresh or leaving the page never aborts it.
const updateStages = {
  checking:'正在检查官方稳定版',
  download:'正在下载',
  verify:'正在核对文件大小和 SHA-256',
  unpack:'正在解压并检查设备架构',
  preflight:'正在检查三种模式和已保存的配置',
  switching:'正在切换核心，连接将短暂中断',
  starting:'正在验证新核心、手选节点和网络',
  rollback:'启动检查未通过，正在恢复原核心',
}
const updateErrors = {
  busy:'其他配置操作正在进行，请稍后重试。',
  offline:'请先确认核心、手选节点和转发保护正常。',
  platform:'未能确认此核心适配本机架构。',
  network:'无法读取官方发行信息，请检查网络或稍后重试。',
  metadata:'未找到带校验值的官方 OpenWrt Cortex-A53 稳定版。',
  changed:'官方版本或安装包已变化，请重新检查。',
  space:'可用内存或存储空间不足，已停止更新。',
  download:'下载中断或等待超时，已清除未完成的文件。',
  digest:'文件大小或 SHA-256 不符，已拒绝安装。',
  archive:'安装包内容不符合本机要求，已停止更新。',
  config:'新核心未通过配置兼容性检查，已保留原核心。',
  restored:'新核心验证未通过，已自动恢复原核心。',
  recovery:'未能确认恢复结果。请检查核心和直连防护。',
  timeout:'任务状态已过期，请核对核心版本后重试。',
}
function coreLabel(s) {
  return s.coreVersion ? 'v'+s.coreVersion : '版本读取中'
}
function updateBtn(s){
  const u=s.coreUpdate||{}, install=u.stage==='available'
  return btn(install?'core_install':'core_check',u.busy?'处理中':install?'更新至 v'+esc(u.target):'检查更新',
    install?'download':'refresh-cw',install?'primary':'',u.busy||s.pending||s.firstRun)
}
function updateNotice(u){
  if(!u||!u.stage||u.stage==='idle')return ''
  const ver='v'+esc(u.target)
  const bytes=n=>(n/1048576).toFixed(1)+' MiB'
  let status=updateStages[u.stage],meter=''
  if(u.stage==='download'&&u.size>0){
    const value=Math.max(0,Math.min(u.received||0,u.size))
    const pct=Math.min(99,Math.floor(value/u.size*100))
    status='<span>正在下载 '+ver+'</span><span>'+bytes(value)+' / '+bytes(u.size)+'　'+pct+'%</span>'
    meter='<progress aria-label="核心下载进度" value="'+value+'" max="'+u.size+'"></progress>'
  }else if(u.stage==='available'){
    status='发现稳定版 '+ver+' · '+bytes(u.size)+'。更新时会短暂重启代理，验证失败自动回退。'
  }else if(u.stage==='current')status='已是最新稳定版 · 已检查 '+ver
  else if(u.stage==='done')status='已更新至 '+ver+'，核心和网络检查通过。'
  else if(u.stage==='failed')status=updateErrors[u.reason]||'更新未完成，请重新检查。'
  return status?'<div class="core-notice '+(u.stage==='failed'?'problem':'')+'" role="status"><div>'+status+'</div>'+meter+'</div>':''
}
let updateTimer
function watchCore(u){
  clearTimeout(updateTimer)
  if(active!=='core'||!u?.busy||document.hidden)return
  updateTimer=setTimeout(async()=>{
    if(active!=='core'||document.hidden||polling||busy)return
    try{
      const {update}=await rpc('get_status',{coreProgress:true})
      if(active!=='core'||busy||polling||dialog)return
      if(!update?.busy||!info?.coreUpdate?.busy){load();return}
      const el=q('#core-progress',root)
      if(el)el.innerHTML=updateNotice(update)
      watchCore(update)
    }catch{ /* The regular status poll resumes after a transient disconnect. */ }
  },550)
}
async function requestCoreUpdate(k){
  const s=info
  if(!s||s.coreUpdate?.busy)return
  if(s.mode!=='global'&&!await ask('按当前模式连接 GitHub？','检查和下载将遵循当前路由策略，可能使用真实公网出口。','继续'))return
  const args={action:k}
  if(k==='core_install'){
    if(s.coreUpdate?.stage!=='available')return
    args.version=s.coreUpdate.target
  }
  message('')
  const {update}=await rpc('update',args)
  if(active==='core'){
    s.coreUpdate=update
    show(core(s));bindChoice(s);watchCore(update)
  }
}
