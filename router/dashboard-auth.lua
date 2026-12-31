-- Only the GL administrator can reach the local native service.
local function deny(code) return ngx.exit(code or 403) end
local src=ngx.var.remote_addr
local addr=ngx.var.server_addr
if not (src=="127.0.0.1" or src=="::1" or
  (src:match("^192%.168%.8%.%d+$") and addr=="192.168.8.1")) then return deny() end
local cookie="; "..(ngx.var.http_cookie or "")
local sid=cookie:match(";%s*Admin%-Token=([%w_%-]+)")
if not sid or #sid>160 then return deny(401) end
ngx.ctx.sid=sid
local session=require("oui.rpc").session()
if not session or session.aclgroup~="root" then return deny(401) end
local verb=ngx.req.get_method()
local origin=ngx.var.http_origin
if origin and origin~=ngx.var.scheme.."://"..ngx.var.http_host then return deny() end
if ngx.var.uri:sub(1,11)=="/dashboard/" then
 if verb~="GET" and verb~="HEAD" then return deny(405) end
 return
end
local method=ngx.var.uri:match("^/daemon%.StartedService/(%w+)$")
local tools={StartNetworkQualityTest=true,StartSTUNTest=true,URLTest=true}
local allowed={
 SubscribeUSBIPServerStatus=true,SubscribeOpenConnectStatus=true,SubscribeOpenVPNStatus=true,
 SubscribeTailscaleStatus=true,GetVersion=true,SubscribeServiceStatus=true,SubscribeLog=true,GetDefaultLogLevel=true,
 SubscribeStatus=true,SubscribeGroups=true,GetClashModeStatus=true,SubscribeClashMode=true,
 SubscribeConnections=true,GetDeprecatedWarnings=true,GetStartedAt=true,SubscribeOutbounds=true,
 SetGroupExpand=true,CloseConnection=true,CloseAllConnections=true,ClearLogs=true,
 SelectOutbound=true,SetClashMode=true
}
if not (allowed[method] or tools[method]) or not origin then return deny() end
if verb~="POST" and not (verb=="GET" and ngx.var.http_upgrade=="websocket" and method:match("^Subscribe")) then return deny(405) end
if tools[method] then
 if verb~="POST" or ngx.var.content_type~="application/grpc-web+proto" then return deny(415) end
 local len=tonumber(ngx.var.content_length)
 if not len or len<6 or len>2048 then return deny(400) end
 local dir="/etc/carbon/"
 local function first(name)
  local f=io.open(dir..name,"r")
  if not f then return end
  local s=f:read("*l");f:close();return s or ""
 end
 if not first("enabled") or not first("protected") or first("pending") then return deny(503) end
 local mode,node=(first("choice") or ""):match("^(%a+) (.+)$")
 ngx.req.read_body()
 local data,why=dofile("/usr/lib/carbon/tool-request.lua")(method,ngx.req.get_body_data(),mode,node)
 if not data then
  local msg="grpc-status: 3\r\ngrpc-message: "..(why or "Invalid tool request").."\r\n"
  ngx.header.content_type="application/grpc-web+proto"
  ngx.print(string.char(128,0,0,0,#msg)..msg)
  return ngx.exit(200)
 end
 ngx.req.set_body_data(data)
end
local f=io.open("/etc/carbon/api.key","r")
if not f then return deny(503) end
local key=f:read("*l");f:close()
ngx.req.set_header("Authorization","Bearer "..key)
if method=="SelectOutbound" or method=="SetClashMode" then
 ngx.req.read_body()
 local body=ngx.req.get_body_data()
 if ngx.var.content_type~="application/grpc-web+proto" then return deny(415) end
 local kind,value=dofile("/usr/lib/carbon/selection.lua")(method,body)
 if not kind then return deny(400) end
 local proc=ngx.pipe.spawn({"/usr/lib/carbon/sync-selection",kind,value},{stdout_read_timeout=23000})
 if not proc or proc:stdout_read_all()~="ok" then return deny(503) end
 ngx.header.content_type="application/grpc-web+proto"
 local trailer="grpc-status: 0\r\n"
 ngx.print(string.rep("\0",5)..string.char(128,0,0,0,#trailer)..trailer)
 return ngx.exit(200)
end
