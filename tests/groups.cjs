const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const s=fs.readFileSync('web/inspect.js','utf8')
const c={}
vm.runInNewContext(s.slice(s.indexOf('function processGroups'),s.indexOf('function inspectProcesses')),c)
const list=[1,2,3].map((pid,i)=>({name:'nginx',pid,age:80-i,cpu:1.5+i,rss:20000+i*100,ppid:pid===1?0:1}))
let groups=(t='',k=false)=>c.processGroups(list,t,k)
let g=groups()[0]
assert.equal(g.items.length,3);assert.equal(g.full,false);assert.equal(g.rss,20200);assert.equal(g.cpu,7.5)
assert.equal(groups('nginx')[0].items.length,3)
assert(groups('2')[0].byPid)
list[0].pss=7000
assert.equal(groups()[0].rss,20200)
list[1].pss=7200;list[2].pss=7300
assert(groups()[0].full);assert.equal(groups()[0].rss,21500)
list.push({name:'nginx',kernel:true,pid:4,cpu:null,rss:0,age:1})
assert.equal(groups('',true).length,2)
list[1].cpu=null;assert.equal(groups()[0].cpu,null)
delete list[0].pss;delete list[1].rss
assert.equal(groups()[0].rss,null)
assert.equal(groups('no-such').length,0)
console.log('Grouped memory, partial PSS, missing values, search and CPU OK')
