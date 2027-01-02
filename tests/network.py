#!/usr/bin/env python3
"""Run the actual net script against in-memory mock tables. All paths local.
No system network commands, external Lua, or router connection required.
"""
import os, sys, tempfile, re, subprocess, threading, shutil, copy
from pathlib import Path
here = Path(__file__).resolve().parent
router = (Path(sys.argv[1]) if len(sys.argv)>1 else here.parent/'router').resolve()
net, guard = ((router/x).read_text() for x in ('net','guard.nft'))
import hashlib
def v4(s): return s.split("<<'RULES'\n",1)[1].split('\nRULES',1)[0]
assert hashlib.sha256(v4(net).encode()).hexdigest()=='7a7f71c0f40bde814012ba6d95dc2725745a4a0388b48fd942b3013d856d7769', 'IPv4 policy body changed'
print('IPv4 restore policy identical to v109',flush=True)
for proto in ('tcp','udp'):
    port=15458 if proto=="udp" else 15453
    allow=f'meta nfproto ipv6 iifname "br-lan" {proto} dport {port} ct status dnat ct original proto-dst 53 counter accept'
    deny=f'meta nfproto ipv6 iifname != "lo" {proto} dport 15453 counter drop'
    assert guard.index(allow)<guard.index(deny)
    if proto=="udp": assert guard.index(allow)<guard.index("udp dport 15458 counter drop")
    assert f'iifname "br-*" {proto} dport 53 counter drop' in guard
    assert f'iifname "br-*" {proto} dport 853 counter drop' in guard
    assert f'iifname != "lo" iifname != "br-*" {proto} dport {{15453-15457, 19090-19091}} counter drop' in guard
print('PASS static guard order: only IPv6 LAN DNAT of original port 53 before non-lo drop, previous WAN / 53 / 853 controls intact',flush=True)

def factory():
    dispatch = ['-i br-lan -p '+p+' --dport 53 -j dns_dispatcher' for p in ('tcp','udp')]
    return {'PREROUTING':dispatch, 'OUTPUT':[], 'dns_dispatcher':['-j '+d+'_redirect' for d in ('aw','adg','policy','dns')]}
def normalize(s): return re.sub(r' -m (tcp|udp) ', ' ', s)
class Firewall:
    def __init__(self):
        self.tables = {'4nat':factory(),'4mangle':{'PREROUTING':['-i eth0 -j MARK'], 'OUTPUT':[]},'6nat':factory()}
        self.guard = None
        self.route = set()
        self.fail = ''
        self.events = []
        self.checks6 = 0
        self.reads = 0
    def call(self, cmd, args):
        if cmd=='flock': return 0,''
        if cmd=='lua': return 0,guard.replace('# CARBON_EGRESS','# mock active')
        if cmd=='nft':
            if args[0]=='-f':
                self.guard=Path(args[1]).read_text()
                self.events.append('guard' if self.guard==guard else 'active')
            elif args[0]=='delete':
                self.guard=None
                self.events.append('release')
            elif 'list' in args:
                self.reads += 1
                return int(self.guard is None),self.guard or ''
            else: raise ValueError(args)
            return 0,''
        if cmd=='ip':
            if len(args)==1: return 0,'1056: from all fwmark 0xcb56 lookup 1056' if 'rule' in self.route else ''
            if args[1]=='show': return 0,'local default dev lo scope host' if 'route' in self.route else ''
            if args[1]=='add':
                if args[0] in self.route: return 1,''
                self.route.add(args[0])
            elif args[1]=='del': self.route.discard(args[0])
            else: raise ValueError(args)
            return 0,''
        family='6' if 'ip6' in cmd else '4'
        if cmd.endswith('restore'):
            assert '--noflush' in args
            self.events.append('restore'+family)
            if self.fail=='restore'+family: return 6,''
            for line in (root/'stdin').read_text().splitlines():
                if not line or line=='COMMIT': continue
                if line.startswith('*'): table=self.tables[family+line[1:]]
                elif line.startswith(':'): table[line.split()[0][1:]]=[]
                else:
                    op,chain,rule=normalize(line).split(' ',2)
                    if op=='-I':
                        n,rule=rule.split(' ',1)
                        table[chain].insert(int(n)-1,rule)
                    elif op=='-A': table[chain].append(rule)
                    else: raise ValueError(line)
            return 0,''
        if args[0]=='-w': args=args[2:]
        assert args[0]=='-t'
        table=self.tables[family+args[1]]
        if cmd.endswith('save'): args=['-t',args[1],'-S']
        op=args[2]
        chain=args[3] if len(args)>3 else ''
        rule=normalize(' '.join(args[4:]))
        if op=='-S':
            if self.fail=='read'+family: return 4,''
            keys=[chain] if chain else list(table)
            return 0,'\n'.join([f'-N {k}' for k in keys if k not in ('PREROUTING','OUTPUT')]+[f'-A {k} {v}' for k in keys for v in table[k]])
        if chain not in table: return 1,''
        if op=='-C':
            if family=='6': self.checks6+=1
            return int(rule not in table[chain]),''
        if op=='-D': table[chain].remove(rule)
        elif op=='-F': table[chain].clear()
        elif op=='-X':
            if table[chain] or any(r.endswith('-j '+chain) for rules in table.values() for r in rules): return 1,''
            del table[chain]
        else: raise ValueError(args)
        return 0,''

