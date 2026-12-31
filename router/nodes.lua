-- Importable single-server outbounds. Never accept executable plugins, local
-- paths, unknown dialers, port hopping, direct routes or process arguments.
local fields={
 vless="uuid flow tls transport packet_encoding",
 vmess="uuid security alter_id tls transport packet_encoding",
 trojan="password tls transport",
 shadowsocks="password method",
 hysteria="auth_str obfs up_mbps down_mbps tls",
 hysteria2="password obfs up_mbps down_mbps tls",
 tuic="uuid password congestion_control udp_relay_mode tls",
 anytls="password tls",naive="username password tls quic",
 socks="username password version network",http="username password tls",
 ssh="user password host_key",snell="psk version network",
 shadowtls="version password tls"
}
local function allowed(val,fields)
 assert(type(val)=="table")
 for k in pairs(val) do
  assert(type(k)=="string" and k:match("^[%w_]+$") and (" "..fields.." "):find(" "..k.." ",1,true))
 end
end
local function str(s,max)
 assert(type(s)=="string" and #s>0 and #s<=(max or 1024) and not s:find("%c"))
 return s
end
local function list(a,max)
 assert(type(a)=="table" and #a>=1 and #a<=max)
 for i,s in pairs(a) do assert(type(i)=="number" and i>=1 and i<=#a);str(s,1024) end
end
local function check(n)
 local t=n.type
 assert(fields[t])
 allowed(n,"type tag server server_port "..fields[t])
 if t=="vless" or t=="vmess" or t=="tuic" then
  local u=str(n.uuid,36)
  assert(u:match("^[%x%-]+$") and #u:gsub("-","")==32)
  if n.flow then assert(n.flow=="xtls-rprx-vision") end
 end
 if t=="shadowsocks" then
  assert(({["aes-128-gcm"]=true,["aes-192-gcm"]=true,["aes-256-gcm"]=true,["chacha20-ietf-poly1305"]=true,["xchacha20-ietf-poly1305"]=true,["2022-blake3-aes-128-gcm"]=true,["2022-blake3-aes-256-gcm"]=true,["2022-blake3-chacha20-poly1305"]=true})[n.method])
 end
 if t=="ssh" then str(n.user);list(n.host_key,3) end
 if t=="socks" then assert(n.network=="tcp" and (n.version=="4" or n.version=="4a" or n.version=="5")) end
 if t=="snell" then str(n.psk);assert((n.version==4 or n.version==6) and n.network=="tcp") end
 if t=="hysteria" then str(n.auth_str);assert(type(n.up_mbps)=="number" and type(n.down_mbps)=="number") end
 if t=="hysteria2" and n.obfs then allowed(n.obfs,"type password");assert(n.obfs.type=="salamander");str(n.obfs.password) end
 if t=="naive" then assert(n.quic==nil or type(n.quic)=="boolean") end
 if t=="shadowtls" then assert(n.version==2 or n.version==3) end
 if t~="socks" and t~="http" and t~="vless" and t~="vmess" and t~="snell" and t~="hysteria" then str(n.password) end
 if n.username then str(n.username) end
 if n.password then str(n.password) end
 local tls=n.tls
 if t=="trojan" or t=="anytls" or t=="tuic" or t=="hysteria" or t=="hysteria2" or t=="shadowtls" or t=="naive" or n.flow then assert(tls) end
 if tls then
  allowed(tls,"enabled server_name utls reality alpn")
  assert(tls.enabled==true and str(tls.server_name,253):match("^[%w%.%-]+$"))
  if tls.alpn then list(tls.alpn,8) end
  if tls.utls then allowed(tls.utls,"enabled fingerprint");assert(tls.utls.enabled==true);str(tls.utls.fingerprint,40) end
  if tls.reality then
   allowed(tls.reality,"enabled public_key short_id")
   assert(tls.utls and tls.reality.enabled==true and str(tls.reality.public_key,90):match("^[%w_%-=]+$"))
   assert(type(tls.reality.short_id)=="string" and #tls.reality.short_id<=16 and tls.reality.short_id:match("^%x*$"))
  end
 end
 if n.transport then
  local v=n.transport
  if v.type=="ws" or v.type=="httpupgrade" then
   allowed(v,"type path headers host max_early_data early_data_header_name")
   if v.headers then allowed(v.headers,"Host");str(v.headers.Host,253) end
   if v.host then str(v.host,253) end
   if v.max_early_data then assert(type(v.max_early_data)=="number" and v.max_early_data>=0 and v.max_early_data<=65535) end
   if v.early_data_header_name then assert(v.early_data_header_name=="Sec-WebSocket-Protocol") end
  elseif v.type=="grpc" then allowed(v,"type service_name");if v.service_name then str(v.service_name,256) end
  elseif v.type=="http" then allowed(v,"type host path");if v.host then list(v.host,4) end
  else error("unsupported transport") end
  if v.path then str(v.path,1024) end
 end
end
local function protocol(n)
 assert(fields[n.type])
 if n.type=="shadowsocks" then return "meta l4proto { tcp, udp } th" end
 if n.type=="tuic" or n.type=="hysteria2" or n.type=="hysteria" or n.quic then return "udp" end
 return "tcp"
end
-- Preserve UTF-8 display names end to end. One literal line per persisted choice.
local function tag(s)
 return type(s)=="string" and #s>0 and #s<=96 and not s:find("[%c<>]") and
  not s:find("^%s") and not s:find("%s$") and s~="direct" and s~="Proxy" and s~="GLOBAL"
end
return {check=check,protocol=protocol,tag=tag}
