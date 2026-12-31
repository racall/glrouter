// In-memory DOM / RPC double. No provider requests or user data.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
async function check(firstRun,append,count=114){
 const tags=new Set(),outbounds=Array.from({length:append?45:0},(_,i)=>({tag:'old'+i,type:'anytls',server:'93.184.216.34',server_port:5000+i}))
 const items=Array.from({length:count},(_,i)=>({node:{type:'anytls',password:'test',tls:{enabled:true,server_name:'example.org'},server:'93.184.216.34',server_port:1000+i},name:'Demo'}))
 const list=[],el={},q=s=>el[s]??=(s==='.picks'?{querySelectorAll:key=>key==='input'?list:list.filter(x=>x.checked)}:{value:'',selectedOptions:[{}]})
 const root={},ctx={state:{firstRun,enabled:false,profile:'default',saved:'x',savedCount:45},kind:append?'links':'url',parsed:{items,errors:new Map()}}
 let saved
 const env={root,Blob,q,row:()=>"",div:x=>x,btn:()=>'',title:()=>'',section:x=>x,esc:x=>x,active:'nodes',message(){},ask:async()=>false,
  rpc:async(k,p)=>{
   if(k==='get_config')return {content:JSON.stringify({outbounds}),ref:'x',profile:'default'}
   assert.equal(p.action,firstRun||append?'save':'new_profile')
   saved=JSON.parse(p.content).outbounds;return {id:'p-test'}
  }}
 const code=fs.readFileSync('web/nodes.js','utf8')
 vm.runInNewContext(code+';this.run=importAction;this.draw=x=>{importer=x;openImport=async()=>{};showPreview(x.parsed)}',env)
 env.draw(ctx)
 for(const m of q('#preview').innerHTML.matchAll(/type="checkbox" value="(\d+)" checked/g))list.push({value:m[1],checked:true})
 assert.equal(list.length,count)
 await env.run('invert')
 assert(!list.some(x=>x.checked)&&q('[data-do=accept-nodes]').disabled)
 await env.run('invert')
 assert(list.every(x=>x.checked)&&!q('[data-do=accept-nodes]').disabled)
 assert.equal(q('#destination').value,firstRun||append?'append':'new')
 q('#profile-name').value='Demo'
 if(count>1000){await assert.rejects(()=>env.run('accept-nodes'),/128 KiB/);assert(!saved);return}
 await env.run('accept-nodes')
 assert.equal(saved.length,count+outbounds.length)
 for(const n of saved)tags.add(n.tag)
 assert.equal(tags.size,saved.length)
}
;(async()=>{
 await check(false,false);await check(true,false);await check(false,true);await check(false,false,1400)
 console.log('Bulk selection, clear, first save, append, unique names and size guard OK')
})().catch(e=>{console.error(e);process.exitCode=1})
