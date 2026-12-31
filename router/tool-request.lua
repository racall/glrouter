-- Parse a single unary request from the bundled dashboard. Rebuild a canonical
-- frame so unrecognised fields, duplicate targets and alternate exits cannot pass.
local public=dofile("/usr/lib/carbon/public.lua")
local function pack(n)
 if n<128 then return string.char(n) end
 return string.char(128+n%128,math.floor(n/128))
end
local function field(i,s) return string.char(i*8+2)..pack(#s)..s end
local function frame(s)
 return "\0\0\0"..string.char(math.floor(#s/256),#s%256)..s
end
local function host(s)
 if not s or #s>253 then return false end
 if public(s) then return true end
 s=s:lower()
 if not s:match("^[a-z0-9][a-z0-9.-]*%.[a-z][a-z]+$") or s:find("..",1,true) then return false end
 for label in s:gmatch("[^.]+") do
  if #label>63 or label:match("^%-") or label:match("%-$") then return false end
 end
 for _,suffix in ipairs({".local",".lan",".localhost",".internal",".home.arpa"}) do
  if s:sub(-#suffix)==suffix then return false end
 end
 return true
end
local function decode(s)
 if type(s)~="string" or #s<6 or #s>2048 or frame(s:sub(6))~=s then return end
 local i,t=6,{}
 while i<=#s do
  local key,n=s:byte(i,i+1)
  if not n or t[key] then return end
  i=i+2
  if key==10 or key==18 then
   if n>=128 then
    local hi=s:byte(i);i=i+1
    if not hi or hi<1 or hi>15 then return end
    n=n-128+128*hi
   end
   if n==0 or i+n-1>#s then return end
   t[key]=s:sub(i,i+n-1);i=i+n
  elseif (key==24 or key==40) and n==1 then t[key]=n
  elseif key==32 and (n==20 or n==30 or n==60) then t[key]=n
  else return end
 end
 if t[10] then return t end
end
return function(method,body,mode,node)
 local t=decode(body)
 if not t then return nil,"Invalid dashboard request" end
 if not node or not ({global=true,rule=true,direct=true})[mode] then return nil,"Service not ready" end
 local direct=mode=="direct"
 local target=t[10]
 local exit=direct and "direct" or "Proxy"
 if method=="URLTest" then
  if t[18] or t[24] or t[32] or t[40] then return end
  if direct then return nil,"Switch to Global or Rule to test the selected proxy" end
  if target~="Proxy" and target~=node then return nil,"Select this node in Groups first" end
  return frame(field(1,node))
 end
 if t[18] and t[18]~=exit and (direct or t[18]~=node) then
  return nil,"Use Default or select the active outbound in Groups"
 end
 if method=="StartNetworkQualityTest" then
  local h=target:match("^https://([%w.%-]+)/")
  if not host(h) or target:find("[%c%s\\#]") or not t[32] then return nil,"Use a public HTTPS configuration URL" end
  if direct and target~="https://mensura.cdn-apple.com/api/v1/gm/config" then return nil,"Use the default test URL in Direct mode" end
  return frame(field(1,target)..field(2,exit)..(t[24] and "\24\1" or "")..string.char(32,t[32])..(t[40] and "\40\1" or ""))
 elseif method=="StartSTUNTest" then
  local h,p=target:match("^([%w.%-]+):(%d+)$")
  if t[24] or t[32] or t[40] or not host(h) or #p>5 or tonumber(p)<1 or tonumber(p)>65535 then return nil,"Use a public STUN host and port" end
  if direct and target~="stun.voipgate.com:3478" then return nil,"Use the default STUN server in Direct mode" end
  return frame(field(1,target)..field(2,exit))
 end
end
