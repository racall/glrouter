-- Build a constrained local profile. Never merge untrusted runtime/dialer options.
local json=require "cjson"
local dir="/etc/carbon/"
local function read(p) local f=assert(io.open(p));local s=f:read("*a");f:close();return s end
local function text(s,n) assert(type(s)=="string" and #s>0 and #s<=(n or 200) and not s:find("[%c%s]"),"invalid field");return s end
local function ip(s)
 text(s,15); assert(s:match("^%d+%.%d+%.%d+%.%d+$"))
 for a in s:gmatch("%d+") do assert(tonumber(a)<=255 and tostring(tonumber(a))==a) end
 return s
end
local function keys(obj,list)
 assert(type(obj)=="table")
 for k in pairs(obj) do assert(type(k)=="string" and (" "..list.." "):find(" "..k.." ",1,true) and not k:find("%s"),"unsupported key") end
end
-- One portable, versioned profile. Pin safety-critical rules even on imports.
-- Resolve a rule set's relative filename only inside the verified local bundle.
local route={
 rule_set={
  {tag="cn-domains",file="geosite-cn.srs"},
  {tag="foreign",file="geosite-geolocation-!cn.srs"},
  {tag="cn-ips",file="geoip-cn.srs"}
 },
 rules={
  {clash_mode="Global",outbound="Proxy"},
  {clash_mode="Direct",outbound="direct"},
  {clash_mode="Rule",domain_suffix={"hk","mo","tw"},outbound="Proxy"},
  {clash_mode="Rule",rule_set="foreign",outbound="Proxy"},
  {clash_mode="Rule",rule_set="cn-domains",outbound="direct"},
  {clash_mode="Rule",from="rules.direct_suffix",outbound="direct"},
  {clash_mode="Rule",from="rules.direct_cidr",outbound="direct"},
  {clash_mode="Rule",rule_set="cn-ips",outbound="direct"}
 },
 final="Proxy"
}
local resolvers={
 servers={
  {type="https",tag="remote",server="1.1.1.1",server_port=443,path="/dns-query",tls={enabled=true,server_name="cloudflare-dns.com"},detour="Proxy"},
  {type="https",tag="domestic",server="223.5.5.5",server_port=443,path="/dns-query",tls={enabled=true,server_name="dns.alidns.com"}},
  {type="hosts",tag="local-hosts",path={"/etc/hosts"}}
 },
 rules={
  {domain_suffix={"lan","local","localhost","home.arpa","168.192.in-addr.arpa","10.in-addr.arpa","ip6.arpa"},server="local-hosts"},
  {domain_regex={"^[^.]+[.]?$","[.](1[6-9]|2[0-9]|3[01])[.]172[.]in-addr[.]arpa[.]?$"},server="local-hosts"},
  {clash_mode="Direct",server="domestic"},
  {clash_mode="Rule",domain_suffix={"hk","mo","tw"},server="remote"},
  {clash_mode="Rule",rule_set="foreign",server="remote"},
  {clash_mode="Rule",rule_set="cn-domains",server="domestic"},
  {clash_mode="Rule",from="rules.direct_suffix",server="domestic"}
 },
 final="remote",strategy="ipv4_only"
}
local function same(a,b)
 if type(a)~="table" then return a==b end
 if type(b)~="table" then return false end
 for k,v in pairs(a) do if not same(v,b[k]) then return false end end
 for k in pairs(b) do if a[k]==nil then return false end end
 return true
end
table.insert(route.rule_set,{tag="ads",file="geosite-category-ads-all.srs"})
for _,item in ipairs(route.rule_set) do
 local repo=item.tag=="cn-ips" and "sing-geoip" or "sing-geosite"
 item.type="remote"
 item.format="binary"
 item.url="https://raw.githubusercontent.com/SagerNet/"..repo.."/rule-set/"..item.file
 item.http_client={detour="Proxy",connect_timeout="10s"}
 item.initial_path=item.file
 item.file=nil
 item.update_interval="1d"
end
table.insert(route.rules,3,{clash_mode="Rule",rule_set="ads",action="reject"})
table.insert(resolvers.rules,4,{clash_mode="Rule",rule_set="ads",action="predefined",rcode="NXDOMAIN"})
-- Protected profile defaults. DNS rules are stored in the document and
-- compiled in file order, after hosts and Rule-mode ad blocking.
table.insert(resolvers.servers,{type="fakeip",tag="fakeip",inet4_range="198.19.0.0/16"})
for i,m in ipairs({"Global","Rule"}) do
 table.insert(resolvers.rules,4+i,{clash_mode=m,inbound={"dns-in"},query_type={"A"},server="fakeip",rewrite_ttl=30})
end
-- Keep ICE connectivity checks and the following media on the selected node.
-- A short STUN-only flow timeout can expire between consent checks.
local function addMedia(r)
 for _,m in ipairs({"Global","Rule"}) do
  local at=1
  if m=="Rule" then
   for i,v in ipairs(r.rules) do if v.rule_set=="ads" then at=i+1;break end end
  end
  table.insert(r.rules,at,{clash_mode=m,protocol={"stun","dtls"},outbound="Proxy",udp_timeout="90s"})
  table.insert(r.rules,at+1,{clash_mode=m,port={5349},port_range={"3478:3481","19302:19309"},outbound="Proxy",udp_timeout="90s"})
  table.insert(r.rules,at+2,{clash_mode=m,domain_regex={"(?i)(^|[.])(stun|turn)s?([0-9]+|-[a-z0-9-]+)?[.]"},outbound="Proxy",udp_timeout="90s"})
 end
end
addMedia(route)

-- Preserve the FakeIP mapping, but resolve the restored domain before ANY
-- terminating Global route. No remote-end DNS retry on NODATA or private IPs.
local restricted={"0.0.0.0/8","10.0.0.0/8","100.64.0.0/10","127.0.0.0/8","169.254.0.0/16","172.16.0.0/12","192.0.0.0/24","192.0.2.0/24","192.88.99.0/24","192.168.0.0/16","198.18.0.0/15","198.51.100.0/24","203.0.113.0/24","224.0.0.0/3","::/0"}
table.insert(route.rules,1,{clash_mode="Global",action="resolve",server="remote",strategy="ipv4_only",timeout="5s"})
table.insert(route.rules,2,{clash_mode="Global",ip_cidr=restricted,action="reject"})
table.insert(route.rules,3,{clash_mode="Global",ip_cidr={"0.0.0.0/0"},invert=true,action="reject"})
-- Alternate resolvers receive only the router's synthetic TXT tests until
-- both country samples agree. All real DNS remains inside the selected node.
table.insert(resolvers.servers,{type="https",tag="google",server="8.8.8.8",server_port=443,path="/dns-query",tls={enabled=true,server_name="dns.google"},detour="Proxy"})
table.insert(resolvers.servers,{type="https",tag="quad9",server="9.9.9.9",server_port=443,path="/dns-query",tls={enabled=true,server_name="dns.quad9.net"},detour="Proxy"})
table.insert(resolvers.rules,1,{inbound={"dns-in","local-dns"},action="route-options",remove_client_subnet=true})
for i,name in ipairs({"remote","google","quad9"}) do
 table.insert(resolvers.rules,1+i,{inbound={"local-dns"},clash_mode="Global",query_type={"TXT"},domain_regex={"^[0-9a-f]{8}-compress[.]"..({"test","test-alg14","test-alg15"})[i].."[.]dnscheck[.]tools[.]?$"},server=name})
end
resolvers.cache_capacity=2048
resolvers.optimistic={enabled=true,timeout="30s"}
local profile=json.decode(read(arg[1]))
keys(profile,"outbounds log rules route dns")
if profile.route==nil and profile.dns==nil then profile.route=route;profile.dns=resolvers end
if not same(route,profile.route) or not same(resolvers,profile.dns) then os.exit(10) end
if arg[2]=="profile" then print(json.encode(profile));return end
keys(profile.log,"level");keys(profile.rules,"direct_suffix direct_cidr")
assert(({warn=true,info=true,error=true,debug=true})[profile.log.level])
local nodes=profile.outbounds
assert(type(nodes)=="table" and #nodes>=1)
local mode,argtag=arg[2],arg[3]
assert(mode=="global" or mode=="rule" or mode=="direct")
local base=arg[0]:match("^(.*)/") or "."
local policy=dofile(base.."/nodes.lua")
local public=dofile(base.."/public.lua")
local found,seen=false,{}
for _,n in ipairs(nodes) do
 if not policy.tag(n.tag) then os.exit(11) end
 if seen[n.tag] then os.exit(12) end
 if not pcall(policy.check,n) then os.exit(16) end
 seen[n.tag]=true;if n.tag==argtag then found=true end
 assert(public(n.server),"public IPv4 required")
 assert(type(n.server_port)=="number" and n.server_port>0 and n.server_port<=65535 and n.server_port%1==0)
end
-- Only editor validation, save and explicit reload/start may follow a rename.
-- Compare the full outbound except for its name. Never infer from array order.
if arg[6]=="edit" then
 local old
 for _,n in ipairs(json.decode(read(dir.."active.json")).outbounds) do
  if n.tag==argtag then old=n;break end
 end
 if not old then os.exit(13) end
 old.tag=nil
 local match,count=nil,0
 for _,n in ipairs(nodes) do
  local name=n.tag;n.tag=nil
  if same(old,n) then
   match=name;count=count+1
   if name==argtag then n.tag=name;count=1;break end
  end
  n.tag=name
 end
 if count==1 then argtag=match;found=true
 elseif count>1 then os.exit(13) end
end
if not found then os.exit(13) end
local test=arg[4]=="test"
local root=arg[5]
local function array(a,max)
 assert(type(a)=="table" and (not max or #a<=max))
 for i in pairs(a) do assert(type(i)=="number" and i>=1 and i<=#a) end
 return a
end
array(nodes)
local custom,cidrs={},{}
for _,d in ipairs(array(profile.rules.direct_suffix,3000)) do
 d=text(d,253):lower()
 assert(d=="cn" or d:match("^[a-z0-9][a-z0-9.-]*%.[a-z][a-z]+$"),"invalid suffix")
 assert(not d:find("..",1,true) and not d:find("%-%.") and not d:find("%.%-"))
 for part in d:gmatch("[^.]+") do assert(#part<=63) end
 custom[#custom+1]=d
end
for _,v in ipairs(array(profile.rules.direct_cidr,3000)) do
 local address,len=text(v,18):match("^([%d.]+)/(%d+)$")
 ip(address);len=tonumber(len)
 assert(len>=8 and len<=32,"overbroad network")
 local a,b,c,d=address:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
 local n=(((a*256+b)*256+c)*256+d)
 assert(n%2^(32-len)==0 and a~="0" and tonumber(a)<224)
 -- The old RFC1918 defaults remain editable, but never authorize a WAN bypass.
 if v~="10.0.0.0/8" and v~="172.16.0.0/12" and v~="192.168.0.0/16" then
  cidrs[#cidrs+1]=v
 end
end
local group={type="selector",tag="Proxy",outbounds={},default=argtag,interrupt_exist_connections=true}
local out={group}
for _,n in ipairs(nodes) do
 group.outbounds[#group.outbounds+1]=n.tag
 n.routing_mark=0xcb57
 out[#out+1]=n
end
out[#out+1]={type="direct",tag="direct",domain_resolver="domestic",routing_mark=0xcb58}
local defaultMode=({global="Global",rule="Rule",direct="Direct"})[mode]
local secret=read(dir.."api.key"):match("%x+");assert(#secret>=48)
local rules={{inbound=test and "dns-in" or {"dns-in","local-dns","dns-lan6"},action="hijack-dns"},{action="sniff",timeout="400ms"},{protocol="dns",action="hijack-dns"}}
local dns={servers=profile.dns.servers,rules={},final=profile.dns.final,strategy=profile.dns.strategy}
dns.servers[2].routing_mark=0xcb58
if mode=="global" then
 dns.cache_capacity=profile.dns.cache_capacity
 dns.optimistic=profile.dns.optimistic
else
 table.remove(dns.servers);table.remove(dns.servers)
end
local route={rules=rules,final=profile.route.final,default_domain_resolver=mode=="direct" and "domestic" or "remote"}
local function compile(rule,list)
 if rule.clash_mode and rule.clash_mode~=defaultMode then return end
 if rule.from then
  local suffix=rule.from=="rules.direct_suffix"
  local values=suffix and custom or cidrs
  if #values==0 then return end
  rule[suffix and "domain_suffix" or "ip_cidr"]=values
  rule.from=nil
 end
 list[#list+1]=rule
end
for _,rule in ipairs(profile.dns.rules) do if not rule.clash_mode then compile(rule,dns.rules) end end
for _,m in ipairs({"Global","Rule","Direct"}) do
 if m~=defaultMode then
  rules[#rules+1]={clash_mode=m,action="reject"}
  dns.rules[#dns.rules+1]={clash_mode=m,action="reject"}
 end
end
rules[#rules+1]={ip_cidr={"0.0.0.0/8","10.0.0.0/8","100.64.0.0/10","127.0.0.0/8","169.254.0.0/16","172.16.0.0/12","192.168.0.0/16","224.0.0.0/3","::/0"},action="reject"}
if mode=="rule" then
 assert(root and root:sub(1,1)=="/","verified rules required")
 route.rule_set={}
 for _,item in ipairs(profile.route.rule_set) do
  if item.type=="remote" then
   item.initial_path=root.."/"..item.initial_path
   route.rule_set[#route.rule_set+1]=item
  else
   route.rule_set[#route.rule_set+1]={type="local",format="binary",tag=item.tag,path=root.."/"..item.file}
  end
 end
end
for _,rule in ipairs(profile.route.rules) do compile(rule,rules) end
for _,rule in ipairs(profile.dns.rules) do if rule.clash_mode then compile(rule,dns.rules) end end
if mode=="global" then
 -- Do not even construct a direct outbound or domestic resolver in Global.
 table.remove(dns.servers,2)
 table.remove(out)
end
local c={log={level=profile.log.level,timestamp=true},services={{type="api",tag="dashboard-api",listen="127.0.0.1",listen_port=19091,secret=secret,dashboard="/usr/lib/carbon/dashboard"}},
 experimental={clash_api={default_mode=defaultMode,external_controller="127.0.0.1:19090",secret=secret}},
 dns=dns,
 inbounds={{type="direct",tag="local-dns",listen="127.0.0.1",listen_port=15452},{type="direct",tag="dns-in",listen="::",listen_port=15453},{type="redirect",tag="tcp-in",listen="0.0.0.0",listen_port=15454},{type="tproxy",network="udp",tag="udp-in",listen="0.0.0.0",listen_port=15455}},
 outbounds=out,route=route}
-- Keep the canonical profile portable. On Linux a link-local UDP reply
-- needs the incoming interface even when batched I/O loses its scope ID.
-- Do not bind the shared IPv4, loopback or guest listener to the LAN.
if not test then
 table.insert(c.inbounds,{type="direct",network="udp",tag="dns-lan6",listen="::",listen_port=15458,bind_interface="br-lan"})
 for _,r in ipairs(dns.rules) do
  if type(r.inbound)=="table" then
   for _,tag in ipairs(r.inbound) do
    if tag=="dns-in" then table.insert(r.inbound,"dns-lan6");break end
   end
  end
 end
end
-- Direct issues only real answers. Test instances never open the live cache.
local fake=false
for i=#dns.servers,1,-1 do
 if dns.servers[i].type=="fakeip" then
  if mode=="direct" then table.remove(dns.servers,i) else fake=true end
 end
end
if mode=="global" and not test then
 -- Only a local probe can reach this fixed HTTPS endpoint. It cannot fall
 -- through to WAN if the user stops the proxy during a country check.
 table.insert(c.inbounds,{type="direct",network="tcp",tag="exit-check",listen="127.0.0.1",listen_port=15460,override_address="1.1.1.1",override_port=443})
end
if fake and not test then
 -- Keep the existing mapping database across upgrades and Global/Rule switches.
 c.experimental.cache_file={enabled=true,path=dir.."video-cache.db",cache_id="video-v1",store_fakeip=true}
end
if test then
 c.log.level="debug"; c.log.timestamp=false
 c.experimental.clash_api.external_controller="127.0.0.1:19190"
 c.services[1].listen_port=19191
 c.inbounds={{type="mixed",tag="test",listen="127.0.0.1",listen_port=15456},{type="direct",tag="dns-in",listen="127.0.0.1",listen_port=15457}} end
print(json.encode(c))
