-- Exact uncompressed unary gRPC-Web frames from the pinned dashboard.
-- Never execute an API write before durable preparation by control.
return function(method,body)
 if type(body)~="string" or #body<7 or #body>110 or body:sub(1,4)~="\0\0\0\0" or body:byte(5)~=#body-5 then return end
 local payload=body:sub(6)
 if method=="SetClashMode" and payload:byte(1)==26 and payload:byte(2)==#payload-2 then
  local name=payload:sub(3)
  if name=="Rule" or name=="Global" or name=="Direct" then return "mode",name:lower() end
 elseif method=="SelectOutbound" and payload:sub(1,8)=="\10\5Proxy\18" and payload:byte(9)==#payload-9 then
  local node=payload:sub(10)
  if dofile("/usr/lib/carbon/nodes.lua").tag(node) then return "node",node end
 end
end
