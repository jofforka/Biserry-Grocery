const {chromium}=require(process.env.PLAYWRIGHT_PATH||"playwright"),http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const fixture={products:{
 p1:{name:"Fresh Chicken",sku:"BIS-CHICKEN",category:"poultry",storefrontSection:"fresh",price:4500,stock:12,isActive:true,availabilityMode:"enquiry",hasVariants:true,variantLabel:"Pack",variants:[{id:"one",name:"1 kg",price:4500,stock:12,availabilityMode:"enquiry"},{id:"two",name:"2 kg",price:8800,stock:6,availabilityMode:"enquiry"}]},
 p2:{name:"Fresh Chicken Wings",category:"poultry",storefrontSection:"fresh",price:2800,stock:9,isActive:true,availabilityMode:"enquiry",packSize:"500 g"},
 rice:{name:"Rice",category:"grains",storefrontSection:"groceries",price:2000,stock:10,isActive:true,packSize:"1 kg"}
},farmers_market_requests:{},orderTracking:{},app_config:{biserry_product_ajo_v1:{planIds:["aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","11111111-2222-3333-4444-555555555555"]}}};
const stub=`
let state=JSON.parse(localStorage.getItem("__journeyFixture")||"null")||${JSON.stringify(fixture)};
const save=()=>localStorage.setItem("__journeyFixture",JSON.stringify(state));
export const db={},auth={currentUser:null},authReady=Promise.resolve(null),onAuthStateChanged=(a,cb)=>{queueMicrotask(()=>cb(null));return()=>{}};
export const signInWithEmailAndPassword=async()=>({user:null}),createUserWithEmailAndPassword=async()=>({user:null}),sendEmailVerification=async()=>{},sendPasswordResetEmail=async()=>{},signOut=async()=>{},serverTimestamp=()=>Date.now();
export const collection=(d,name)=>({name}),query=(c,...parts)=>({name:c.name,parts}),where=(field,op,value)=>({field,op,value}),orderBy=()=>({}),limit=()=>({}),startAfter=()=>({});
export const doc=(d,name,id)=>({name,id}),getDoc=async r=>({id:r.id,exists:()=>state[r.name]?.[r.id]!==undefined,data:()=>state[r.name]?.[r.id]});
export const getDocs=async r=>{const rows=Object.entries(state[r.name]||{}).filter(([id,v])=>!r.parts||r.parts.every(p=>!p.field||p.op!=="=="||v[p.field]===p.value));return {size:rows.length,docs:rows.map(([id,v])=>({id,data:()=>v,exists:()=>true}))}};
export const onSnapshot=(q,opts,cb)=>{if(typeof opts==="function")getDocs(q).then(opts);else getDoc(q).then(cb);return()=>{}};
export const addDoc=async(c,v)=>{const id="quote-"+(Object.keys(state[c.name]||{}).length+1);state[c.name]??={};state[c.name][id]=v;save();return{id}};
export const updateDoc=async()=>{},setDoc=async()=>{},deleteDoc=async()=>{},runTransaction=async(d,cb)=>cb({get:getDoc,set:async()=>{},update:async()=>{}}),writeBatch=()=>({set(){},commit:async()=>{}}),getCountFromServer=async()=>({data:()=>({count:0})});
`;
(async()=>{
const server=http.createServer((req,res)=>{const f=path.join(root,new URL(req.url,"http://localhost").pathname);try{res.setHeader("Content-Type",f.endsWith(".js")?"application/javascript":f.endsWith(".html")?"text/html":f.endsWith(".css")?"text/css":"application/octet-stream");res.end(fs.readFileSync(f))}catch{res.statusCode=404;res.end("not found")}});await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
try{
const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
const base="http://127.0.0.1:"+server.address().port;
await page.route("**/js/firebase-service.js",r=>r.fulfill({contentType:"application/javascript",body:stub}));
let plansUnavailable=false;
await page.route("https://ajoos-production.jayofforka.workers.dev/api/biserry/product-plan/*",r=>{
 if(plansUnavailable)return r.fulfill({status:503,headers:{"access-control-allow-origin":"*"},body:"unavailable"});
 const planId=r.request().url().split("/").pop(),open=planId.startsWith("aaaa");
 return r.fulfill({contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify({version:1,planId,commercialReady:true,category:"food",name:open?"Synthetic December basket":"Synthetic full basket",businessName:"Biserry",state:open?"open":"full",capacity:10,remaining:open?3:0,frequency:"monthly",targetKobo:10000000,regularTotalKobo:1010000,finalTotalKobo:1050000,installmentCount:10,firstDate:"2027-02-01",maturityDate:"2027-12-01",items:[{name:"Rice",quantity:"10 kg"}]})});
});
await page.goto(base+"/food-savings.html");await page.getByRole("heading",{name:"Synthetic December basket"}).waitFor();
assert.equal(await page.getByRole("link",{name:"Join this plan on AjoOS →"}).count(),1);
assert.equal(await page.getByRole("link",{name:"Join this plan on AjoOS →"}).getAttribute("href"),"https://ajoos-production.jayofforka.workers.dev/p/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
assert.ok(await page.getByText("Full · awaiting approvals").isVisible());
assert.equal(await page.locator(".foodAjoTotal").first().innerText(),"Total contributions including fees: ₦101,400");
assert.ok(await page.getByText("Joining is closed",{exact:true}).isVisible());
assert.equal(await page.locator(".foodAjoHandover").count(),2);
assert.equal(await page.getByRole("link",{name:"Manage my Ajo →"}).getAttribute("href"),"https://ajoos-production.jayofforka.workers.dev/pilot/member");
assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("biserryCart")||"[]").length),0);
plansUnavailable=true;await page.reload();await page.getByRole("button",{name:"Check again"}).waitFor();
assert.equal(await page.locator(".foodAjoCard").count(),0);
assert.ok(await page.getByText("We could not check the current packages. Please try again.").isVisible());
plansUnavailable=false;await page.getByRole("button",{name:"Check again"}).click();
await page.getByRole("heading",{name:"Synthetic December basket"}).waitFor();
assert.equal(await page.getByRole("link",{name:"Join this plan on AjoOS →"}).count(),1);

await page.goto(base+"/index.html");
await page.locator("[data-service=ajo]").click();await page.waitForURL(/food-savings\.html/);assert.ok(await page.locator("#customerBack").isVisible());await page.locator("#customerBack").click();await page.waitForURL(/index\.html/);
await page.locator("[data-service=market]").click();await page.waitForURL(/farmers-market\.html#request/);await page.waitForFunction(()=>document.getElementById("customerBack")?.getAttribute("href")==="index.html");assert.equal(await page.locator("#customerBack").getAttribute("href"),"index.html");await page.locator("#customerBack").click();await page.waitForURL(/index\.html/);
await page.locator("[data-service=track-delivery]").click();await page.waitForURL(/dispatch-track\.html/);
await page.locator("#trackReference").fill("fixture-booking");await page.getByRole("button",{name:"Track delivery"}).click();await page.waitForURL(/booking=fixture-booking/);
assert.equal(await page.locator("#trackReference").inputValue(),"fixture-booking");
await page.goto(base+"/shop.html?source=fresh&category=meat&q=chicken");
await page.locator("[data-product-id=p1]").waitFor();await page.locator("[data-product-id=p1] select").selectOption("two");await page.locator("[data-product-id=p1]").getByRole("button",{name:"Add to list",exact:true}).click();
assert.equal(await page.locator("[data-product-id=p1]").getByRole("button",{name:"View my list"}).count(),1);
await page.locator("[data-product-id=p2]").getByRole("button",{name:"Add to list",exact:true}).click();
assert.equal(await page.locator(".customerBottomNav [data-list-count]").innerText(),"2");
assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("biserryCart")||"[]").length),0);
await page.locator(".customerBottomNav").getByRole("link",{name:/My list/}).click();
await page.waitForURL(/shopping-planner\.html#requests/);
assert.equal(await page.locator(".requestListRow").count(),2);
assert.match(await page.locator(".requestListRow").first().innerText(),/2 kg/);
await page.locator(".requestListRow").first().getByRole("button",{name:/Increase quantity/}).click();
assert.match(await page.locator(".requestListRow").first().innerText(),/2 kg[\s\S]*2/);
await page.locator("#sendPriceList").click();await page.waitForURL(/farmers-market\.html\?from=list#request/);
assert.equal(await page.locator(".lineName input").count(),2);assert.equal(await page.locator(".lineUnit input").first().inputValue(),"2 kg");assert.equal(await page.locator(".lineQty input").first().inputValue(),"2");
await page.locator("#customerBack").click();await page.waitForURL(/shopping-planner\.html#requests/);
assert.equal(await page.locator(".requestListRow").count(),2);
await page.locator("#customerBack").click();await page.waitForURL(/shop\.html.*source=fresh.*category=meat.*q=chicken/);
assert.equal(await page.locator("#searchInput").inputValue(),"chicken");
assert.equal(await page.locator("[data-category=meat]").getAttribute("aria-pressed"),"true");
await page.locator(".customerBottomNav").getByRole("link",{name:/My list/}).click();await page.locator("#sendPriceList").click();
await page.locator("#fmName").fill("Synthetic buyer");await page.locator("#fmPhone").fill("08000000000");await page.locator("#fmFulfillment").selectOption("Pickup");await page.locator("#fmConsent").check();await page.locator("#requestSubmit").click();
await page.waitForFunction(()=>document.getElementById("fmResult").textContent.includes("Request saved"));
const quote=await page.evaluate(()=>JSON.parse(localStorage.getItem("__journeyFixture")).farmers_market_requests["quote-1"]);
assert.equal(quote.requestLines.length,2);assert.equal(quote.requestLines[0].quantity,2);
assert.equal(await page.context().pages().length,1);
assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("biserryQuoteListV1")).length),0);
await page.locator("#fmResult").getByRole("link",{name:"View my price requests"}).click();
await page.locator("#request").waitFor({state:"hidden"});assert.ok(await page.locator("#my-quotes").isVisible());
await page.goto(base+"/shop.html?source=groceries");await page.locator("[data-product-id=rice]").getByRole("button",{name:"Add to cart",exact:true}).click();await page.locator(".customerBottomNav").getByRole("link",{name:/Cart/}).click();await page.waitForURL(/cart.html/);assert.match(await page.locator("#cartItems").innerText(),/Rice/);assert.equal(await page.locator("#cartNext").getAttribute("href"),"checkout.html");
await page.locator(".customerBottomNav").getByRole("link",{name:"Orders"}).click();await page.waitForURL(/track-order\.html/);
assert.ok(await page.getByRole("link",{name:/My price requests/}).first().isVisible());
await page.goto(base+"/order-success.html?order=fixture-123");
assert.match(await page.locator("#customerBack").getAttribute("href"),/track-order.html\?order=fixture-123/);
await page.locator("#customerBack").click();await page.waitForURL(/track-order\.html\?order=fixture-123/);
for(const width of [320,390,768,1366]){
 await page.setViewportSize({width,height:844});
 for(const f of ["index.html","shop.html","shopping-planner.html","farmers-market.html","cart.html","checkout.html","account.html","track-order.html","payment.html","order-success.html","partners.html","shopping-help.html","dispatch.html","dispatch-track.html","offline.html","food-savings.html"]){
  await page.goto(base+"/"+f,{waitUntil:"domcontentloaded"});
  if(f!=="index.html")assert.ok(await page.locator("#customerBack").isVisible(),f+" back missing at "+width);
  if(width<=850)assert.ok(await page.locator(".customerBottomNav").isVisible(),f+" bottom missing at "+width);
  else assert.ok(await page.locator(".customerDesktopNav").isVisible(),f+" desktop nav missing");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),f+" overflow width="+width);
 }
}
await page.setViewportSize({width:390,height:844});await page.goto(base+"/index.html");await page.locator("#mobileMenuBtn").click();assert.ok(await page.locator("#mainNav").isVisible());await page.keyboard.press("Escape");assert.ok(!(await page.locator("#mainNav").isVisible()));
console.log("Connected journey browser: two special enquiry products + exact pack/quantity → one price list → one quote, no quote-to-cart crossover; ordinary legacy item goes to cart; contextual back restores filters; order tracking back; all 16 customer pages at 320/390/768/1366 responsive.");
}finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
