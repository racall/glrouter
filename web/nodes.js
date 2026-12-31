let importer,profileList,chosenProfile=''
function profileChoice(s){
  const profiles=profileList.profiles
  if(!profiles.some(item=>item.id===chosenProfile))chosenProfile=s.profile
  return '<div class="file-row"><select id="file-choice" aria-label="配置文件">'+
    profiles.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===chosenProfile?'selected':'')+'>'+esc(p.name)+'</option>').join('')+
    '</select>'+btn('switch-file','切换','','primary',chosenProfile===s.profile||!s.enabled||s.pending||!!s.coreUpdate?.busy)+'</div>'+
    '<small id="choice-note"></small>'
}
function bindChoice(s){
  const select=q('#file-choice',root)
  function update(){
    chosenProfile=select.value
    const same=chosenProfile===s.profile
    q('[data-do=switch-file]',root).disabled=same||!s.enabled||s.pending||!!s.coreUpdate?.busy
    q('#choice-note',root).textContent= !same ? '当前使用「'+s.profileName+'」' :
      s.saved!==s.active?'已保存新配置，尚未生效。':profileList.profiles.length===1?'可在「订阅与节点」添加配置。':'切换后保留当前模式。'
  }
  select.onchange=()=>{update();select.blur()}
  update()
}
function confirmProfile(item,s){
  return new Promise(resolve=>{
    if(dialog)return resolve(null)
    const layer=document.createElement('div')
    layer.className='mask profile-dialog'
    layer.setAttribute('role','dialog')
    layer.setAttribute('aria-modal','true')
    const warn=(s.active!==s.saved?' 未重载的修改仍保存在原文件。':'')+
      (s.mode!=='global'?' 直连流量会使用真实公网出口。':'')
    layer.innerHTML=section('<h2>切换到「'+esc(item.name)+'」？</h2>'+
      '<p>确认后将重新加载配置，保留'+esc(statusNames[s.mode])+'模式。现有连接将短暂中断。'+warn+'</p>'+
      '<label>手选节点<select id="node-choice">'+item.nodes.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('')+'</select></label>'+
      flex((item.id==='default'?'':btn('remove-file','删除配置','','stop'))+btn('cancel','取消')+btn('confirm-file','确认切换','','primary',!item.nodes.length)))
    dialog=layer;frame.append(layer)
    const node=q('#node-choice',layer)
    if(item.nodes.includes(s.selected))node.value=s.selected
    const done=key=>{dialog=null;layer.remove();resolve(key?{key,node:node.value}:null)}
    layer.onclick=e=>{
      e.stopPropagation()
      const k=e.target.closest('button')?.dataset.do
      if(k)done(k==='cancel'?null:k)
    }
    layer.onkeydown=e=>{if(e.key==='Escape')done(null)}
    q('[data-do=cancel]',layer).focus()
  })
}
async function manageProfiles(chosen){
  if(!chosen)return
  const before=profileList?.profiles.find(p=>p.id===chosen)
  const list=await rpc('get_config',{version:'profiles'})
  const current=list.profiles.find(p=>p.id===list.selected)
  const item=list.profiles.find(p=>p.id===chosen)
  const state=await rpc('get_status')
  if(!current||!item||current.id!==state.profile||current.ref!==state.saved||
     (before && before.ref!==item.ref)|| (profileList && profileList.selected!==list.selected)){
    profileList=null
    throw Error('配置已更改，请重新选择。')
  }
  if(item.id===list.selected)return
  if(!state.enabled)throw Error('请先开启代理。')
  const choice=await confirmProfile(item,state)
  if(!choice)return
  const {key,node}=choice
  const data={current:list.selected,ref:current.ref,profile:item.id,target:item.ref,node}
  if(key==='remove-file'){
    if(item.id!=='default'&&await ask('删除「'+item.name+'」？','只删除这份未使用的配置及其历史。','删除')){
      await rpc('update',{action:'delete_profile',...data})
      profileList=null;chosenProfile=''
      message('配置已删除。')
    }
    return
  }
  if(key!=='confirm-file'||!node)return
  message('正在校验并重载配置…')
  await rpc('update',{action:'use_profile',...data})
  const s=await rpc('get_status')
  if(s.profile!==item.id||s.active!==item.ref||s.saved!==item.ref||s.selected!==node||!s.running||!s.guard||!s.hooks||s.pending)
    throw Error('切换结果未确认，请检查核心管理。')
  info=s;profileList=null;chosenProfile=''
  message('已加载「'+item.name+'」 · '+node)
  return 'core'
}
async function openImport() {
  const state=await rpc('get_status')
  if(active!=='nodes')return
  importer={state,kind:'url'}
  drawImport('url')
}
function drawImport(kind){
  const sub=kind==='url'
  const current=importer.state
  importer.kind=kind
  importer.parsed=null
  show(div(section(
    title('layers','导入节点',badge(current.profileName||'默认配置',false))+
    div(seg({url:'订阅链接',links:'节点链接',file:'本地文件'},kind,'input:'),'import-tabs')+
    (sub?'<label>订阅地址<input id="source" type="url" inputmode="url" autocapitalize="off" autocorrect="off" maxlength="4096" placeholder="https://…" autocomplete="off" spellcheck="false"></label>':
    kind==='links'?'<label>节点链接<textarea id="source" rows="4" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ss://…&#10;vless://…&#10;每行一个链接"></textarea></label>':
    '<label>选择配置文件<input id="source" type="file" accept=".json,.yaml,.yml,.txt,.conf"></label>')+
    row('<small>'+(sub?(current.firstRun?'首次通过原厂网络读取，保存后再确认启用。':'通过当前模式读取公网 HTTPS 订阅。仅保存所选节点，不保存链接。'):'支持分享链接、Base64、sing-box JSON 和 Clash YAML。')+'</small>',btn('preview','解析预览','arrow-right','primary'))+
    '<div class="import-status" role="status"></div>','import-source')+
    '<div id="preview"></div>'+
    '<details><summary>支持的节点与导入范围</summary><p>Shadowsocks、VLESS、VMess、Trojan、Hysteria / Hysteria2、TUIC、AnyTLS、HTTP(S)、SOCKS、Naive、SSH、Snell、ShadowTLS。仅导入兼容的单服务器参数。保留中文名称，重复名称自动编号。域名在保存时解析并固定为公网 IPv4。SSH 要求主机公钥。</p><p>上限 512 KiB，每份配置最多 40 个节点。保留本机路由、DNS、日志与自定义规则。AnyTLS 始终验证服务器证书。多端口跳跃和外部插件不导入。请只使用可信链接。</p></details>','imports'))
  q('#source',root).oninput=()=>{importer.parsed=null;q('#preview',root).replaceChildren();q('.import-status',root).textContent=''}
}
function showPreview(parsed){
  const existing=importer.state.savedCount, size=parsed.items.length
  const dest=(importer.state.firstRun||importer.kind==='links')&&existing<40?'append':'new'
  const list=parsed.items.map(({node:n,name},i)=>{
    const weak=(['vless','http','socks'].includes(n.type)&&!n.tls)||n.type==='vmess'&&['none','zero'].includes(n.security)&&!n.tls
    return '<label class="pick"><input type="checkbox" value="'+i+'" '+(i<(dest==='new'?40:40-existing)?'checked':'')+'><span><b>'+esc(name||n.type+' '+(i+1))+'</b><small>'+esc(n.server)+' · '+n.server_port+'</small></span><small class="'+(weak?'caution':'')+'">'+esc(n.type.toUpperCase())+(weak?' · 明文风险':'')+'</small></label>'
  }).join('')
  const strict=parsed.items.filter(x=>x.verifyOverride).length
  const issues=[...parsed.errors].map(([r,c])=>esc(r)+' × '+c).join('　')
  q('#preview',root).innerHTML=section(title('server','可用节点 · '+size,size?btn('invert','清空选择'):'')+
    (strict?div(strict+' 个 AnyTLS 节点已保留证书校验。证书无效时将无法连接。','muted'):'')+
    (issues?div(issues,'caution'):'')+(size?div(list,'picks')+
    '<div class="destination"><label>保存方式<select id="destination"><option value="new">另存为新配置</option><option value="append" '+(existing>=40?'disabled':'')+'>追加到当前配置</option></select></label><label id="name-field">配置名称<input id="profile-name" maxlength="32" placeholder="例如　日常线路" autocomplete="off"></label></div>'+
    row('<small id="count"></small>',btn('accept-nodes','校验并保存','save','primary')):''),'import-result')
  if(!size)return
  const select=q('#destination',root)
  select.value=dest
  if(importer.state.firstRun){select.value='append';select.disabled=true;select.selectedOptions[0].textContent='保存到默认配置'}
  const update=()=>{
    const count=q('.picks',root).querySelectorAll(':checked').length
    const max=select.value==='new'?40:40-existing
    q('#count',root).textContent='已选 '+count+' / '+max+' 个可添加节点'
    q('[data-do=accept-nodes]',root).disabled=!count||count>max
    q('#name-field',root).hidden=select.value!=='new'
    q('[data-do=invert]',root).textContent=count?'清空选择':'选择前 '+Math.min(size,max)+' 个'
  }
  select.onchange=update;q('.picks',root).onchange=update;update()
}
async function importAction(k){
  const ctx=importer
  const source=q('#source',root)
  if(!source)return
  if(k.startsWith('input:')){drawImport(k.slice(6));return}
  const status=q('.import-status',root)
  if(k==='invert'){
    const list=[...q('.picks',root).querySelectorAll('input')]
    const count=list.some(x=>x.checked)?0:q('#destination',root).value==='new'?40:40-ctx.state.savedCount
    list.forEach((x,i)=>x.checked=i<count);q('.picks',root).onchange();return
  }
  if(!['preview','accept-nodes'].includes(k))return
  source.disabled=true
  const button=q('[data-do="'+k+'"]',root)
  button.disabled=true
  try{
    if(k==='preview'){
      status.textContent='正在读取并检查节点…'
      q('#preview',root).replaceChildren()
      let raw=source.value.trim()
      if(ctx.kind==='file'){
        const f=source.files[0]
        if(!f||f.size>524288)throw Error('请选择不超过 512 KiB 的文件。')
        raw=await f.text()
      }else if(ctx.kind==='url'){
        if(!/^https:\/\//.test(raw))throw Error('请输入公网 HTTPS 订阅地址。')
        if((ctx.state.firstRun||ctx.state.mode!=='global')&&!await ask(ctx.state.firstRun?'使用原厂网络读取首次订阅？':'按当前模式读取订阅？','本次请求可能使用真实公网出口。','读取')){status.textContent='';return}
        raw=decode64((await rpc('update',{action:'subscribe',content:raw,allowDirect:ctx.state.firstRun})).body)
      }
      if(!raw)throw Error('请输入链接。')
      let parsed
      try{parsed=await nodeLines(raw)}catch(e){throw Error(e.safe?e.message:'订阅内容格式不正确。请检查链接或文件。')}
      if(ctx!==importer||active!=='nodes')return
      ctx.parsed=parsed;status.textContent='';showPreview(parsed)
      if(parsed.items.length&&ctx.kind!=='url')source.value=''
      return
    }
    const list=[...q('.picks',root).querySelectorAll(':checked')].map(el=>ctx.parsed.items[Number(el.value)])
    const fresh=q('#destination',root).value==='new', name=q('#profile-name',root).value.trim()
    if(fresh&&(!name||/[<>\r\n]/.test(name)))throw Error('请填写有效的配置名称。')
    if(!list.length||list.length>40)throw Error('每份配置最多 40 个节点。')
    if(list.some(({node:n})=>!n.tls&&['socks','http','vless','vmess'].includes(n.type))&&!await ask('所选节点包含无 TLS 连接','部分协议可能明文传输内容或凭据。请确认来源和线路安全。','继续'))return
    const file=await rpc('get_config',{version:'saved'})
    if(file.ref!==ctx.state.saved||file.profile!==ctx.state.profile)throw Error('当前配置已更改，请重新进入导入页面。')
    const obj=JSON.parse(file.content)
    if(fresh)obj.outbounds=[]
    if(ctx.state.firstRun&&list.some(x=>x.lookup)&&!await ask('通过当前网络解析节点域名？','代理尚未启用，将使用当前网络的 DNS。','解析'))return
    const hosts=new Map(),tags=new Set([...obj.outbounds.map(n=>n.tag),'direct','Proxy','GLOBAL'])
    const signature=n=>JSON.stringify(n,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).filter(([key])=>key!=='tag').sort(([a],[b])=>a.localeCompare(b))):v)
    const existing=new Set(obj.outbounds.map(signature))
    let added=0
    for(const item of list){
      const n={...item.node}
      if(item.lookup){
        status.textContent='正在解析节点域名 · '+(hosts.size+1)
        if(!hosts.has(n.server))hosts.set(n.server,(await rpc('update',{action:'resolve_host',content:n.server,allowDirect:ctx.state.firstRun})).address)
        n.server=hosts.get(n.server)
      }
      if(existing.has(signature(n)))continue
      existing.add(signature(n))
      const label=item.name?.trim()
      const base=label&&!/[<>\x00-\x1f\x7f]/.test(label)&&new Blob([label]).size<=90?label:n.type==='shadowsocks'?'ss':n.type
      let tag=base,idx=1
      while(tags.has(tag)||tag===n.type||tag==='ss')tag=base+'-'+String(idx++).padStart(2,'0')
      n.tag=tag;tags.add(tag);obj.outbounds.push(n);added++
    }
    if(!added)throw Error('所选节点已存在。')
    if(obj.outbounds.length>40)throw Error('节点总数不能超过 40。')
    const content=JSON.stringify(obj,null,2)
    if(new Blob([content]).size>131072)throw Error('生成的配置超过 128 KiB。')
    if(ctx!==importer||active!=='nodes')return
    status.textContent='正在进行核心配置检查…'
    const res=await rpc('update',{action:fresh?'new_profile':'save',name,current:file.profile,ref:file.ref,content})
    if(ctx!==importer||active!=='nodes')return
    await openImport()
    if(ctx.state.firstRun){
      message('已保存到默认配置，尚未启用代理。')
      if(await ask('开启全局代理？','将使用首个节点「'+obj.outbounds[0].tag+'」。开启后自动随设备启动，连接失败时阻断直连。','开启','稍后')){
        await rpc('update',{action:'start',ref:res.ref})
        return 'core'
      }
      return
    }
    if(fresh){
      message('配置「'+name+'」已保存，共 '+added+' 个节点。')
      if(ctx.state.enabled)return await manageProfiles(res.id)
    }else{
      message('已追加 '+added+' 个节点，等待重载。')
      if(ctx.state.enabled&&await ask('立即重载新节点？','现有连接将重新建立，保持手选节点和模式。','重载','稍后')){
        await rpc('update',{action:'reload',ref:res.ref})
        message('配置已重载。');return 'core'
      }
    }
  }finally{source.disabled=false;button.disabled=false;if(status.isConnected)status.textContent=''}
}
