const fs=require('fs'),vm=require('vm'),assert=require('assert/strict')
const ctx={URLSearchParams,TextDecoder,atob,Blob,window:{jsyaml:require('../web/vendor/yaml.js')},yamlLib:async()=>{}}
vm.runInNewContext(fs.readFileSync('web/links.js','utf8'),ctx)
const b=s=>Buffer.from(s).toString('base64url')
const id='00000000-0000-4000-9000-000000000001', h='93.184.216.34'
const pk='ssh-ed25519 '+Buffer.concat([Buffer.from('0000000b7373682d6564323535313900000020','hex'),Buffer.alloc(32,7)]).toString('base64')
const lines=[
 'ss://'+b('aes-128-gcm:test')+'@'+h+':443#one',
 'ss://'+b('chacha20-ietf-poly1305:test@'+h+':8443'),
 'vless://'+id+'@'+h+':443?security=reality&pbk='+b('12345678901234567890123456789012')+'&sni=example.org&flow=xtls-rprx-vision',
 'vless://'+id+'@'+h+':443?security=tls&type=ws&path=%2Fexample&host=example.org&sni=example.org',
 'vmess://'+b(JSON.stringify({id,add:h,port:1234,tls:'tls',net:'tcp'})),
 'vmess://'+id+'@'+h+':443?type=grpc&security=tls',
 'trojan://test@'+h+':443?sni=example.org',
 'hysteria://'+h+':443?auth=test&upmbps=10&downmbps=10',
 'hy2://test@'+h+'?sni=example.org',
 'tuic://'+id+':test@'+h+':443?sni=example.org',
 'naive+https://demo:test@'+h+'?sni=example.org',
 'https://demo:test@'+h+':443','socks5://'+b('demo:test')+'@'+h+':1080','anytls://test@'+h+':443',
 'snell://test@'+h+':443','snell://test@'+h+':8443?version=6',
 'shadowtls://test@'+h+':443?sni=example.org',
 'ssh://demo:test@'+h+'?host_key='+encodeURIComponent(pk)
]
;(async()=>{
 const parsed=await ctx.nodeLines(lines.join('\n'))
 assert.equal(parsed.items.length,lines.length,JSON.stringify([...parsed.errors]))
 const outbounds=parsed.items.map(({node},i)=>({...node,tag:'check'+i}))
 assert.equal(outbounds[12].username,'demo')
 for(const data of [b(lines.join('\n')),JSON.stringify({outbounds}),JSON.stringify(outbounds)])assert.equal((await ctx.nodeLines(data)).items.length,lines.length)
 assert.equal((await ctx.nodeLines('proxies:\n  - {name: example, type: ss, server: example.org, port: 443, cipher: aes-128-gcm, password: test}')).items[0].lookup,true)
 assert.equal((await ctx.nodeLines([lines[0],lines[0],'ssh://foo:bar@example.com','socks://127.0.0.1:80','vless://bad','ss://bad','trojan://x@example.com?insecure=1','unknown://demo'].join('\n'))).items.length,1)
 assert.equal((await ctx.nodeLines(JSON.stringify({outbounds:[{...outbounds[0],detour:'direct'},{type:'direct'}]}))).items.length,0)
 await assert.rejects(()=>ctx.nodeLines('A'.repeat(524289)))
 if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(outbounds))
 console.log('Share links, 14 outbound types, deduplication, JSON, YAML and Base64 OK')
})()