def serve():
    while True:
        with (root/'req').open() as r: parts=r.read().rstrip().split()
        if not parts or parts[0]=='stop': return
        try: status,output=fw.call(parts[0],parts[1:])
        except Exception as exc:
            errors.append((parts,exc))
            status,output=80,''
        (root/'output').write_text(output.rstrip()+'\n' if output else '')
        with (root/'reply').open('w') as w: w.write(str(status)+'\n')
def run(cmd,ok=True):
    p=subprocess.run(['/bin/sh',str(root/'net'),cmd],cwd=root,env={'M':str(root)},capture_output=True,text=True,timeout=12)
    assert not errors, errors
    assert (p.returncode==0)==ok,(cmd,ok,p.returncode,p.stderr,fw.events)
    return p.stdout.strip()

with tempfile.TemporaryDirectory(dir=here) as tmp:
    root=Path(tmp)
    errors=[]
    fw=Firewall()
    pristine=copy.deepcopy(fw.tables)
    for d in ('bin','cfg','lib','run'): (root/d).mkdir()
    for fifo in ('req','reply'): os.mkfifo(root/fifo)
    for name in ('cp','mkdir','chmod','grep','cat','head','cmp','wc','sed','awk','tr','tail','cut','sha256sum'):
        (root/'bin'/name).symlink_to(shutil.which(name))
    for name in ('flock','lua','nft','ip','iptables','ip6tables','iptables-restore','ip6tables-restore','iptables-save','ip6tables-save'):
        f=root/'bin'/name
        f.write_text('#!/bin/sh\n'+('cat >"$M/stdin"\n' if name.endswith('restore') else '')+
          'echo "'+name+' $*" >"$M/req"\nread rc <"$M/reply"\ncat "$M/output"\nexit "$rc"\n')
        f.chmod(0o700)
    delay=root/'bin/sleep'
    delay.write_text('#!/bin/sh\necho tick >>"$M/ticks"\nif [ -e "$M/late" ];then : >"$M/bridge";fi\n')
    delay.chmod(0o700)
    s=re.sub('^PATH=.*$', 'export PATH="$M/bin"', net,flags=re.M)
    for a,b in (('/tmp/carbon','run'),('/etc/carbon','cfg'),('/usr/lib/carbon','lib'),('/var/lock','run'),('/proc/sys/net/ipv6/bindv6only','bind'),('/sys/class/net/br-lan/ifindex','bridge')):
        s=s.replace(a,str(root/b))
    assert 'export PATH="$M/bin"' in s and not re.search(r'(^|[=> ])/(tmp|etc|var|proc|sys|usr)/',s)
    (root/'net').write_text(s)
    (root/'bind').write_text('0\n')
    (root/'bridge').touch()
    (root/'lib/guard.nft').write_text(guard)
    threading.Thread(target=serve,daemon=True).start()
    run('ready')
    assert not fw.events and fw.tables==pristine
    (root/'cfg/enabled').touch()
    run('ready')
    assert fw.checks6==4
    run('verify')
    assert fw.checks6==4
    (root/'run/verified6').write_text('stale\n')
    run('verify')
    assert fw.checks6==8
    fw.tables['6nat']['OUTPUT'].append('-j RETURN')
    run('verify')
    assert fw.checks6==12
    fw.tables['6nat']['OUTPUT'].clear()
    run('verify')
    assert fw.checks6==16
    print('PASS cached verification skips four calls, stale digest and unrelated table changes revalidated',flush=True)
    assert fw.events==['guard','restore4','restore6']
    ref=copy.deepcopy(fw.tables)
    pre=ref['6nat']['PREROUTING']
    targets=ref['6nat']['CB_DNS6']
    assert pre[2:]==pristine['6nat']['PREROUTING'] and ref['6nat']['dns_dispatcher']==pristine['6nat']['dns_dispatcher']
    assert sorted(pre[:2])==sorted('-i br-lan -p '+p+' --dport 53 -m addrtype --dst-type LOCAL -j CB_DNS6' for p in ('tcp','udp'))
    assert sorted(targets)==sorted('-p '+p+' --dport 53 -j REDIRECT --to-ports '+('15458' if p=='udp' else '15453') for p in ('tcp','udp'))
    run('ready')
    assert fw.events==['guard','restore4','restore6'] and fw.tables==ref
    run('activate')
    count=fw.reads
    assert run('status')=='guard\nhooks'
    assert fw.reads==count+1
    live=fw.guard
    fw.guard='drift'
    assert run('status', False)==''
    run('verify', False)
    fw.guard=live
    (root/'cfg/pending').touch()
    assert run('status')=='guard'
    (root/'cfg/pending').unlink()
    print('PASS one nft snapshot per status, drift and pending rechecked')
    print('PASS disabled, ready, verify, idempotence, activate, status, br-lan LOCAL TCP/UDP only, dispatcher preserved',flush=True)
    (root/'bridge').unlink()
    run('verify',False)
    run('ready',False)
    assert fw.guard==guard and len((root/'ticks').read_text().splitlines())==10
    (root/'late').touch()
    run('ready')
    run('verify')
    assert len((root/'ticks').read_text().splitlines())==11
    print('PASS bounded wait for late bridge under guard',flush=True)
    for what in ('legacy_udp','order','lost','duplicate','bad_port','missing_v4','bad_v4_order','lost_guard','lost_rule'):
        t=fw.tables['6nat']['PREROUTING']
        if what=='order': t.insert(0,t.pop(2))
        if what=='lost': t.pop(0)
        if what=='duplicate': t.append(t[0])
        if what=='legacy_udp': fw.tables['6nat']['CB_DNS6'][0]=targets[0].replace('15458','15453')
        if what=='bad_port': fw.tables['6nat']['CB_DNS6'][1]=targets[1].replace('15453','53')
        if what=='missing_v4': fw.tables['4nat']['CB_TCP'].pop(0)
        if what=='bad_v4_order':
            p=fw.tables['4nat']['PREROUTING']
            p.append(p.pop(0))
        if what=='lost_guard': fw.guard=None
        if what=='lost_rule': fw.route.discard('rule')
        run('verify',False)
        run('activate',False)
        run('ready')
        assert fw.guard==guard and fw.tables==ref and fw.route=={'rule','route'}
        print('PASS verify/activate reject then ready repair',what,flush=True)
    run('detach')
    assert fw.guard==guard and fw.tables==pristine and not fw.route
    run('verify',False)
    run('detach')
    assert fw.tables==pristine
    print('PASS detach twice leaves guard, no extra routing entries, exact IPv4 and IPv6 restoration',flush=True)
    for fail in ('restore4','restore6','read6'):
        fw.fail=fail
        run('ready',False)
        run('verify',False)
        assert fw.guard==guard
        fw.fail=''
        run('ready')
        assert fw.tables==ref
        run('detach')
        print('PASS error retains sealed guard and is recoverable',fail,flush=True)
    run('ready')
    fw.tables['6nat']['OUTPUT'].append('-j CB_DNS6')
    run('verify',False)
    run('ready',False)
    run('release',False)
    assert fw.guard==guard and fw.tables['6nat']['OUTPUT']==['-j CB_DNS6'] and fw.tables['6nat']['CB_DNS6']==targets
    fw.tables['6nat']['OUTPUT'].clear()
    run('ready')
    run('release')
    assert fw.guard is None and fw.tables==pristine and not fw.route
    print('PASS conflicting third-party reference blocks release, exact clean release after conflict removed',flush=True)
    if 'bindv6only' in net:
        (root/'bind').write_text('1\n')
        run('ready',False)
        assert fw.guard==guard
        for text in ('1\n',None):
            (root/'bind').write_text('0\n')
            run('ready')
            run('activate')
            if text is None: (root/'bind').unlink()
            else: (root/'bind').write_text(text)
            run('verify',False)
            run('activate',False)
            run('ready',False)
            assert fw.guard==guard
            run('release')
            assert fw.tables==pristine and not fw.route and fw.guard is None
        print('PASS bindv6only=1 or unreadable fails closed on cold start / active, explicit release restores original',flush=True)
    else: print('PENDING bindv6only check')
    (root/'req').write_text('stop\n')
