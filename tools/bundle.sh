#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm run build
mkdir -p out
stage=$(mktemp -d "$PWD/out/stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/app" "$stage/ui"
for file in router/*;do
 test -f "$file" && test ! -L "$file" || exit 1
 cp "$file" "$stage/app/"
done
cp setup/nginx-policy setup/lease-policy setup/appearance.json setup/extras setup/customize.lua setup/prepare setup/apply setup/rollback setup/template.json rules.sha256 dashboard.sha256 "$stage/"
cp build/carbon.js build/carbon-yaml.js build/cb-monaco.js build/cb-monaco.css build/cb-codicon.ttf build/cb-editor-worker.js build/cb-json-worker.js build/cb-monaco-LICENSE.txt build/carbon-LICENSE.txt "$stage/ui/"
cp web/vendor/YAML-LICENSE "$stage/ui/cb-yaml-LICENSE.txt"
cp web/vendor/Lucide-LICENSE "$stage/ui/cb-lucide-LICENSE.txt"
if tar --version | grep -q 'GNU tar';then
 set -- --owner=root --group=root
else
 set -- --uid=0 --gid=0 --uname=root --gname=root
fi
COPYFILE_DISABLE=1 tar --format=ustar "$@" -czf out/carbon.tar.gz -C "$stage" .
digest(){ if command -v sha256sum >/dev/null;then sha256sum "$1";else shasum -a 256 "$1";fi; }
sed "s/@BUNDLE@/$(digest out/carbon.tar.gz|cut -d' ' -f1)/" setup/bootstrap.in >out/install.sh
(cd out;digest install.sh >SHA256SUMS;digest carbon.tar.gz >>SHA256SUMS)
cat out/SHA256SUMS
