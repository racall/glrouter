-- Keep the managed loader on each personalization change. GL RPC, GL 4.9.2.
local uci=require "uci"
local json=require "cjson"
local function read(p)
 local f=assert(io.open(p));local s=f:read("*a");f:close();return s
end
local function replace(p,s)
 local t=p..".glr-new"
 local f=assert(io.open(t,"w"));assert(f:write(s));assert(f:close())
 assert(os.rename(t,p))
end
local function nonce()
 local f=assert(io.open("/dev/urandom","rb"))
 local token=f:read(8):gsub(".",function(c) return tostring(c:byte()%10) end)
 f:close();return token
end
local function set_config(a)
 assert(type(a.json)=="string" and #a.json<=32768)
 local t=json.decode(a.json)
 assert(type(t)=="table" and type(t.style)=="table" and type(t.navbar)=="table")
 for _,b in ipairs(t.navbar.buttons or {}) do
  assert(not b.enable or (type(b.link)=="string" and (b.link:match("^#/") or b.link:match("^https?://"))))
 end
 if t.style.login and t.style.login.button then
  assert(not t.style.login.button.luci and not t.style.login.button.comb)
 end
 -- Keep JSON arrays intact when inserting settings in the loader.
 local s=a.json:gsub("<","\\u003c"):gsub(">","\\u003e")
 local prev=read("/www/gl_home.html"):match('src="(/js/glinjector%-%d+%.js)"')
 local path="/js/glinjector-"..nonce()..".js"
 local code,n=read("/etc/glinjector/core.js"):gsub("GL_UI_CONFIG",function()return s end)
 assert(n==1 and path~=prev)
 local v=assert(read("/www/gl_home.html"):match('(<script defer src="/js/carbon%.js%?v=%x+"></script>)'))
 local html,k=read("/rom/www/gl_home.html"):gsub('<script src="/js/app%.','<script src="'..path..'"></script>%0',1)
 assert(k==1 and html:find("</body>",1,true))
 replace("/www"..path,code)
 local c=uci.cursor()
 assert(c:set("glinjector","config","json",a.json))
 assert(c:commit("glinjector"))
 replace("/www/gl_home.html",(html:gsub("</body>",v.."</body>",1)))
 if prev then os.remove("/www"..prev) end
end
local function upload_image(a)
 assert(type(a.prefix)=="string" and #a.prefix<=24 and a.prefix:match("^[%w_%-]+$"))
 assert(({png=true,jpg=true,jpeg=true,webp=true,gif=true})[a.ext])
 local src="/tmp/glinjector_upload"
 local h=assert(io.open(src,"rb"));local p=h:read(12);assert(h:seek("end")<=4194304);h:close()
 assert(p and (p:sub(1,3)=="\255\216\255" or p:sub(1,8)=="\137PNG\r\n\26\n" or p:sub(1,3)=="GIF" or p:sub(9,12)=="WEBP"))
 local url="/upload/"..a.prefix.."_"..nonce().."."..a.ext
 assert(not io.open("/www"..url,"rb"))
 local list=assert(io.open("/etc/glrouter-restore/uploads","a"))
 assert(list:write(url,"\n"));assert(list:close())
 replace("/www"..url,read(src));os.remove(src)
 return {path=url}
end
return {get_config=function()return {json=uci.cursor():get("glinjector","config","json")}end,set_config=set_config,upload_image=upload_image}
