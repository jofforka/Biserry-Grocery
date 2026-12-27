const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const assert=require('node:assert/strict');const fs=require('node:fs');
function decode(v){
 const [type,value]=Object.entries(v)[0];
 if(type==='mapValue')return Object.fromEntries(Object.entries(value.fields||{}).map(([k,x])=>[k,decode(x)]));
 if(type==='arrayValue')return (value.values||[]).map(decode);
 if(type==='integerValue'||type==='doubleValue')return Number(value);
 return value;
}
async function readActiveCatalogue(){
 // Anonymous query matches the public storefront; never reads private data or writes anything.
 const response=await fetch('https://firestore.googleapis.com/v1/projects/biserry-groceries-os/databases/(default)/documents:runQuery',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({structuredQuery:{
   from:[{collectionId:'products'}],where:{fieldFilter:{field:{fieldPath:'isActive'},op:'EQUAL',value:{booleanValue:true}}},limit:500}})
 });
 if(!response.ok)throw Error('Public catalogue query failed: '+response.status);
 return (await response.json()).filter(r=>r.document).map(r=>({id:r.document.name.split('/').at(-1),...Object.fromEntries(Object.entries(r.document.fields||{}).map(([k,v])=>[k,decode(v)]))}));
}
(async()=>{
 const {uniqueDisplayProducts,productSection,isFrozenProduct,shoppingAvailability,canRequestOrder}=await import('../js/catalogue-sections.js');
 const active=await readActiveCatalogue();
 const browser=await chromium.launch({headless:true});const page=await browser.newPage({serviceWorkers:'block'});const report=[];fs.mkdirSync('live-check',{recursive:true});
 try{
  for(const file of ['shop.html']){
   await page.setViewportSize({width:1366,height:1000});
   await page.goto('https://biserrygrocery.com/'+file,{waitUntil:'domcontentloaded',timeout:60000});
   await page.waitForSelector('.productGrid .productImageButton',{timeout:60000});
   for(const [width,columns] of [[390,2],[1024,4],[1366,5],[1600,6]]){
    await page.setViewportSize({width,height:1000});
    const result=await page.locator('.productGrid').evaluate(grid=>({columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,cardCount:grid.querySelectorAll('.card').length,imageHeight:grid.querySelector('.productImageButton').getBoundingClientRect().height,cardHeight:grid.querySelector('.card').getBoundingClientRect().height,overflow:document.documentElement.scrollWidth>innerWidth}));
    assert.equal(result.columns,columns);assert.equal(result.imageHeight,width===390?104:170);assert.equal(result.overflow,false);assert.ok(result.cardCount>0);assert.ok(await page.locator(file==='shop.html'?'#searchInput':'#homeSearchInput').isVisible());report.push({file,width,...result});
    if(width===1366){await page.locator('.productGrid').screenshot({path:`live-check/${file}.png`});}
   }
  }
  for(const width of [320,390,768,1366]){
   await page.setViewportSize({width,height:844});
   await page.goto('https://biserrygrocery.com/',{waitUntil:'domcontentloaded',timeout:60000});
   await page.waitForSelector('main [data-service=groceries]');
   assert.equal(await page.locator('.productGrid').count(),0);
   assert.equal(await page.locator('main [data-service]').count(),18);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(width===390)await page.screenshot({path:'live-check/home-service-hub.png'});
  }
  for(const source of ['groceries','fresh']){
   await page.setViewportSize({width:390,height:844});
   await page.goto('https://biserrygrocery.com/shop.html?source='+source,{waitUntil:'domcontentloaded',timeout:60000});
   await page.waitForFunction(()=>document.getElementById("productGrid")?.getAttribute("aria-busy")==="false",undefined,{timeout:60000});
   const rows=active.filter(p=>productSection(p)===source);
   const expected=uniqueDisplayProducts(rows);
   const rendered=await page.locator('.productGrid .card').evaluateAll(cards=>cards.map(c=>({id:c.dataset.productId,availability:c.querySelector('.stockText')?.className,action:c.querySelector('.addBtn')?.textContent?.trim()})));
   assert.equal(new Set(rendered.map(c=>c.id)).size,rendered.length);
   if(rows.length<=150&&active.length<500)assert.deepEqual(new Set(rendered.map(c=>c.id)),new Set(expected.map(p=>p.id)));
   const byId=new Map(rows.map(p=>[p.id,p]));
   for(const card of rendered){
    const p=byId.get(card.id);assert.ok(p,'visible card must map to an active public record');
    const v=p.hasVariants?(p.variants||[]).find(v=>v.isActive!==false):null;
    const availability=shoppingAvailability(p,v);
    assert.ok(card.availability?.includes('availability-'+availability.kind),p.name);
    if(canRequestOrder(availability))assert.equal(card.action,'Add to cart',p.name);else assert.notEqual(card.action,'Add to cart',p.name);
   }
   report.push({source,activeRows:rows.length,collapsedAliases:rows.length-expected.length,visibleCards:rendered.length,nonConfirmed:rendered.filter(c=>!c.availability?.includes('availability-confirmed')).length});
   if(source==='fresh'){
    await page.locator('[data-category=frozen]').click();
    const frozenRows=rows.filter(isFrozenProduct);
    const frozenIds=await page.locator('.productGrid .card').evaluateAll(cards=>cards.map(c=>c.dataset.productId));
    if(!frozenRows.length)assert.match(await page.locator('.productGrid').innerText(),/No frozen food listed yet/);
    else assert.ok(frozenIds.every(id=>isFrozenProduct(byId.get(id))));
    await page.locator('[data-category=all]').click();
   }
   await page.screenshot({path:`live-check/${source}-mobile.png`});
  }
  console.log(JSON.stringify(report,null,2));fs.writeFileSync('live-check/report.json',JSON.stringify(report,null,2));
 }catch(e){await page.screenshot({path:'live-check/failure.png'});throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
