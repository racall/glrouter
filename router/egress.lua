local j=require "cjson"
local cfg=j.decode(io.open("/tmp/carbon/runtime.json"):read("*a"))
local sel=cfg.outbounds[1]
local mode=cfg.experimental.clash_api.default_mode
assert(sel.type=="selector" and sel.tag=="Proxy")
assert(mode=="Global" or mode=="Direct" or mode=="Rule")
local base=arg[0]:match("^(.*)/") or "."
local policy=dofile(base.."/nodes.lua")
local public=dofile(base.."/public.lua")
local endpoint
for _,o in ipairs(cfg.outbounds) do
 if o.tag==sel.default then
  assert(o.routing_mark==0xcb57 and public(o.server) and type(o.server_port)=="number" and o.server_port>0 and o.server_port<=65535)
  local protocol=policy.protocol(o)
  endpoint=string.format("  meta mark 0xcb57 ip daddr %s %s dport %d counter accept",o.server,protocol,o.server_port)
 end
end
assert(endpoint)
for line in io.lines(arg[1]) do
 if line:find("# CARBON_EGRESS",1,true) then
  if mode~="Direct" then print(endpoint) end
  if mode~="Global" then print("  meta mark 0xcb58 meta nfproto ipv4 counter accept") end
 elseif mode~="Direct" or not line:find("3478",1,true) then print(line) end
end
