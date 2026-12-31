-- Strict decimal public IPv4 only. Never use alternate numeric host syntax.
return function(s)
 if type(s)~="string" then return false end
 local a,b,c,d=s:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
 if not a then return false end
 for _,v in ipairs({a,b,c,d}) do
  if #v>3 or tonumber(v)>255 or tostring(tonumber(v))~=v then return false end
 end
 a,b,c=tonumber(a),tonumber(b),tonumber(c)
 return not (a==0 or a==10 or a==127 or a>=224 or
  (a==100 and b>=64 and b<=127) or (a==169 and b==254) or (a==172 and b>=16 and b<=31) or
  (a==192 and (b==168 or (b==0 and (c==0 or c==2)) or (b==88 and c==99))) or
  (a==198 and (b==18 or b==19 or (b==51 and c==100))) or (a==203 and b==0 and c==113))
end
