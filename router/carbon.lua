local c=require "cjson"
local rpc=require "oui.rpc"
local D="/etc/carbon/"
local T="/tmp/carbon/"
local function read(p)
 local f=io.open(p,"r"); if not f then return "" end
 local s=f:read("*a");f:close();return s or ""
end
local function trim(s) return (s:gsub("^%s+",""):gsub("%s+$","")) end
local function exists(p) local f=io.open(p);if f then f:close();return true end;return false end
local function bad(msg) return {ok=false,message=msg} end
local function admin()
 local user=rpc.session()
 if not user or user.aclgroup~="root" then return false end
 local source=ngx.var.remote_addr
 if source=="127.0.0.1" or source=="::1" then return true end

 local address=ngx.var.server_addr or ""
 local lan=require("uci").cursor():get("network","lan","ipaddr") or ""
 return address==lan and source:match("^%d+%.%d+%.%d+%.")~=nil and source:match("^%d+%.%d+%.%d+%.")==lan:match("^%d+%.%d+%.%d+%.")
end
local function proc(cmd,wait)
 local p=ngx.pipe.spawn({"sh","-c",cmd},{stdout_read_timeout=wait or 4000})
 if not p then return "" end
 return trim(p:stdout_read_all() or "")
end
local validTag=dofile("/usr/lib/carbon/nodes.lua").tag
local function run(name,...)
 -- Dynamic arguments, including display names, are never shell source.
 local argv={"sh","-c",'umask 077; /usr/lib/carbon/control "$@" >/dev/null 2>&1; echo $?','carbon'}
 for token in name:gmatch("%S+") do table.insert(argv,token) end
 for _,v in ipairs({...}) do table.insert(argv,v) end
 local p=ngx.pipe.spawn(argv,{stdout_read_timeout=24000})
 local out=p and trim(p:stdout_read_all() or "") or ""
 if out=="0" then return {ok=true} end
 return bad(({["3"]="请检查配置格式、日志级别、节点地址和自定义直连列表。",
 ["10"]="路由或 DNS 策略发生变化。请还原 route 和 dns 后再检查。",
 ["11"]="节点名不能为空或超过 96 字节，不能有首尾空格、控制字符、尖括号或使用保留名 Proxy、direct、GLOBAL。",
 ["12"]="节点名称重复，请为每个节点设置不同的 tag。",
 ["13"]="无法唯一识别当前节点。请保留原节点，改名时仅修改 tag。删除前请先切换到其他节点。",
 ["14"]="sing-box 检查未通过，请核对节点协议、端口和 TLS 参数。",
 ["15"]="本地分流规则校验失败，已保留当前配置。",
 ["17"]="请先在订阅与节点中添加至少一个节点。",
 ["16"]="节点协议或参数不受支持，请核对认证、传输和 TLS 设置。",
 ["4"]="配置已经变化，请刷新后再试。",["6"]="请先检查核心状态。",["7"]="启动失败，断网保护已保留。请检查配置。",["8"]="OpenClash 正在运行，请先处理冲突。"})[out] or "操作未完成，请刷新查看服务状态。")
