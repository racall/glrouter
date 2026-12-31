// Dedicated logged-in session. Direct entry, refresh and browser history must agree with Vue.
const assert=require('node:assert/strict')
module.exports=async page=>{
 const paths={home:'device',core:'proxy-core',nodes:'proxy-nodes',edit:'proxy-edit'}
 const click=async key=>page.locator('[data-cb="'+key+'"]').first().evaluate(e=>e.click())
 const verify=async key=>{
  const expected=paths[key]
  await page.waitForFunction(([k,name])=>location.hash==='#/'+name&&document.querySelector('#app')?.__vue__?.$route?.name===name&&document.querySelector('[data-cb].selected')?.dataset.cb===k,[key,expected])
  assert.equal(new URL(page.url()).searchParams.has('carbon'),false)
 }
 for(const key of Object.keys(paths)){await click(key);await verify(key)}
 await page.goBack();await verify('nodes')
 await page.goForward();await verify('edit')
 await page.reload();await verify('edit')
 await click('nodes');await verify('nodes')
 await page.waitForFunction(()=>[...document.querySelectorAll('.aside-wrapper .el-menu-item')].some(x=>x.__vue__?.index==='wireless'))
 await page.evaluate(()=>[...document.querySelectorAll('.aside-wrapper .el-menu-item')].find(x=>x.__vue__?.index==='wireless').click())
 await page.waitForFunction(()=>location.hash==='#/wireless'&&!document.body.classList.contains('cb-custom'))
 await page.goBack();await verify('nodes')
 await page.goForward();await page.waitForFunction(()=>location.hash==='#/wireless')
 for(const key of ['core','nodes','edit']){
  await page.goto(new URL('/#/'+paths[key],page.url()).href)
  await page.reload()
  await verify(key)
 }
}
