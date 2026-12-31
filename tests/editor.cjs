const fs = require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict')
const source = fs.readFileSync('web/editor.js','utf8')
const ctx = {window:{jsyaml: require('../web/vendor/yaml.js')},Blob}
vm.runInNewContext(source.slice(source.indexOf('function parse('),source.indexOf('async function editorAction'))+';this.render=out',ctx)
const input={log:{level:'warn'},rules:{direct_suffix:['cn'],direct_cidr:[]},outbounds:[]}
for(const format of ['json','yaml']) {
  assert.equal(JSON.stringify(ctx.parse(ctx.render(input,format),format)),JSON.stringify(input))
  assert.throws(()=>ctx.parse(' '.repeat(131073),format))
  assert.throws(()=>ctx.parse('broken: [',format))
  assert.throws(()=>ctx.parse('{}',format))
}
console.log('Editor JSON / YAML and size checks OK')
