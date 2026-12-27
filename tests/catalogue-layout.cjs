const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const fixture=Array.from({length:24},(_,i)=>({id:'test-'+i,name:i%2?'Premium Long Grain Parboiled Rice':'Golden Morn Maize and Soya Cereal',brand:'Nestle',category:'grains',storefrontSection:'groceries',price:6000,stock:30,catalogueRevision:"fixture-approval",availabilityMode:"confirmed",isActive:true,isFeatured:true,imageUrl:'assets/rice.jpg',hasVariants:i%2===0,variants:i%2===0?[{id:'300g',name:'300g',price:3000,stock:30,availabilityMode:'confirmed'},{id:'600g',name:'600g',price:6000,stock:40,availabilityMode:'confirmed'}]:[]}));
fixture.push({id:'fresh-chicken',name:'Fresh Chicken',category:'fresh',storefrontSection:'fresh',price:8000,stock:20,sku:'BIS-FRESH-CHICKEN',catalogueRevision:'fixture-approval',availabilityMode:'confirmed',isActive:true,isFeatured:true,imageUrl:'assets/fresh-vegetables.jpg'});
fixture.push({...fixture.at(-1),id:"fixture-chicken-alias"});
fixture.push({id:"legacy-chicken",name:"Legacy Chicken",category:"fresh",storefrontSection:"fresh",price:7500,stock:20,isActive:true,imageUrl:"assets/fresh-vegetables.jpg"});
const stub=`export const db={};export const doc=(db,c,id)=>({c,id});export const getDoc=async()=>({exists:()=>false});export const collection=()=>({});export const query=(c,...parts)=>({parts});export const where=(field,op,value)=>({field,op,value});export const limit=()=>({});export const startAfter=()=>({});export const serverTimestamp=()=>null;export const addDoc=async()=>({});export const getDocs=async q=>{const rows=${JSON.stringify(fixture)}.filter(p=>!q.parts||q.parts.every(x=>!x.field||x.op!=="=="||p[x.field]===x.value));return {size:rows.length,docs:rows.map(p=>({id:p.id,data:()=>p}))}};`;
(async()=>{
 const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);try{res.setHeader('Content-Type',file.endsWith('.css')?'text/css':file.endsWith('.js')?'application/javascript':file.endsWith('.html')?'text/html':'image/jpeg');res.end(fs.readFileSync(file));}catch{res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');
 const launchOptions={headless:true};if(process.env.CHROMIUM_EXECUTABLE)launchOptions.executablePath=process.env.CHROMIUM_EXECUTABLE;
 const browser=await chromium.launch(launchOptions);const page=await browser.newPage({serviceWorkers:'block'});
 await page.route('**/js/firebase-service.js',route=>route.fulfill({contentType:'application/javascript',body:stub}));
 const rows=[];
 try{
 for(const file of ['shop.html']) for(const [width,expected] of [[390,2],[1024,4],[1366,5],[1600,6]]){
  await page.setViewportSize({width,height:1000});await page.goto(`http://127.0.0.1:${server.address().port}/${file}`,{waitUntil:'domcontentloaded'});await page.waitForSelector('.productGrid .card');
  const result=await page.locator('.productGrid').evaluate(grid=>{const card=grid.querySelector('.card'),img=card.querySelector('.productImageButton');return {columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,cardHeight:card.getBoundingClientRect().height,imageHeight:img.getBoundingClientRect().height,overflow:document.documentElement.scrollWidth>innerWidth};});
  assert.equal(result.columns,expected);assert.equal(result.imageHeight,width>760?170:104);assert.equal(result.overflow,false);assert.ok(await page.locator(file==="shop.html"?"#searchInput":"#homeSearchInput").isVisible());if(width>760)assert.ok(result.cardHeight<500,JSON.stringify(result));rows.push({file,width,...result});
  if(width===390){await page.locator('[data-source=fresh]').click();await page.waitForSelector('.productGrid .card');assert.match(await page.locator('.productGrid').innerText(),/Fresh Chicken/);assert.equal(await page.locator('.productGrid h3').filter({hasText:/^Fresh Chicken$/}).count(),1);if(file==="shop.html"){assert.equal(await page.locator("[data-category=frozen]").count(),1);await page.locator("[data-category=frozen]").click();assert.match(await page.locator("#productGrid").innerText(),/No frozen food listed yet/);await page.locator("[data-category=all]").click();assert.match(await page.locator("[data-product-id=legacy-chicken]").innerText(),/Price & stock checked before payment/);await page.evaluate(()=>window.addToCart("legacy-chicken"));assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("biserryCart")||"[]").some(r=>r.productId==="legacy-chicken")),true);await page.evaluate(()=>window.removeFromCart("legacy-chicken"));await page.locator("[data-product-id=legacy-chicken] .productImageButton").click();assert.equal(await page.locator("#productModalAddBtn").innerText(),"Add 1 to cart");await page.keyboard.press("Escape");assert.equal(await page.locator("#productModalOverlay").isVisible(),false);}assert.doesNotMatch(await page.locator('.productGrid').innerText(),/Golden Morn|Wholesale|partner/i);assert.equal(await page.locator('[data-source=fresh]').getAttribute('aria-pressed'),'true');await page.locator('[data-source=groceries]').click();await page.waitForSelector('.productGrid .card');assert.match(await page.locator('.productGrid').innerText(),/Golden Morn/);assert.doesNotMatch(await page.locator('.productGrid').innerText(),/Fresh Chicken/);}
  if(file==='shop.html'&&width===1366){await page.locator('#shop').screenshot({path:path.join(os.tmpdir(),'biserry-desktop.png')});await page.locator('.variantBox select').first().selectOption('600g');await page.locator('.addBtn').first().click();const cart=await page.evaluate(()=>JSON.parse(localStorage.getItem('biserryCart')));assert.equal(cart[0].variantId,'600g');assert.equal(cart[0].price,6000);}
 }
 await page.setViewportSize({width:390,height:844});

