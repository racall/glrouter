"""Run the nginx policy in a private tree, without starting any service."""
from pathlib import Path
import os
import subprocess
import tempfile

policy = (Path(__file__).resolve().parent.parent / 'setup/nginx-policy').read_text()
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    cfg = root / 'nginx.conf'
    (root / 'backup').mkdir()
    backup = root / 'backup'
    (root / 'nginx').write_text('#!/bin/sh\ntest "$1" = -t && test "$2" = -c && test -s "$3" && test -z "$FAIL"\n')
    (root / 'nginx').chmod(0o700)
    def run(action, fail=False, error=False):
        p = subprocess.run(['sh', str(root/'policy'), action, str(backup)],
                           env=dict(PATH=tmp+':'+os.environ['PATH'], FAIL='1' if fail else ''),
                           capture_output=True, timeout=10)
        assert (p.returncode != 0) == error, (action, p.stderr)
    def install_fixture(raw):
        # Pin only the fixture text. Exercise the real substitution and file guards.
        import hashlib
        normalized = raw.replace('worker_processes 2;', 'worker_processes  auto;')
        target = hashlib.sha256(normalized.encode()).hexdigest()
        text = policy.replace('/etc/nginx/', tmp+'/').replace(
            '4f17c842a4d181f68b761c0aec453dd564a554f3603a5e245ea10a05a2786a1d', target)
        assert '/etc/nginx/' not in text
        (root/'policy').write_text(text)
    orig = 'worker_processes 2;\nevents {\n    worker_connections  1024;\n}\n# keep\n'
    install_fixture(orig)
    cfg.write_text('custom\n')
    for a in ('save', 'apply', 'check', 'restore'):
        run(a)
    assert cfg.read_text() == 'custom\n' and not list(backup.iterdir())
    cfg.write_text(orig)
    cfg.chmod(0o600)
    run('save')
    run('apply', fail=True, error=True)
    assert cfg.read_text() == orig and not list(root.glob('.glr.*'))
    run('apply')
    updated = cfg.read_text()
    assert updated == orig.replace('2;\nevents', '1;\nworker_shutdown_timeout 300s;\nevents').replace('1024;', '512;')
    assert cfg.stat().st_mode & 0o777 == 0o600
    run('check')
    run('apply')
    cfg.write_text('custom edit\n')
    run('apply', error=True)
    run('check', error=True)
    run('restore')
    assert cfg.read_text() == 'custom edit\n'
    cfg.write_text(updated)
    run('restore')
    run('restore')
    assert cfg.read_text() == orig
    (backup/'nginx.after').write_text('untrusted')
    run('apply', error=True)
    assert cfg.read_text() == orig
    print('PASS nginx template, mode, custom settings, syntax failure, retry, idempotence, edits and tampering')
