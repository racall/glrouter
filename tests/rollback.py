"""Fault-injection harness, only redirected paths and command doubles on the Mac."""
from pathlib import Path as P
import tempfile,subprocess as sp,re,os
base=P(__file__).resolve().parent
src=(base/'../setup').resolve()
def simulate(mode):
    with tempfile.TemporaryDirectory(dir=base) as w:
        r=P(w); plan=r/'plan'; plan.mkdir()
        def put(name,value=''):
            f=r/name; f.parent.mkdir(exist_ok=True,parents=True)
            f.write_text(value)
            return f
        def script(name,value):
            f=put('bin/'+name,'#!/bin/sh\n'+value+'\n')
            f.chmod(0o700)
        for f in ['etc/config/firewall','etc/config/upgrade','etc/config/dhcp','www/gl_home.html','etc/hotplug.d/iface/98-gl-dpi']:
            put(f,'stock '+f+'\n')
            put('rom/'+f,'stock '+f+'\n')
        for f in ['usr/lib','usr/share/oui/menu.d','var/lock','etc/init.d','tmp','proc/net','var/etc','plan/app']:
            (r/f).mkdir(parents=True,exist_ok=True)
        for f in ['sb.ipk','ui/carbon.js','home.html']:put('plan/'+f,'test')
        put('etc/nginx/nginx.conf','custom')
        put('plan/extras')
        put('tmp/dhcp.leases')
        put('var/etc/dnsmasq.conf.test','dhcp-range=sample\ndhcp-leasefile=/tmp/dhcp.leases\n')
        put('etc/init.d/dnsmasq','#!/bin/sh\n# noping --no-ping\nexit 0\n').chmod(0o700)
        # Relocate each absolute router path. The path rewrite includes any generated
        # created-file list and the ROM hotplug reference containing a shell variable.
        def redirect(text):
            text=text.replace('"/rom$H"','"/rom/etc/hotplug.d/iface/98-gl-dpi"')
            text=re.sub(r'(?<![\w$])/(?:etc|usr|var|tmp|proc|rom|www|sys)(?=[/$])',lambda m:w+m[0],text)
            return text
        for f in ['apply','rollback','lease-policy','nginx-policy']:
            put('plan/'+f,redirect((src/f).read_text()))
        put('var/etc/dnsmasq.conf.test',redirect('dhcp-range=sample\ndhcp-leasefile=/tmp/dhcp.leases\n'))
        for tool in ['flock','ps','nginx','sleep','sync','logger']:script(tool,'exit 0')
        script('pidof','test "$1" = dnsmasq || { test "$1" = sing-box && test -e "$REVIEW/still-running"; }')
        script('netstat','echo "udp 0 0 0.0.0.0:67 bind"')
        script('uci',"""case "$*" in
         'changes'*) exit 0;;
         '-q get dhcp.@dnsmasq[0]') echo dnsmasq;;
         '-q get dhcp.@dnsmasq[0].noping') grep -q '^noping=' "$REVIEW/etc/config/dhcp" || exit 1; sed -n 's/^noping=//p' "$REVIEW/etc/config/dhcp";;
         'set dhcp.@dnsmasq[0].noping=1') echo 'noping=1' >>"$REVIEW/etc/config/dhcp";echo no-ping >>"$REVIEW/var/etc/dnsmasq.conf.test";;
         'delete dhcp.@dnsmasq[0].noping') for target in "$REVIEW/etc/config/dhcp" "$REVIEW/var/etc/dnsmasq.conf.test";do grep -Ev '^(noping=|no-ping)' "$target" > "$target.filtered" && mv "$target.filtered" "$target";done;;
         'commit dhcp') exit 0;;
         *) exit 1;;esac""")
        script('lua',"""cat >/dev/null
echo check >>"$REVIEW/visits"
if [ "$MODE" = second-pre ] && [ "$(wc -l < "$REVIEW/visits")" -gt 1 ];then exit 33;fi
exit 0
""")
        script('cp',"""case "$MODE/$*" in
            early-copy/*'/etc/config/upgrade '*) exit 42;;
            */*'app/.'*) exit 44;;
        esac
        exec /bin/cp "$@" """)
        script('busybox','exit 22')
        def run(*argv):
            return sp.run(['/bin/sh',*argv],cwd=plan,text=True,capture_output=True,timeout=60,
                  env=dict(PATH=w+'/bin:/bin:/usr/bin:/sbin:/usr/sbin',REVIEW=w,MODE=mode))
        if mode.startswith('lease'):
            backup=w+'/saved'
            (r/'saved').mkdir()
            assert run('lease-policy','save',backup).returncode==0
            assert run('lease-policy','apply',backup).returncode==0
            assert run('lease-policy','check',backup).returncode==0
            if mode=='lease-tamper':
                put('saved/dhcp.before','altered')
                return run('lease-policy','restore',backup).returncode!=0 and (r/'saved/dhcp.started').exists()
            dhcp=r/'etc/config/dhcp'
            with dhcp.open('a') as f:f.write('new reservation\n')
            if mode=='lease-user':
                dhcp.write_text(dhcp.read_text().replace('noping=1','noping=0'))
                cf=r/'var/etc/dnsmasq.conf.test'
                cf.write_text(cf.read_text().replace('no-ping\n',''))
            expected=(r/'rom/etc/config/dhcp').read_text()+('noping=0\n' if mode=='lease-user' else '')+'new reservation\n'
            return run('lease-policy','restore',backup).returncode==0 and dhcp.read_text()==expected and not (r/'saved/dhcp.started').exists()
        err=run('apply')
        rdir=r/'etc/glrouter-restore'
        assert err.returncode!=0,(mode,'fixture must fail')
        print('CASE',mode,'rc',err.returncode,'restore-dir',rdir.exists(),'snapshot',(rdir/'snapshot').is_file(),'restored',(rdir/'restored').is_file())
        if err.stderr: print('stderr',err.stderr[:350])
        for fn in ('etc/config/firewall','etc/config/upgrade','etc/config/dhcp','www/gl_home.html','etc/hotplug.d/iface/98-gl-dpi'):
            assert (r/fn).read_text()==(r/'rom'/fn).read_text(),fn
        assert not (r/'usr/lib/carbon').exists()
        assert not list((r/'etc').glob('.glrouter-restore.*'))
        if mode in ('early-copy','second-pre'): return not rdir.exists() and err.returncode in [1,33,42]
        if mode=='payload':return (rdir/'restored').exists()
        if mode not in manual_cases:raise ValueError(mode)
        assert (rdir/'restored').exists()
        (rdir/'restored').unlink()
        (rdir/'success').touch()
        # Mock an installed, enabled system and all observable service transitions.
        # A nonzero disable with the startup link intact must never count as success.
        for name in ('carbon-proxy','carbon-guard'):
            put(name+'.enabled')
            put('etc/init.d/'+name,"""#!/bin/sh
name=${0##*/}
flag="$REVIEW/$name.enabled"
echo "$name $1" >>"$REVIEW/actions"
case "$1" in
 stop)
   echo stopped >> "$REVIEW/attempt"
   if [ "$MODE" = proxy-stop ];then exit 19;fi;;
 enabled) test -e "$flag";;
 disable)
   case "$name/$MODE" in
    carbon-proxy/disable-proxy|carbon-guard/disable-guard) exit 27;;
    carbon-proxy/noop-disable) exit 0;;
   esac
   rm -f "$flag";;
 enable) touch "$flag";;
esac
""").chmod(0o700)
        if mode in ('proxy-stop','missing-proxy'):put('still-running')
        if mode=='missing-proxy':(r/'etc/init.d/carbon-proxy').unlink()
        script('ip',"""echo "ip $*" >> "$REVIEW/actions"
case "$MODE/$*" in
 rule/*rule*) echo '1056:    from all fwmark 0xcb56 lookup 1056';;
 route/*route*1056*) echo 'local default dev lo scope host';;
 route/*route*all*) echo 'local default dev lo table 1056 scope host';;
 route-fail/*route*) exit 30;;
 ip-fail/*rule*) exit 28;;
esac""")
        for tool in ('iptables','iptables-save'):
            script(tool, """echo "$0 $*" >> "$REVIEW/actions"
if [ "$MODE" = residual ];then echo "-A PREROUTING -i br+ -j CB_TCP"; fi
if [ "$MODE" = filter-fail ];then exit 29;fi""")
        for tool in ('ip6tables','ip6tables-save'):
            script(tool, '''case "$MODE/$*" in
               residual6/*nat*) echo "-A PREROUTING -i br-lan -j CB_DNS6";;
               filter6-fail/*nat*) exit 31;;
            esac''')
        put('etc/carbon/protected')
        put('etc/carbon/enabled')
        put('etc/carbon/active.json','mock-private-value')
        put('usr/lib/carbon/net','#!/bin/sh\necho "$1" >> "$REVIEW/policy"\necho "net $1" >>"$REVIEW/actions"\nexit 0\n').chmod(0o700)
        script('nft','echo "nft $*" >>"$REVIEW/actions";case "$*" in list*) test ! -e "$REVIEW/released";; delete*) test "$MODE" != nft-fail || exit 26;touch "$REVIEW/released";; esac')
        if mode=='dhcp-retry':
            assert run('lease-policy','apply',str(rdir)).returncode==0
            put('etc/init.d/dnsmasq',"""#!/bin/sh
echo dns-reload >> "$REVIEW/actions"
if [ ! -e "$REVIEW/reload.attempted" ];then touch "$REVIEW/reload.attempted";exit 35;fi
sed '/^no-ping$/d' "$REVIEW/var/etc/dnsmasq.conf.test" >"$REVIEW/updated" && mv "$REVIEW/updated" "$REVIEW/var/etc/dnsmasq.conf.test"
""").chmod(0o700)
        def rollback():return run(str(rdir/'rollback'),'restore')
        p=rollback()
        restored=lambda:(rdir/'restored').exists()
        released=lambda:(r/'released').exists()
        live=lambda:(r/'etc/carbon/protected').exists()
        guard=lambda:(r/'carbon-guard.enabled').exists()
        def done(p):
            return p.returncode==0 and restored() and not live() and released() and (rdir/'profiles-removed/active.json').read_text()=='mock-private-value'
        actions=(r/'actions').read_text().strip().replace(w,'') if (r/'actions').exists() else ''
        print(mode,'rc',p.returncode,'restored',restored(),'guard-enabled',guard(),'policy-released',released(),'profile-still-live',live())
        if os.getenv('REVIEW_VERBOSE'):print(actions,p.stderr[:400],p.stdout[-120:])
        if mode=='clean':return done(p)
        if mode=='dhcp-retry':
            if p.returncode==0 or restored() or released() or not live() or not guard() or not (rdir/'dhcp.started').exists() or not (r/'reload.attempted').exists():return False
            p=rollback()
            if os.getenv('REVIEW_VERBOSE'):print(p.stderr,p.stdout,(r/'actions').read_text().replace(w,''),(r/'var/etc/dnsmasq.conf.test').read_text().replace(w,''))
            print('DHCP retry rc',p.returncode,'restored',restored(),'pending',(rdir/'dhcp.started').exists())
            return done(p) and not (rdir/'dhcp.started').exists() and (r/'etc/config/dhcp').read_text()==(r/'rom/etc/config/dhcp').read_text()
        if mode=='proxy-stop' and not (r/'attempt').exists():return False
        if not guard():return False
        return p.returncode!=0 and not restored() and not released() and live()
issues=[]
import sys
manual_cases=('residual6','filter6-fail','nft-fail','missing-proxy','proxy-stop','disable-proxy','disable-guard','noop-disable','residual','rule','route','route-fail','ip-fail','filter-fail','dhcp-retry','clean')
from concurrent.futures import ThreadPoolExecutor
cases=sys.argv[1:] or (*manual_cases,'early-copy','second-pre','payload','lease-edit','lease-user','lease-tamper')
pool=ThreadPoolExecutor(max_workers=3)
for case,ok in zip(cases,pool.map(simulate,cases)):
    print('PASS' if ok else 'FAIL',case,flush=True)
    if not ok:issues.append(case)
print('EARLY AND LATE ROLLBACK', 'BLOCK '+', '.join(issues) if issues else 'PASS')
if issues:raise SystemExit(1)