const base=`http://127.0.0.1:${server.address().port}`;
 const serviceTargets={groceries:"shop.html?source=groceries",fresh:"shop.html?source=fresh",frozen:"shop.html?source=fresh&category=frozen",ajo:"food-savings.html",basket:"shopping-planner.html#basket",meals:"shopping-planner.html#meals",market:"farmers-market.html#request",bulk:"shopping-planner.html#bulk",business:"shopping-planner.html#business",saved:"shopping-planner.html#saved",partners:"partners.html",delivery:"dispatch.html",track:"track-order.html","track-delivery":"dispatch-track.html",quotes:"farmers-market.html#my-quotes",cart:"cart.html",account:"account.html",help:"shopping-help.html"};
 for(const width of [320,390,768,1024,1366,1600]){
  await page.setViewportSize({width,height:844});await page.goto(base+"/index.html",{waitUntil:"domcontentloaded"});
  assert.equal(await page.locator(".productGrid").count(),0,"Home must not duplicate Shop");
  assert.equal(await page.locator("main [data-service]").count(),Object.keys(serviceTargets).length);
  for(const [key,target] of Object.entries(serviceTargets)){const link=page.locator('[data-service="'+key+'"]');assert.ok(await link.isVisible(),key);assert.equal(await link.getAttribute("href"),target);assert.ok(await link.evaluate(el=>el.getBoundingClientRect().height>=44),key);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"Home overflow "+width);
 }
 await page.setViewportSize({width:390,height:844});
 await page.goto(base+"/index.html");
 await page.locator("[data-service=fresh]").click();await page.waitForURL(/shop\.html\?source=fresh/);
 await page.waitForSelector(".productGrid .card");assert.match(await page.locator(".productGrid").innerText(),/Fresh Chicken/);
 await page.locator("#customerBack").click();await page.waitForURL(/index\.html/);
 await page.locator("[data-service=frozen]").click();await page.waitForURL(/category=frozen/);
 assert.ok(await page.locator("[data-category=frozen]").isVisible());
 await page.locator("#customerBack").click();await page.waitForURL(/index\.html/);
 await page.goto(base+"/index.html?source=fresh");await page.locator(".homeQuickSearch summary").click();
 assert.equal(await page.locator("#homeSearchSource").inputValue(),"fresh");
 await page.locator("#homeSearchInput").fill("chicken");
 await Promise.all([page.waitForURL(/shop\.html.*source=fresh.*q=chicken/),page.locator(".marketSearchSubmit").click()]);
 await page.waitForSelector(".productGrid .card");
 assert.equal(await page.locator("#searchInput").inputValue(),"chicken");
 assert.equal(await page.locator("[data-source=fresh]").getAttribute("aria-pressed"),"true");
 await page.locator("[data-category=meat]").click();
 await page.locator(".customerBottomNav").getByRole("link",{name:/Cart/}).click();
 await page.waitForURL(/cart\.html/);
 await page.goBack();await page.waitForSelector(".productGrid .card");
 assert.equal(await page.locator("[data-category=meat]").getAttribute("aria-pressed"),"true");
 assert.equal(await page.locator("#searchInput").inputValue(),"chicken");
 assert.equal(await page.locator("[data-source=fresh]").getAttribute("aria-pressed"),"true");
 await page.locator("#clearSearch").click();assert.equal(await page.locator("#searchInput").inputValue(),"");
 console.log(JSON.stringify(rows,null,2));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
