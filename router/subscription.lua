-- Executed by the authenticated RPC in a bounded child. No URL in argv or logs.
local j=require "cjson"
local public=dofile("/usr/lib/carbon/public.lua")
local path=assert(arg[1])
assert(path:match("^/tmp/carbon/import%.[%w]+$"))
local f=assert(io.open(path));local req=j.decode(f:read("*a"));f:close()
local own={}
for s in io.popen("ip -4 -o addr show"):lines() do own[s:match("inet (%d+%.%d+%.%d+%.%d+)") or ""]=true end
local function resolve(host)
 assert(type(host)=="string" and #host<=253 and host:match("^[%w][%w%.%-]*[%w]$"))
 host=host:lower()
 if public(host) and not own[host] then return host end
 assert(host:match("%.[a-z][a-z]+$") and not host:find("..",1,true))
 for word in host:gmatch("[^.]+") do assert(#word<=63 and not word:match("^%-") and not word:match("%-$")) end
 for _,suffix in ipairs({".local",".lan",".localhost",".internal",".home.arpa"}) do assert(host:sub(-#suffix)~=suffix) end
 local ip=require("socket").dns.toip(host..".")
 assert(public(ip) and not own[ip])
 return ip
end
if req.host then
 print(resolve(req.host))
 return
end
local url=req.url
assert(type(url)=="string" and #url<=4096 and not url:find('[%c%s"\\#]'))
local authority=url:match("^https://([^/%?]+)")
local h,p=assert(authority):match("^([%w%.%-]+):(%d+)$")
if not h then h=authority;p="443" end
assert(#p<=5 and tonumber(p)>0 and tonumber(p)<=65535 and tostring(tonumber(p))==p)
local addr=resolve(h)
local out=assert(io.open(path,"w"))
assert(out:write('url = "'..url..'"\nresolve = "'..h..':'..p..':'..addr..'"\n'))
assert(out:close())
local cmd="curl -q -g -4 -sSf --proto '=https' --proxy '' --connect-timeout 5 --max-time 12 --max-filesize 524288 -A 'sing-box/1.14.12' -K "..path.." -w '%{http_code}' 2>/dev/null && printf DONE"
local stream=assert(io.popen(cmd))
local data=stream:read(524296)
stream:close()
assert(data and #data>7 and #data<=524295 and data:sub(-7)=="200DONE")
io.write(data:sub(1,-8))
