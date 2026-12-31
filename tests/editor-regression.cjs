// Dedicated logged-in Playwright page opened at /#/proxy-edit. No writes or exports.
const assert=require('node:assert/strict')
module.exports=async function editorChecks(page){
 const state=page.locator('.fstatus'),area=page.locator('.cb-panel textarea.codebox')
 const action=async key=>page.locator('[data-do="'+key+'"]').first().evaluate(x=>x.click())
 const check=async()=>{
  await action('validate')
  await page.locator('.fstatus').filter({hasText:'核心配置检查通过'}).waitFor({timeout:8000})
 }
 await area.waitFor({state:'attached'})
 const original=await area.inputValue()
 assert(!await page.locator('#edited.mark').count())
 await check()
 for(const fmt of ['yaml','json']){
  await action('fmt:'+fmt)
  await page.locator('.config h2').filter({hasText:'config.'+fmt}).waitFor()
  await check()
 }
 assert.equal((await area.inputValue())===original,true)
 const frame=page.frames().find(f=>f.url()==='about:srcdoc')
 await frame.locator('.view-lines').click({position:{x:12,y:9}})
 await page.keyboard.press('ControlOrMeta+Home')
 const delay=async r=>{
  if(r.request().postDataJSON()?.params?.[3]?.action==='validate')await page.waitForTimeout(900)
  return r.fallback()
 }
 await page.route('**/rpc',delay)
 try{
  await action('validate')
  await page.keyboard.insertText(' ')
  await state.filter({hasText:'内容已变化，请重新检查'}).waitFor()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  await state.filter({hasText:'尚未修改'}).waitFor()
 } finally {await page.unroute('**/rpc',delay)}
 assert.equal((await area.inputValue())===original,true)
 assert.equal(await page.locator('#edited.mark').count(),0)
 await check()
}
