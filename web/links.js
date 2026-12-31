// Parse as data only. Never pass arbitrary outbounds, runtime or dialer options through.
function decode64(s) {
  const raw = atob(s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, c => c.charCodeAt(0)))
}
const supported = ['shadowsocks','vless','vmess','trojan','hysteria','hysteria2','tuic','anytls','socks','http','naive','ssh','snell','shadowtls']
function rejectLink(reason) { throw Object.assign(Error(reason), { safe:true }) }
function unshare(line) {
  const [scheme, tail] = line.split(/:\/\/(.*)/s)
  const proto = scheme.toLowerCase()
  if (!tail || line.length > 8192) rejectLink('链接无效')
  const type = ({ss:'shadowsocks',hy2:'hysteria2',hy:'hysteria',socks4:'socks',socks4a:'socks',socks5:'socks',https:'http','naive+https':'naive','naive+quic':'naive'})[proto] || proto
  if (type==='ssr') rejectLink('不支持 SSR')
  if (!supported.includes(type)) rejectLink('不支持的协议')
  if (type === 'vmess' && !tail.includes('@')) {
    const o = JSON.parse(decode64(tail.split('#')[0]))
    return {type, name:o.ps, server:o.add, port:o.port, uuid:o.id, alterId:o.aid, cipher:o.scy, tls:o.tls==='tls', servername:o.sni||o.host, network:o.net, path:o.path, host:o.host, fp:o.fp, alpn:o.alpn, serviceName:o.path}
  }
  const [data, label] = tail.split('#')
  const [authority, query] = data.split('?')
  let addr = authority.replace(/\/$/,'')
  if (type === 'shadowsocks' && !addr.includes('@')) addr = decode64(decodeURIComponent(addr))
  let login = '', idx = addr.lastIndexOf('@')
  if (idx>=0) {login=decodeURIComponent(addr.slice(0,idx));addr=addr.slice(idx+1)}
  if (type==='shadowsocks' && !login.includes(':')) login=decode64(login)
  if (type==='socks' && login && !login.includes(':')) {
    try {const decoded=decode64(login); if(decoded.includes(':'))login=decoded} catch {}
  }
  const m = addr.match(/^([a-z\d.-]+)(?::(\d+))?(\/.*)?$/i)
  if (!m) rejectLink('仅支持公网 IPv4 或域名')
  const [user,pass='']=login.split(/:(.*)/s)
  const q=new URLSearchParams(query||'')
  if (q.get('plugin') || q.get('mport') || q.get('ports') || q.get('pinSHA256') || q.get('pinSHA256Cert') || q.get('ech') || q.get('pqv') || q.get('encryption') && q.get('encryption')!=='none') rejectLink('需要额外插件、多端口或不兼容的加密参数')
  const skipVerify=['allowInsecure','allow_insecure','insecure','skip-cert-verify'].some(k=>q.getAll(k).some(v=>/^(1|true)$/i.test(v)))
  const tls=q.get('security')
  if (tls && !['tls','reality','none','auto','zero','chacha20-poly1305','aes-128-gcm'].includes(tls)) rejectLink('未知加密设置')
  const protoTransport=['vless','vmess','trojan'].includes(type)
  return { type,'skip-cert-verify':skipVerify,name:decodeURIComponent(label||''),server:m[1], port:m[2]||({https:443,http:80,ssh:22,socks:1080,socks5:1080,socks4:1080,socks4a:1080,hy2:443,hysteria2:443,tuic:443,trojan:443,anytls:443,naive:443,'naive+https':443,'naive+quic':443})[proto],
    username:user,password:type==='hysteria' ? q.get('auth')||login : ['shadowsocks','tuic','socks','http','naive','ssh'].includes(type) ? pass : login,
    uuid:user,method:user,version:q.get('version')||(type==='socks'?proto.replace('socks','')||'5':type==='snell'?'4':'3'),tls:tls==='tls'||tls==='reality'||proto==='https',
    servername:q.get('sni')||q.get('peer')||q.get('serverName'), fp:q.get('fp'), alpn:q.get('alpn'),
    pbk:q.get('pbk'),sid:q.get('sid'),reality:tls==='reality',
    flow:q.get('flow'),network:protoTransport?q.get('type')||'tcp':'tcp',path:q.get('path'),host:q.get('host'),serviceName:q.get('serviceName'),
    obfs:q.get('obfs'),obfsPassword:q.get('obfs-password'), up:q.get('upmbps'),down:q.get('downmbps'),
    congestion:q.get('congestion_control'), relay:q.get('udp_relay_mode'),quic:proto==='naive+quic',hostKey:q.get('host_key'),
    cipher:q.get('scy')||'auto',alterId:q.get('aid'),packet:q.get('packetEncoding') }
}
function normalizeNode(o) {
  if (!o||typeof o!=='object') rejectLink('节点格式不正确')
  const type=({ss:'shadowsocks',socks5:'socks',hy2:'hysteria2'})[o.type]||o.type
  if (type==='ssr') rejectLink('不支持 SSR')
  if (!supported.includes(type)) rejectLink('非单节点出站或不支持的协议')
  // Keep the hint outside the outbound. Only the verified TLS form is constructed.
  const verifyOverride=[o['skip-cert-verify'],o.tls?.insecure,o.insecure].some(v=>v!=null&&!/^(0|false|)$/i.test(String(v)))
  if (verifyOverride && type!=='anytls') rejectLink('要求跳过证书校验')
  if (o.plugin || o.detour || o.server_ports || o['dialer-proxy'] || o['client-fingerprint']==='unsafe' || o.tls?.certificate || o.tls?.certificate_path || o.tls?.certificate_public_key_sha256 || o.tls?.ech?.enabled || o.tls?.client_certificate || o.realm || o.multiplex?.enabled) rejectLink('包含受限制的连接或证书参数')
  const server=String(o.server||'').toLowerCase(), port=Number(o.server_port??o.port)
  if (server.length>253 || !/^[a-z\d.-]+$/.test(server) || !Number.isInteger(port) || port<1 || port>65535) rejectLink('服务器或端口不正确')
  const ip=/^\d+(\.\d+){3}$/.test(server)
  if (ip) {
    const [a,b,c]=server.split('.').map(Number)
    if (server.split('.').some(x=>String(Number(x))!==x||+x>255)||[0,10,127].includes(a)||a>=224||a===172&&b>=16&&b<=31||a===192&&b===168||a===169&&b===254||a===100&&b>=64&&b<=127||a===198&&[18,19].includes(b)||a===192&&b===0&&[0,2].includes(c)||a===203&&b===0&&c===113||a===198&&b===51&&c===100) rejectLink('需要公网 IPv4')
  } else if (!/\.[a-z]{2,}$/.test(server)||/\.(local|lan|internal|localhost)$/.test(server)) rejectLink('不支持此地址')
  const required=(s)=>{if(typeof s!=='string'||!s||s.length>1024||/[\x00-\x1f]/.test(s))rejectLink('缺少凭据或参数无效');return s}
  const n={type,server,server_port:port}
  if (['vless','vmess','tuic'].includes(type)) {
    n.uuid=required(o.uuid)
    if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(n.uuid))rejectLink('UUID 格式不正确')
  }
  if(type==='vmess'){n.security=o.security||o.cipher||'auto';n.alter_id=Number(o.alter_id??o.alterId??0)}
  if(type==='vless' && o.flow)n.flow=o.flow
  if(['vless','vmess'].includes(type)&&(o.packet_encoding||o.packet))n.packet_encoding=o.packet_encoding||o.packet
  if (type==='shadowsocks') {
    n.method=required(o.method||o.cipher)
    if(!/^(?:aes-(128|192|256)-gcm|x?chacha20-ietf-poly1305|2022-blake3-(aes-(128|256)-gcm|chacha20-poly1305))$/.test(n.method))rejectLink('不支持此 SS 加密方式')
  }
  if(['shadowsocks','trojan','hysteria2','tuic','anytls','naive','ssh','shadowtls'].includes(type)) n.password=required(o.password)
  if (['socks','http','naive'].includes(type)){
    if(o.username)n.username=required(o.username)
    if(o.password)n.password=required(o.password)
    if(type==='socks'){n.version=String(o.version||'5');n.network='tcp'}
    if(type==='naive'&&o.quic)n.quic=true
  }
  if(type==='snell'){n.psk=required(o.psk||o.password);n.version=Number(o.version);n.network='tcp'}
  if(type==='ssh'){n.user=required(o.user||o.username);n.host_key=Array.isArray(o.host_key)?o.host_key:[required(o.hostKey||o.host_key)]}
  if(type==='shadowtls')n.version=Number(o.version||3)
  if(type==='hysteria'){n.auth_str=required(o.auth_str||o['auth-str']||o.password);n.up_mbps=Number(o.up_mbps||o.up);n.down_mbps=Number(o.down_mbps||o.down);if(!n.up_mbps||!n.down_mbps)rejectLink('缺少上下行速率');if(o.obfs)n.obfs=o.obfs}
  if(type==='hysteria2'&&o.obfs)n.obfs={type:required(o.obfs.type||o.obfs),password:required(o.obfs.password||o.obfsPassword||o['obfs-password'])}
  if(type==='tuic'){n.congestion_control=o.congestion_control||o['congestion-controller']||o.congestion||'cubic';n.udp_relay_mode=o.udp_relay_mode||o['udp-relay-mode']||o.relay||'native'}
  const real=o.tls?.reality||o['reality-opts']
  if (o.tls===true||o.tls?.enabled||real||o.reality||o.pbk||['trojan','tuic','anytls','hysteria','hysteria2','naive','shadowtls'].includes(type)) {
    const t=n.tls={enabled:true,server_name:required(o.tls?.server_name||o.servername||o.sni||server)}
    const fp=o.tls?.utls?.fingerprint||o.fp||o['client-fingerprint']
    if(fp||real||o.reality||o.pbk)t.utls={enabled:true,fingerprint:fp||'chrome'}
    if(real||o.reality||o.pbk)t.reality={enabled:true,public_key:required(real?.public_key||real?.['public-key']||o.pbk),short_id:real?.short_id||real?.['short-id']||o.sid||''}
    const alpn=o.tls?.alpn||o.alpn
    if(alpn)t.alpn=Array.isArray(alpn)?alpn:String(alpn).split(',')
  }
  if(['vless','vmess','trojan'].includes(type)){
    const transport=o.transport?.type||o.network||'tcp'
    const options=o.transport||o[transport+'-opts']||{}
    const host=options.headers?.Host||options.host||o.host, path=options.path||o.path||'/'
    if(transport==='ws'||transport==='httpupgrade'){
      n.transport={type:transport,path}
      if(host) Object.assign(n.transport,transport==='ws'?{headers:{Host:host}}:{host})
      if(options.max_early_data){n.transport.max_early_data=options.max_early_data;n.transport.early_data_header_name='Sec-WebSocket-Protocol'}
    }else if(transport==='grpc')n.transport={type:'grpc',service_name:options.service_name||options['grpc-service-name']||o.serviceName||'grpc'}
    else if(['http','h2'].includes(transport)){n.transport={type:'http',path};if(host)n.transport.host=Array.isArray(host)?host:[host]}
    else if(!['tcp','raw'].includes(transport)) rejectLink('不支持此传输方式')
  }
  if (n.flow && (!n.tls || n.flow!=='xtls-rprx-vision')) rejectLink('Vision 需要 TLS 或 Reality')
  return {node:n,verifyOverride,name:String(o.name||o.tag||'').replace(/[\x00-\x1f]/g,'').slice(0,70),lookup:!ip}
}
async function nodeLines(raw) {
  if(new Blob([raw]).size>524288)rejectLink('文件超过 512 KiB')
  let s=raw.trim()
  if(/^[A-Za-z0-9+/=_\s-]+$/.test(s))s=decode64(s).trim()
  let all
  if(/^[{\[]/.test(s)) {
    const doc=JSON.parse(s)
    all=Array.isArray(doc)?doc:doc.outbounds||doc.proxies||[doc]
  } else if(/^\s*proxies\s*:/m.test(s)){
    await yamlLib()
    all=window.jsyaml.load(s,{schema:window.jsyaml.JSON_SCHEMA,maxAliasCount:0}).proxies
  } else all=s.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')&&!/^(REMARKS|STATUS)\s*[:=]/i.test(x))
  if(!Array.isArray(all)||!all.length||all.length>1500)rejectLink('内容为空或超过 1500 条')
  const items=[], errors=new Map()
  const fail=reason=>errors.set(reason,(errors.get(reason)||0)+1)
  const seen=new Set()
  for (const item of all){
    try{
      const r=normalizeNode(typeof item==='string'?unshare(item):item)
      const key=JSON.stringify(r.node)
      if(seen.has(key)){fail('重复节点');continue}
      seen.add(key);items.push(r)
    }catch(e){fail(e.safe?e.message:'无法识别的链接或节点')}
  }
  return {items,errors}
}
