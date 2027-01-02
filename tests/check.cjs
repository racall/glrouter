const fs=require('node:fs'),cp=require('node:child_process'),assert=require('node:assert/strict')
for(const f of ['setup/apply','setup/prepare','setup/rollback','setup/bootstrap.in','tools/bundle.sh',...fs.readdirSync('router').map(f=>'router/'+f)]){
 if(fs.readFileSync(f,'utf8').startsWith('#!'))cp.execFileSync('sh',['-n',f])
}
const text=f=>fs.readFileSync(f,'utf8')
assert.deepEqual(JSON.parse(text('setup/template.json')).outbounds,[])
assert(text('router/control').includes('rm -f first-run'))
assert(text('router/carbon.lua').includes('a.allowDirect~=true'))
assert(!text('setup/apply').includes('touch "$D/enabled"'))
assert(!text('setup/apply').includes('touch "$D/protected"'))
assert(text('web/nodes.js').includes("ctx.state.firstRun||ctx.state.mode!=='global'"))
assert(text('router/core-update').includes('sha256sum -c'))
assert(text('router/core-update').includes('verify_profiles'))
assert.equal(text('dashboard.sha256').trim().split('\n').length,51)
const filter=text('web/mount.js').split('function install()')[0]
assert(!/\b(network|security)\s*:/.test(filter))
assert.equal([...text('web/mount.js').matchAll(/subItem\(/g)].length,4)
assert(!/\bcurl\b|\bwget\b/.test(text('setup/rollback')))
console.log('Syntax, bootstrap and navigation invariants OK')
assert(!/nodes\.tmp|node-0|legacyRoute/.test(text('router/generate.lua')))
assert(text('setup/bootstrap.in').includes('case "$opt" in'))
assert(text('setup/rollback').includes('last-loader.js'))
assert(!text('setup/apply').includes('opkg install'))
const hash=require('node:crypto').createHash('sha256').update(text('rules.sha256')).digest('hex')
assert.equal(hash,JSON.parse(text('rules.lock.json')).manifest)
console.log('Empty first run, installer modes, rollback and rules manifest OK')
assert(text('setup/apply').includes('netifyd.@netifyd[0].enabled=0'))
assert(text('setup/rollback').includes('cp -p netifyd /etc/config/netifyd'))
assert(text('setup/rollback').includes('sha256sum -c installed-firewall.sha256'))
const coreHash=text('setup/bootstrap.in').match(/test "\$digest" = ([a-f0-9]{64})/)[1]
assert(text('setup/apply').includes(coreHash+'  $B/sing-box'))
const coreVersion=text('setup/prepare').match(/Version: ([0-9.]+)/)[1]
assert(text('setup/prepare').includes('/v'+coreVersion+'/sing-box_'+coreVersion+'_openwrt_aarch64_cortex-a53.ipk'))
assert(text('setup/apply').includes('version)" = '+coreVersion))
const gen107=require('node:fs').readFileSync('router/generate.lua','utf8')
assert(gen107.includes('ipairs({"Global","Rule"})'))
assert(gen107.includes('clash_mode=m,inbound={"dns-in"},query_type={"A"},server="fakeip",rewrite_ttl=30'))
assert(gen107.includes('if mode=="direct" then table.remove(dns.servers,i)'))
assert(gen107.includes('if fake and not test then'))
assert(!/youtube\.com|googlevideo\.com|ytimg\.com|lan-video/.test(gen107))
assert.equal(gen107.match(/type="fakeip"/g).length,1)
console.log('Profile DNS scope, Direct and isolated-cache checks OK')
// Privacy boundary: sniffed ICE/DTLS and common relay endpoints go to the selector.
// Keep the final nft check on the direct mark, before allowing split routing.
{
 const loadRTC=f=>require('node:fs').readFileSync('router/'+f,'utf8')
 const r=loadRTC('generate.lua'),guard=loadRTC('guard.nft'),out=loadRTC('egress.lua')
 assert(r.includes('protocol={"stun","dtls"},outbound="Proxy"'))
 assert(r.includes('port_range={"3478:3481","19302:19309"},outbound="Proxy"'))
 assert(r.includes('domain_regex={"(?i)(^|[.])(stun|turn)'))
 assert(!r.includes('protocol="stun",action="reject"'))
 assert.equal((r.match(/udp_timeout="90s"/g)||[]).length,3)
 assert.equal((guard.match(/dport 853 counter drop/g)||[]).length,2)
 assert(!/3478|19302|5349/.test(guard))
 const allow=out.indexOf('0xcb58 meta nfproto ipv4 counter accept')
 const start=out.indexOf('if mode=="Rule" then')
 assert(start>0&&allow>start)
 for(const needle of ['0xcb58 udp dport {3478-3481, 5349, 19302-19309}', '0xcb58 tcp dport {3478-3481, 5349, 19302-19309}','@th,96,32 0x2112a442','@th,72,16 {0xfeff,0xfefd,0xfefc}']){
  assert(out.indexOf(needle)>start&&out.indexOf(needle)<allow)
 }
 assert(out.includes('if mode~="Global" then print("  meta mark 0xcb58'))
 assert(out.includes('if mode~="Direct" then print(endpoint)'))
 console.log('ICE, DTLS, TURN routing and independent direct-path guards OK')
}

// v109

{
 const read109=f=>require('node:fs').readFileSync(f,'utf8')
 const gen=read109('router/generate.lua'), monitor=read109('router/region')
 assert(gen.includes('action="resolve",server="remote",strategy="ipv4_only"'))
 assert(gen.includes('ip_cidr={"0.0.0.0/0"},invert=true'))
 assert(gen.includes('action="route-options",remove_client_subnet=true'))
 assert.equal(gen.match(/detour="Proxy"/g).length,4)
 assert(monitor.includes('127.0.0.1:15460') && monitor.includes('127.0.0.1 -p 15452'))
 assert(monitor.includes('now-last') && monitor.includes('identity "$f"'))
 assert(read109('router/control').includes('sh "$B/region" render'))
 console.log('Global DNS, region checks and node-scoped selection present')
}

cp.execFileSync('sh',['-n','setup/lease-policy'])
assert(text('setup/lease-policy').includes('unknown==0'))
assert(text('setup/apply').includes('sh lease-policy apply'))
assert(text('setup/rollback').includes('lease-policy restore'))
assert(text('tools/bundle.sh').includes('setup/lease-policy'))
