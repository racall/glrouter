"""Test the real startup probe with loopback commands replaced by recorders."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess as sp
import os, hashlib, json

src=Path(__file__).resolve().parents[1]/'router'
with TemporaryDirectory() as test:
    d=Path(test)
    for name in ('enabled','protected','active.nft','live.nft'):
        (d/name).touch()
    (d/'choice').write_text('global\n')
    (d/'runtime.json').write_text(json.dumps({'dns':{'final':'remote'}}))
    key=hashlib.sha256((d/'runtime.json').read_bytes()).hexdigest()
    s=(src/'region').read_text().replace('export PATH=',f'export PATH={d}:')
    for path in ('/etc/carbon','/tmp/carbon','/usr/lib/carbon','/var/lock'):
        s=s.replace(path,str(d))
    (d/'region').write_text(s)
    def exe(cmd,body):
        p=d/cmd
        p.write_text('#!/bin/sh\nset -eu\n'+body+'\n')
        p.chmod(0o700)
    exe('flock',':')
    exe('sleep','''echo sleep"$1" >>trace
if [ "$1" = 3 ] && [ "$CASE" = delayed ];then rm -f pending;fi
if [ "$1" = 3 ] && [ "$CASE" = change ];then touch pending;fi''')
    exe('net','test "$1" = verify && test "$CASE" != unsafe')
    exe('dig','''test ! -f pending
case "$*" in *127.0.0.1*15452*-compress.test.dnscheck.tools*TXT) ;; *) exit 1;;esac
echo dns >>trace
echo '"FROM: mock, US"' ''')
    exe('curl','''test ! -f pending
case "$*" in *127.0.0.1:15460*one.one.one.one*) ;; *) exit 1;;esac
echo exit >>trace
echo loc=US''')
    def run(case,want):
        for f in ('pending','region-status','trace'):
            (d/f).unlink(missing_ok=True)
        if case in ('pending','delayed'):(d/'pending').touch()
        p=sp.run(['sh','region','probe',key if case!='stale' else 'bad'],cwd=d,env=dict(os.environ,CASE=case),timeout=10)
        trace=(d/'trace').read_text().split()
        assert trace==want.split(),(case,trace)
        if case in ('normal','delayed'):
            assert p.returncode==0 and (d/'region-status').read_text().strip()=='match remote US US'
        else:
            assert p.returncode!=0 and not (d/'region-status').exists()
    run('normal','sleep2 dns sleep3 exit')
    run('delayed','sleep2 sleep3 exit dns')
    run('change','sleep2 dns sleep3')
    for case in ('unsafe','pending','stale'):run(case,'sleep2 sleep3')
print('PASS probe reuses one TXT query and respects pending, failed guard and stale runtime')
