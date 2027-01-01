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
  -- Only the Rule direct mark needs this backstop. Never restrict the
  -- selected node itself, even if its transport uses a TURN port.
  if mode=="Rule" then
   print("  meta mark 0xcb58 udp dport {3478-3481, 5349, 19302-19309} counter drop")
   print("  meta mark 0xcb58 tcp dport {3478-3481, 5349, 19302-19309} counter drop")
   -- RFC 8489 cookie at UDP payload offset 4. Also cover reused mappings.
   print("  meta mark 0xcb58 meta l4proto udp udp length >= 28 @th,96,32 0x2112a442 counter drop")
   print("  meta mark 0xcb58 meta l4proto udp @th,64,8 20-25 @th,72,16 {0xfeff,0xfefd,0xfefc} counter drop")
  end
  if mode~="Global" then print("  meta mark 0xcb58 meta nfproto ipv4 counter accept") end
 elseif mode~="Direct" or not line:find("dport 853",1,true) then print(line) end
end
