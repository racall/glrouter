const fs = require('fs'),
  path = require('path'),
  zlib = require('zlib')
const read = (n) => fs.readFileSync(path.join(__dirname, 'web', n), 'utf8')
const out = path.resolve(process.argv[2] || 'build')
fs.mkdirSync(out, { recursive: true })
const js =
  '(()=>{"use strict";const icons=' +
  read('icons.json') +
  ',product=' +
  JSON.stringify(read('router.svg')) +
  ',styles=' +
  JSON.stringify(read('panel.css') + '\n' + read('workbench.css') + '\n' + read('home.css') + '\n' + read('nodes.css') + '\n' + read('update.css') + '\n' + read('inspect.css')) +
  ',themeCSS=' +
  JSON.stringify(
    read('vendor/carbon-tokens.css') +
      '\n' +
      read('theme.css') +
      '\n' +
      read('native.css') +
      '\n' +
      read('shell.css'),
  ) +
  ';\n' +
  ['base', 'update', 'overview', 'core', 'dashboard', 'editor', 'links', 'nodes', 'inspect', 'actions', 'mount']
    .map((n) => read(n + '.js'))
    .join('\n') +
  '\n})();'
new Function(js)
fs.writeFileSync(path.join(out, 'carbon.js'), js)
fs.writeFileSync(path.join(out, 'carbon-yaml.js'), read('vendor/yaml.js').split('//# sourceMappingURL')[0])
const esbuild = require('esbuild')
const bundle = (file, entry) =>
  esbuild.buildSync({
    absWorkingDir: __dirname,
    entryPoints: [entry],
    outfile: path.join(out, file + '.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2020',
    loader: { '.ttf': 'file' },
    assetNames: 'cb-[name]',
    publicPath: '/js/',
    legalComments: 'inline',
  })
bundle('cb-monaco', 'web/monaco.entry.js')
bundle('cb-json-worker', 'monaco-editor/esm/vs/language/json/json.worker.js')
bundle('cb-editor-worker', 'monaco-editor/esm/vs/editor/editor.worker.js')
fs.copyFileSync(
  path.join(__dirname, 'node_modules/monaco-editor/LICENSE'),
  path.join(out, 'cb-monaco-LICENSE.txt'),
)
for (const name of fs.readdirSync(out))
  if (/^cb-.*\.(css|js)$/.test(name))
    fs.writeFileSync(
      path.join(out, name + '.gz'),
      zlib.gzipSync(fs.readFileSync(path.join(out, name)), { level: 7 }),
    )

fs.copyFileSync(path.join(__dirname, 'web/vendor/Carbon-LICENSE'), path.join(out, 'carbon-LICENSE.txt'))