end
local M={}
local function ref(s) return ngx.md5(s) end
local function profile_id(id)
 return type(id)=="string" and (id=="default" or (#id==14 and id:match("^p%-%x+$")))
end
local function current()
 local id=trim(read(D.."profile-id"))
 if id=="" then return "default" end
 assert(profile_id(id))
 return id
end
local function label(id)
 if id=="default" then return "默认配置" end
 return trim(read(D.."profiles/"..id..".name"))
end
local function list_profiles()
 local ids={"default"}
 for id in proc("ls /etc/carbon/profiles/ 2>/dev/null"):gmatch("(p%-%x+)%.name") do
  if profile_id(id) and exists(D.."profiles/"..id..".json") then table.insert(ids,id) end
 end
 return ids
end
local function profile_get(id)
 local selected=current()
 local entries={}
 for _,key in ipairs(list_profiles()) do
  local item={id=key,name=label(key),nodes={}}
  local s=read(key==selected and D.."config.json" or D.."profiles/"..key..".json")
  local good,profile=pcall(c.decode,s)
  if good and type(profile)=="table" and type(profile.outbounds)=="table" then
   for _,o in ipairs(profile.outbounds) do table.insert(item.nodes,o.tag) end
   item.ref=ref(s)
   table.insert(entries,item)
  end
 end
 return {ok=true,profiles=entries,selected=selected}
end
local function initial()
 return exists(D.."first-run") and not exists(D.."enabled") and not exists(D.."protected") and not exists(D.."pending")
end
local function identity()
 local p=trim(proc("for i in $(pidof sing-box); do grep -qF /tmp/carbon/runtime.json /proc/$i/cmdline && { echo $i; break; }; done"))
 if not p:match("^%d+$") or not read("/proc/"..p.."/cmdline"):find("/tmp/carbon/runtime.json",1,true) then return nil end
 return p
end
local function sys()
 local mem=read("/proc/meminfo");local s=read("/proc/stat"):match("cpu +([^\n]+)") or ""
 local total=0;local idle=0;local i=0
 for n in s:gmatch("%d+") do i=i+1;if i<=8 then total=total+n end;if i==4 or i==5 then idle=idle+n end end
 local net=read("/proc/net/dev");local rx,tx=net:match("eth0:%s*(%d+)%s+%d+%s+%d+%s+%d+%s+%d+%s+%d+%s+%d+%s+%d+%s+(%d+)")
 local cnt=0;for r in read("/proc/net/arp"):gmatch("[^\n]+") do if r:match("0x2%s") and r:find("br%-lan") then cnt=cnt+1 end end
 local uci=require("uci").cursor()
 local function wlan(s) return {ssid=uci:get("wireless",s,"ssid") or s,on=uci:get("wireless",s,"disabled")~="1"} end
 local wan=proc("ip -4 -o addr show dev eth0 | awk '{print $4}'|cut -d/ -f1|head -1")
 return {wan=wan,lan=uci:get("network","lan","ipaddr"),wlan={wlan("ra0"),wlan("rai0")},clients=cnt,up=tonumber(read("/proc/uptime"):match("%S+")),rx=tonumber(rx),tx=tonumber(tx),time=ngx.now(),total=total,idle=idle,temp=tonumber(read("/sys/class/thermal/thermal_zone1/temp")),mem=tonumber(mem:match("MemTotal:%s*(%d+)")),avail=tonumber(mem:match("MemAvailable:%s*(%d+)"))}
end
-- No requests to GitHub from status polling. Only return numeric versions,
-- coarse failure categories and the actual received byte count.
local function progress()
 local ok,v=pcall(c.decode,read(T.."core/state"))
 if not ok or type(v)~="table" or type(v.stage)~="string" then return {stage="idle"} end
 v.busy=({checking=true,download=true,verify=true,unpack=true,preflight=true,switching=true,starting=true,rollback=true})[v.stage]==true
 if v.busy and ngx.time()-(v.at or 0)>360 then return {stage="failed",reason="timeout"} end
 if v.stage=="download" then
  local f=io.open(T.."core/archive.part","rb")
  v.received=f and f:seek("end") or 0
  if f then f:close() end
 end
 return v
end
local function core_version(pid)
 local key=pid or "stopped"
 local last=read(T.."core-version")
 local id,v=last:match("^(%w+) (%d+%.%d+%.%d+)$")
 if id==key then return v end
 local raw
 if pid then
  raw=proc("curl -q -fsS --max-time 1 -K /etc/carbon/client http://127.0.0.1:19090/version 2>/dev/null")
  v=raw:match("sing%-box (%d+%.%d+%.%d+)")
 else
  raw=proc("/usr/lib/carbon/core-update version 2>/dev/null")
  v=raw:match("^(%d+%.%d+%.%d+)$")
 end
 if v then
  local f=io.open(T.."core-version","w")
  if f then f:write(key.." "..v);f:close() end
 end
 return v
end
local function core_request(a)
 local cmd="check"
 if a.action=="core_install" then
  if type(a.version)~="string" or #a.version>17 or not a.version:match("^%d+%.%d+%.%d+$") then return bad("请重新检查核心版本。") end
  cmd="install "..a.version
 end
 local out=proc("/usr/lib/carbon/core-update "..cmd.." 2>/dev/null;echo $?",3500)
 if out=="4" then return bad("正在检查或更新核心，请稍候。") end
 if out~="queued\n0" then return bad("无法开始任务，请重新检查更新。") end
 return {ok=true,update=progress()}
end
-- Fixed /proc paths only. Never expose command arguments, users or environments.
local function process_snapshot()
 local fs=require "nixio.fs"
 local list={}
 local mem=read("/proc/meminfo")
 local total,idle,i=0,0,0
 for v in (read("/proc/stat"):match("^cpu +([^\n]+)") or ""):gmatch("%d+") do
  i=i+1
  if i<=8 then total=total+v end
  if i==4 or i==5 then idle=idle+v end
 end
 local up=tonumber(read("/proc/uptime"):match("%S+"))
 local cap=tonumber(mem:match("MemTotal:%s*(%d+)"))
 local avail=tonumber(mem:match("MemAvailable:%s*(%d+)"))
 assert(total>0 and up and cap and avail)
 local rollup=exists("/proc/self/smaps_rollup")
 local clipped=false
 for id in fs.dir("/proc") do
  if id:match("^%d+$") then
   if #list>=512 then clipped=true;break end
   local path="/proc/"..id
   local name,state,tail=read(path.."/stat"):match("^%d+ %((.*)%) (%a) (.*)$")
   if name then
    local v={}
    for token in tail:gmatch("%S+") do
     v[#v+1]=tonumber(token)
     if #v==19 then break end
    end
    if #v==19 then
     local kernel=math.floor(v[6]/2097152)%2==1
     local rss=kernel and 0 or read(path.."/status"):match("VmRSS:%s*(%d+)")
     local pss
     if rollup and not kernel then
      pss=read(path.."/smaps_rollup"):match("\nPss:%s*(%d+)")
     end
     list[#list+1]={name=name:sub(1,64):gsub("[^ -~]","?"),pid=tonumber(id),state=state,kernel=kernel,
       ppid=v[1],threads=v[17],ticks=v[11]+v[12],start=v[19],rss=tonumber(rss),pss=tonumber(pss)}
    end
   end
  end
 end
 assert(#list>0)
 return {ok=true,items=list,clipped=clipped,up=up,total=total,idle=idle,mem=cap,avail=avail,
   load=read("/proc/loadavg"):match("^([%d.]+ [%d.]+ [%d.]+)")}
end
local function line_snapshot(raw)
 local choice=read(D.."choice")
 local mode,target=choice:match("^(%a+) ([^%c]+)")
 local active=c.decode(read(D.."active.json"))
 local lines={}
 for _,v in ipairs(active.outbounds) do
  lines[#lines+1]={name=v.tag,kind=v.type}
 end
 local out={ok=true,lines=lines,mode=mode,selected=target}
 if exists(D.."pending") or not exists(D.."enabled") then return out end
 -- Read cached results only, never make automatic requests to remote nodes.
 local ok,data=pcall(c.decode,raw)
 if ok and type(data)=="table" and data.now==target and type(data.history)=="table" and
   choice==read(D.."choice") and not exists(D.."pending") then
  out.confirmed=true
  local last=data.history[#data.history]
  if type(last)=="table" and type(last.delay)=="number" and type(last.time)=="string" then
   out.delay=last.delay
   out.when=last.time
   out.clock=ngx.time()
  end
 end
 return out
end
-- Use only the active selector, never a client-supplied destination.
local function health_key(pid,choice)
 if not pid then return "" end
 return ref(pid..":"..choice)
end
local function proxy_health()
 local pid=identity()
 if not pid then return {ok=true,state="off",key=""} end
 local choice=read(D.."choice")
 local key=health_key(pid,choice)
 local function reply(state,delay)
  return {ok=true,key=key,state=state,delay=delay}
 end
 local mode,tag=choice:match("^(%a+) ([^%c]+)")
 if mode=="direct" then return reply("direct") end
 if (mode~="global" and mode~="rule") or not tag or not exists(D.."enabled") or exists(D.."pending") then return reply("pending") end
 local guard=proc("/usr/lib/carbon/net status 2>/dev/null")
 if guard~="guard\nhooks" then return reply("blocked") end
 local path=T.."health"
 local now=ngx.time()
 local saved,at,status,delay=read(path):match("^(%x+) (%d+) (%a+) (%d+)$")
 if saved==key and now>=tonumber(at) and now-at<(status=="pass" and 30 or 10) then
  return reply(status,tonumber(delay))
 end
 local fs=require "nixio.fs"
 local lock=path..".lock"
 local seen=fs.stat(lock,"mtime")
 if seen and (now-seen>15 or now<seen) then fs.rmdir(lock) end
 if not fs.mkdir(lock,"700") then return reply("pending") end
 local function current_node()
  local raw=proc("curl -qfsS --max-time 1 -K /etc/carbon/client http://127.0.0.1:19090/proxies/Proxy 2>/dev/null",1500)
  local valid,item=pcall(c.decode,raw)
  return valid and type(item)=="table" and item.now==tag and read(D.."choice")==choice and not exists(D.."pending") and exists(D.."enabled")
 end
 if not current_node() then fs.rmdir(lock);return reply("pending") end
 local raw=proc("curl -qfsS --max-time 6 -K /etc/carbon/client 'http://127.0.0.1:19090/proxies/Proxy/delay?timeout=5000&url=https%3A%2F%2Fwww.gstatic.com%2Fgenerate_204' 2>/dev/null",6500)
 local good,data=pcall(c.decode,raw)
 if not current_node() or identity()~=pid then fs.rmdir(lock);return reply("pending") end
 local ms=good and type(data)=="table" and tonumber(data.delay) or 0
 local state=ms>0 and "pass" or "fail"
 local f=io.open(path..".new","w")
 if f then f:write(key," ",ngx.time()," ",state," ",ms);f:close();os.rename(path..".new",path) end
 fs.rmdir(lock)
 return reply(state,ms)
end
function M.get_status(a)
 if not admin() then return bad("请从可信局域网登录原厂管理员面板。") end
 if a.inspect=="health" then
  if ngx.req.get_headers()["X-Carbon-Action"]~="1" then return bad("请从管理面板读取。") end
  return proxy_health()
 end
 if a.inspect=="processes" or a.inspect=="lines" then
  if ngx.req.get_headers()["X-Carbon-Action"]~="1" then return bad("请从管理面板读取。") end
  local raw=""
  if a.inspect=="lines" and exists(D.."enabled") and not exists(D.."pending") then
   raw=proc("curl -qfsS --max-time 1 -K /etc/carbon/client http://127.0.0.1:19090/proxies/Proxy 2>/dev/null")
  end
  local ok,result=pcall(a.inspect=="processes" and process_snapshot or line_snapshot,raw)
  if not ok then return bad("暂时无法读取状态。") end
  return result
 end
 if a.coreProgress==true then return {ok=true,update=progress()} end
 local p=identity();local saved=read(D.."config.json");local active=read(D.."active.json")
 local m,n=read(D.."choice"):match("^(%a+) ([^%c]+)")
 local stats={ok=true,enabled=exists(D.."enabled"),mode=m,selected=n,active=ref(active),saved=ref(saved),running=p~=nil,sys=sys(),nodes={}}
 stats.firstRun=initial()
 local data=c.decode(saved)
 stats.savedCount=#data.outbounds
 if stats.firstRun and stats.savedCount>0 then stats.firstNode=data.outbounds[1].tag end
 stats.healthKey=health_key(p,read(D.."choice"))
 stats.coreVersion=core_version(p);stats.coreUpdate=progress()
 stats.profile=current();stats.profileName=label(stats.profile)
 local raw=proc("/usr/lib/carbon/net status 2>/dev/null")
 stats.guard=raw:match("^guard")~=nil
 stats.hooks=raw:find("hooks",1,true)~=nil
 stats.pending=exists(D.."pending")
 for _,v in ipairs(c.decode(active).outbounds) do table.insert(stats.nodes,v.tag) end
 if p then
  local s=read("/proc/"..p.."/stat");local v={};for f in s:gmatch("%S+") do v[#v+1]=tonumber(f) or f end
  stats.age=math.max(0,stats.sys.up-(tonumber(v[22]) or 0)/100);stats.ticks=(tonumber(v[14]) or 0)+(tonumber(v[15]) or 0)
  stats.rss=tonumber(read("/proc/"..p.."/status"):match("VmRSS:%s*(%d+)"))
  if a.dashboard==true then
   local ok,obj=pcall(c.decode,proc("curl -fsS --max-time 2 -K /etc/carbon/client http://127.0.0.1:19090/connections | lua /usr/lib/carbon/summarize.lua"))
   if ok then stats.traffic=obj end
  end
 end
 if a.dashboard==true then
  stats.logs=read(T.."events"):sub(-4096)
 end
 return stats
end
function M.get_config(a)
 if not admin() then return bad("请在可信局域网的管理会话中编辑配置。") end
 if a.version=="profiles" then return profile_get() end
 local version=({saved="config",active="active",previous="previous",last="last-good"})[a.version]
 if not version then return bad("无效版本") end
 local content=read(D..version..".json")
 if #content==0 then return bad("此版本尚无记录。") end
 return {ok=true,content=content,profile=current(),ref=ref(read(D.."config.json"))}
end
local function log(msg)
 local s=read(T.."events")
 local f=io.open(T.."events","w"); if f then f:write(s:sub(-7600),os.date("%m-%d %H:%M:%S  "),msg,"\n");f:close() end
end
local function subscription(a)
 if type(a.content)~="string" or #a.content<1 or #a.content>4096 then return bad("链接或主机名长度无效。") end
 if initial() then
  if a.allowDirect~=true or identity() then return bad("首次订阅需明确允许使用当前网络。") end
 elseif not exists(D.."enabled") or not identity() or proc("/usr/lib/carbon/net status 2>/dev/null")~="guard\nhooks" then
  return bad("请先确认代理核心和接管规则已启用。")
 end
 local source=a.action=="subscribe" and {url=a.content} or {host=a.content}
 local tmp=proc("umask 077; mkdir -p /tmp/carbon && chmod 700 /tmp/carbon && mktemp /tmp/carbon/import.XXXXXX")
 if not tmp:match("^/tmp/carbon/import%.[%w]+$") then return bad("无法创建临时文件。") end
 local f=io.open(tmp,"w")
 if not f then os.remove(tmp);return bad("写入失败。") end
 local good=f:write(c.encode(source));f:close()
 local data=good and proc("timeout 16 lua /usr/lib/carbon/subscription.lua "..tmp.." 2>/dev/null",18000) or ""
 os.remove(tmp)
 if data=="" then return bad(source.url and "订阅读取失败。请检查公网 HTTPS 链接、证书、响应大小和节点连接。不跟随重定向。" or "域名未解析到可用的公网 IPv4。") end
 if source.url then return {ok=true,body=ngx.encode_base64(data)} end
 return {ok=true,address=data}
end
-- These admin-only probes are always manual. Never accept a target from RPC.
local function diagnostic(action,key)
 local pid=identity()
 local choice=read(D.."choice")
 local mode,tag=choice:match("^(%a+) ([^%c]+)")
 if not pid or not tag or key~=health_key(pid,choice) then return bad("线路已切换，请刷新重测。") end
 if mode~="global" and not (action=="diag_delay" and mode=="rule") then return bad("请在全局模式下检测。") end
 local function stable()
  if not exists(D.."enabled") or not exists(D.."protected") or exists(D.."pending") or
   identity()~=pid or read(D.."choice")~=choice or proc("/usr/lib/carbon/net status 2>/dev/null")~="guard\nhooks" then return false end
  local ok,item=pcall(c.decode,proc("curl -qfsS --max-time 1 -K /etc/carbon/client http://127.0.0.1:19090/proxies/Proxy 2>/dev/null",1500))
  return ok and type(item)=="table" and item.now==tag
 end
 local function json(raw)
  local ok,v=pcall(c.decode,raw)
  if ok and type(v)=="table" then return v end
  return {}
 end
 local function risk(v,score,hosting,check)
  if type(v)~="table" or type(score)~="number" or not (score>=0 and score<=100) or
   type(hosting)~="boolean" then return end
  local labels={score=score,datacenter=hosting}
  for _,k in ipairs({"vpn","proxy","tor"}) do
   local flag=v[check and k or "is_"..k]
   if type(flag)~="boolean" then return end
   labels[k]=flag
  end
  if check then
   if type(v.compromised)~="boolean" then return end
   labels.compromised=v.compromised
  end
  return labels
 end
 local function probe()
  local r={ok=true,key=key}
  if not stable() then return bad("线路或保护状态不稳定，请稍后重测。") end
  if action=="diag_delay" then
   local ms=json(proc("curl -qfsS --max-time 6 -K /etc/carbon/client 'http://127.0.0.1:19090/proxies/Proxy/delay?timeout=5000&url=https%3A%2F%2Fwww.gstatic.com%2Fgenerate_204' 2>/dev/null",6500)).delay
   if type(ms)~="number" or not (ms>0 and ms<=6000) then return bad("节点延迟检测未收到有效响应。") end
   r.delay=ms
  else
   local trace=proc("curl -qfsS -4 --proxy '' --max-time 5 --max-filesize 4096 --connect-to one.one.one.one:443:127.0.0.1:15460 https://one.one.one.one/cdn-cgi/trace 2>/dev/null",5500)
   local ip=("\n"..trace.."\n"):match("\nip=([0-9.]+)\n")
   local country=("\n"..trace.."\n"):match("\nloc=([A-Z][A-Z])\n")
   if not dofile("/usr/lib/carbon/public.lua")(ip) then return bad("无法核实代理出口。") end
    -- Serialize each external lookup with explicit stop/release. Recheck
    -- the original global process inside the lock before sending traffic.
    local prefix=[[exec 9>/var/lock/carbon-op.lock
flock -n 9 && test -e /etc/carbon/enabled && test -e /etc/carbon/protected && test ! -e /etc/carbon/pending &&
grep -q '^global ' /etc/carbon/choice && grep -qF /tmp/carbon/runtime.json /proc/]]..pid..[[/cmdline &&
/usr/lib/carbon/net verify >/dev/null 2>&1 || exit 1
]]
   if action=="diag_rtc" then r.ip=ip
   elseif action=="diag_dns" then
    if not country then return bad("无法核实出口地区。") end
    r.country=country
    r.regions={}
    for _=1,3 do
     -- The client-facing listener exercises the active resolver, not a
     -- predetermined upstream or the automatic failover probe path.
     local txt=proc(prefix..[[id=$(hexdump -n4 -e '4/1 "%02x"' /dev/urandom) || exit 1
dig +time=3 +tries=1 +short @127.0.0.1 -p 15453 "$id-compress.test.dnscheck.tools" TXT 2>/dev/null]],3500)
     for line in txt:gmatch("[^\r\n]+") do
      local cc=line:match('^"FROM: .*, ([A-Z][A-Z])"$')
      if cc then table.insert(r.regions,cc);break end
     end
    end
    if #r.regions==0 then return bad("未获取到递归解析器地区。") end
   else
    local curl="curl -qfsS -4 --proxy '' --max-time 5 --max-filesize 16384 "
    r.country=country
    local q=json(proc(prefix..curl.."'https://api.ipquery.io/?format=json' 2>/dev/null | head -c 16385",6200))
    if q.ip==ip and type(q.risk)=="table" then r.ipquery=risk(q.risk,q.risk.risk_score,q.risk.is_datacenter,false) end
    -- GL 4.9.2 provides a read-only ngx.pipe shim. Read the comparison
    -- address inside the shell, never in argv or a temporary file. Keep
    -- the lookup only when it matches the original validated exit.
    local cmd=prefix..[=[target=$(curl -qfsS -4 --proxy '' --max-time 3 --max-filesize 4096 --connect-to one.one.one.one:443:127.0.0.1:15460 https://one.one.one.one/cdn-cgi/trace 2>/dev/null | sed -n 's/^ip=\([0-9.]*\)$/\1/p')
TARGET_IP="$target" lua -e 'assert(dofile("/usr/lib/carbon/public.lua")(os.getenv("TARGET_IP")))' 2>/dev/null || exit 1
printf 'url = "https://proxycheck.io/v3/%s?vpn=1&risk=1"\n' "$target" | ]=]..curl.."-K - 2>/dev/null | head -c 16385"
    local p=json(proc(cmd,9200))
    if p.status=="ok" and type(p[ip])=="table" and type(p[ip].detections)=="table" then
     local v=p[ip].detections
     r.proxycheck=risk(v,v.risk,v.hosting,true)
    end
    if not r.proxycheck and not r.ipquery then return bad("两家风险服务均无有效结果，请稍后重试。") end
   end
  end
  if not stable() then return bad("线路发生变化，请重新检测。") end
  return r
 end
 local fs=require "nixio.fs"
 local lock=T.."diagnostic.lock"
 local mtime=fs.stat(lock,"mtime")
 if mtime and (ngx.time()-mtime>45 or ngx.time()<mtime) then fs.rmdir(lock) end
 if not fs.mkdir(lock,"700") then return bad("检测正在进行，请稍后重试。") end
 -- Firmware uses Lua 5.1 cosockets. Never wrap a yielding probe in pcall.
 -- Failed workers leave only a short-lived directory, no query data.
 local result=probe()
 fs.rmdir(lock)
 return result
end
function M.update(a)
 if not admin() or ngx.req.get_headers()["X-Carbon-Action"]~="1" then return bad("请从可信局域网的管理会话操作。") end
 if exists(D.."pending") then return bad("切换尚未完成，已保留阻断。请管理员核对待提交选择并执行恢复检查。") end
 local action=a.action
 if action=="diag_delay" or action=="diag_rtc" or action=="diag_dns" or action=="diag_ip" then return diagnostic(action,a.ref) end
 if initial() and not ({subscribe=true,resolve_host=true,validate=true,save=true,start=true})[action] then return bad("请先添加节点并启动代理。") end
 if action=="core_check" or action=="core_install" then return core_request(a) end
 if action=="subscribe" or action=="resolve_host" then return subscription(a) end
 if action=="use_profile" or action=="delete_profile" then
  local id=a.profile
  if not profile_id(id) or id==current() or a.current~=current() or a.ref~=ref(read(D.."config.json")) then return bad("配置已变更，请刷新后再试。") end
  local content=read(D.."profiles/"..id..".json")
  if content=="" or ref(content)~=a.target then return bad("目标版本已变更，请重新选择。") end
  if action=="delete_profile" then
   if id=="default" then return bad("默认配置不可删除。") end
   return run("delete_profile "..id.." "..a.target)
  end
  if not validTag(a.node) then return bad("请选择节点。") end
  return run("use_profile",id,a.node,a.ref,a.target,a.current)
 end
 if action=="new_profile" then
  if initial() then return bad("请先将节点保存到默认配置并开启代理。") end
  if type(a.content)~="string" or #a.content<3 or #a.content>131072 then return bad("配置长度无效。") end
  local name=a.name
  if type(name)~="string" or #name>96 or trim(name)=="" or name:find("[%c<>]") then return bad("请使用简短的配置名称。") end
  if a.ref~=ref(read(D.."config.json")) or a.current~=current() then return bad("请刷新后重试。") end
  if #list_profiles()>=8 then return bad("最多保留 8 份配置。") end
  for _,id in ipairs(list_profiles()) do if label(id)==trim(name) then return bad("配置名称已存在。") end end
  local id="p-"..ref(a.content..ngx.now()):sub(1,12)
  local tmp=proc("umask 077; mktemp /tmp/carbon/create.XXXXXX")
  if not tmp:match("^/tmp/carbon/create%.[%w]+$") then return bad("暂存失败。") end
  local function write(path,data)
   local f=io.open(path,"w");if not f then return false end
   local wr=f:write(data);return f:close() and wr
  end
  local ok=write(tmp,a.content) and write(tmp..".name",trim(name))
  local result=ok and run("new_profile "..id.." "..tmp.." "..a.ref) or bad("保存失败。")
  os.remove(tmp);os.remove(tmp..".name")
  if result.ok then result.id=id end
  return result
 end
 if action=="stop-direct" then
  if a.confirmDirect~=true then return bad("请确认关闭代理并恢复直连。") end
  local result=run("stop_direct")
  log("关闭代理并恢复直连"..(result.ok and " 成功" or " 未完成"))
  if not result.ok then return bad("关闭并直连未完成，请检查核心和保护状态后重试。") end
  return result
 end
 local cmd=({start="start",stop="stop",release="release",restart="restart",reload="reload"})[action]
 if action=="reload" or action=="start" then
  local current=ref(read(D.."config.json"))
  if a.ref~=current then return bad("配置有变化，请确认版本后重试。") end
  cmd=action.." "..current
 end
 if action=="select" then
  if not ({global=true,rule=true,direct=true})[a.mode] or not validTag(a.node) then return bad("无效的选择") end
  cmd="select "..a.mode
 end
 local result
 if action=="save" or action=="validate" then
  if type(a.content)~="string" or #a.content>131072 or #a.content<3 then return bad("文件须在 128 KiB 以内。") end
  if a.current and a.current~=current() then return bad("当前配置已切换，请重新打开。") end
  local old=read(D.."config.json");if action=="save" and ref(old)~=a.ref then return bad("另一个会话已更改配置，请刷新。") end
  local tmp=proc("umask 077; mkdir -p /tmp/carbon && chmod 700 /tmp/carbon && mktemp /tmp/carbon/edit.XXXXXX")
  if not tmp:match("^/tmp/carbon/edit%.[%w]+$") then return bad("暂存失败") end
  local f=io.open(tmp,"w"); if not f then return bad("暂存失败") end
  local wr=f:write(a.content);local closed=f:close()
  if not wr or not closed then os.remove(tmp);return bad("空间不足") end
  result=run(action.." "..tmp.." "..ref(old))
  os.remove(tmp)
  if result.ok then result.ref=ref(read(D.."config.json")) end
 elseif cmd then
  result=run(cmd,action=="select" and a.node or nil)
 else return bad("操作不支持") end
 if action~="validate" then
  local labels={start="启动",stop="停止并保留保护",restart="重启",select="切换路由",save="保存配置",reload="重载配置",release="解除断网保护"}
  log((labels[action] or action)..(action=="select" and (" "..a.mode.." / "..a.node) or "")..(result.ok and " 成功" or " 失败"))
 end
 return result
end
return M
