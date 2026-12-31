-- Only SagerNet's exact stable OpenWrt aarch64_cortex-a53 IPK with a published SHA-256.
-- Stdout is a single validated record. Never evaluate data from the network.
local json=require "cjson"
local function semver(s)
 assert(type(s)=="string" and #s<=17)
 local a,b,c=s:match("^(%d+)%.(%d+)%.(%d+)$")
 local r={}
 for i,v in ipairs({a,b,c}) do
  assert(#v<=5 and tostring(tonumber(v))==v)
  r[i]=tonumber(v)
 end
 assert(#r==3)
 return r
end
local function newer(a,b)
 for i=1,3 do if a[i]~=b[i] then return a[i]>b[i] end end
 return false
end
local v=semver(arg[1])
local doc=json.decode(io.read("*a"))
assert(doc.draft==false and doc.prerelease==false)
local tag=assert(doc.tag_name:match("^v(%d+%.%d+%.%d+)$"))
local stable=semver(tag)
local name="sing-box_"..tag.."_openwrt_aarch64_cortex-a53.ipk"
local url="https://github.com/SagerNet/sing-box/releases/download/v"..tag.."/"..name
local asset
for _,f in ipairs(doc.assets) do
 if f.name==name then
  assert(not asset and f.state=="uploaded" and f.browser_download_url==url)
  assert(type(f.size)=="number" and f.size%1==0 and f.size>=1024*1024 and f.size<=48*1024*1024)
  asset=f
 end
end
local digest=assert(asset.digest:match("^sha256:(%x+)$"))
assert(#digest==64)
print(table.concat({tag,asset.size,digest:lower(),newer(stable,v) and "new" or "current"}," "))
