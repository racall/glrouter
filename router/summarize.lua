local c=require "cjson"
local s=c.decode(io.read("*a"))
local data={up=s.uploadTotal,down=s.downloadTotal,connections=#(s.connections or {}),items={}}
for i,v in ipairs(s.connections or {}) do
 if i>25 then break end
 local m=v.metadata or {}
 table.insert(data.items,{host=m.host~="" and m.host or m.destinationIP,network=m.network,port=m.destinationPort,up=v.upload,down=v.download})
end
print(c.encode(data))
