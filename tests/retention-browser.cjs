const {chromium}=require(process.env.PLAYWRIGHT_PATH||"playwright");
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const state={products:{
 rice:{name:"Rice (5 kg)",isActive:true,catalogueRevision:"review-1",availabilityMode:"confirmed",category:"grains",storefrontSection:"groceries",price:2500,stock:6,imageUrl:"assets/logo.png"},
 oil:{name:"Palm oil",isActive:true,catalogueRevision:"review-1",category:"oil",hasVariants:true,variants:[{id:"one",name:"1 litre",availabilityMode:"confirmed",price:1000,stock:4,isActive:true},{id:"five",name:"5 litre",availabilityMode:"confirmed",price:3000,stock:0}],imageUrl:"assets/logo.png"},
 fish:{name:"Catfish",isActive:true,storefrontSection:"fresh",price:3000,stock:0,availabilityMode:"enquiry"},
 paste:{name:"Tomato paste",isActive:false,price:10,stock:2}
},customers:{"buyer-demo":{name:"Fictional buyer",savedLists:[]}},farmers_market_requests:{}};
const fake=String.raw`
let store=JSON.parse(localStorage.getItem("__retentionFixture")||"null")||`+JSON.stringify(state)+String.raw`;
const uid=localStorage.getItem("__retentionUser"),user=uid?{uid,email:"fictional@example.test",reload:async()=>{}}:null;const save=()=>localStorage.setItem("__retentionFixture",JSON.stringify(store));
export const auth={currentUser:user},authReady=Promise.resolve(user),db={};
export const onAuthStateChanged=(a,cb)=>{queueMicrotask(()=>cb(user));return()=>{}};
export const signInWithEmailAndPassword=async()=>({user}),signOut=async()=>{},serverTimestamp=()=>Date.now();
export const collection=(d,name)=>({name}),query=(c,...parts)=>({name:c.name,parts}),where=(field,op,value)=>({field,op,value}),orderBy=()=>({}),limit=()=>({}),startAfter=()=>({});
export const doc=(d,name,id)=>({name,id});
const snap=(id,v)=>({id,exists:()=>v!==undefined,data:()=>v});
export const getDoc=async r=>snap(r.id,store[r.name]?.[r.id]);
export const getDocs=async r=>({docs:Object.entries(store[r.name]||{}).filter(([id,v])=>!r.parts||r.parts.every(p=>!p.field||p.op!=="=="||v[p.field]===p.value)).map(([id,v])=>snap(id,v))});
function write(ref,data){store[ref.name]??={};store[ref.name][ref.id]={...store[ref.name][ref.id],...data};save()}
export const updateDoc=async(r,d)=>write(r,d),addDoc=async(c,d)=>{const id="request-"+(Object.keys(store[c.name]||{}).length+1);write({name:c.name,id},d);return{id}};
export const runTransaction=async(d,fn)=>fn({get:getDoc,set:write,update:write});
`;
(async()=>{
 const server=http.createServer((req,res)=>{const f=path.join(root,new URL(req.url,"http://localhost").pathname);try{res.setHeader("Content-Type",f.endsWith(".js")?"application/javascript":f.endsWith(".html")?"text/html":f.endsWith(".css")?"text/css":"application/octet-stream");res.end(fs.readFileSync(f))}catch{res.statusCode=404;res.end("not found")}});await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
 page.on("dialog",d=>d.accept());await page.route("**/js/firebase-service.js",route=>route.fulfill({contentType:"application/javascript",body:fake}));
 try{
 const base="http://127.0.0.1:"+server.address().port;
 await page.goto(base+"/shopping-planner.html#basket");await page.getByText("Rice (5 kg)",{exact:true}).first().waitFor();
 assert.equal(await page.locator(".plannerProduct").filter({hasText:"Catfish"}).getByRole("button",{name:"Add",exact:true}).count(),0);assert.equal(await page.locator(".plannerProduct").filter({hasText:"Catfish"}).getByRole("button",{name:"Add to list"}).count(),1);
 await page.locator(".plannerProduct").filter({hasText:"Rice (5 kg)"}).getByRole("button",{name:"Add",exact:true}).click();
 await page.locator("#budget").fill("3000");assert.match(await page.locator("#budgetSummary").innerText(),/500.*left/);
 await page.locator("#listName").fill("Monthly restock");await page.locator("#savePlanner").click();await page.locator("[data-list-mode=saved]").click();await page.getByText("Monthly restock",{exact:true}).waitFor();
 await page.locator("[data-list-mode=meals]").click();
 await page.locator("#mealTabs").getByRole("button",{name:"Egusi soup"}).click();assert.match(await page.locator(".mealIngredient").filter({hasText:"Palm oil"}).innerText(),/1 litre/);
 await page.locator(".mealIngredient").filter({hasText:"Palm oil"}).locator("select").selectOption("oil__one");await page.locator(".mealIngredient").filter({hasText:"Palm oil"}).getByRole("button",{name:"Add ingredient"}).click();
 await page.evaluate(()=>localStorage.setItem("biserryCart",JSON.stringify([{cartId:"already",productId:"already",name:"Already in cart",price:250,stock:5,quantity:1}])));
 await page.locator("[data-list-mode=basket]").click();await page.locator("#plannerAddCart").click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem("biserryCart")||"[]").length===3);
 assert.match(await page.locator("#plannerTotal").innerText(),/3,500/);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("biserryCart"))[0].productId),"already");
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),"planner mobile overflow");
 await page.evaluate(()=>localStorage.setItem("__retentionUser","buyer-demo"));
 await page.goto(base+"/farmers-market.html?type=business");await page.waitForFunction(()=>document.getElementById("conciergeAccount").textContent.includes("Signed-in"));
 await page.locator("#fmFrequency").selectOption("Weekly");await page.locator("#fmOrganisation").fill("Fictional company");
 await page.locator(".lineName input").fill("Rice");await page.locator(".lineQty input").fill("2");await page.locator(".lineUnit input").fill("5 kg pack");
 await page.locator("#fmName").fill("Fictional buyer");await page.locator("#fmPhone").fill("08000000000");await page.locator("#fmFulfillment").selectOption("Pickup");
 await page.locator("#fmConsent").check();await page.locator("#requestSubmit").click();await page.waitForFunction(()=>document.getElementById("fmResult").textContent.includes("Request saved"));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("__retentionFixture")).farmers_market_requests["request-1"].frequency),"Weekly");
 assert.equal(await page.context().pages().length,1,"market form must not automatically open messaging");
 await page.evaluate(()=>localStorage.setItem("__retentionUser","mFmTWqhWOxfxE9G0yHDuzZrmKy13"));
 await page.goto(base+"/admin/farmers-market.html");await page.getByRole("button",{name:"Open request"}).click();await page.locator("#quoteDesk").waitFor();
 await page.locator(".quotePrice").fill("2500");await page.locator("#quoteDelivery").fill("0");await page.locator("#quoteNote").fill("Pickup; exact requested packs confirmed.");await page.locator("#previewQuote").click();
 assert.match(await page.locator("#quoteReview").innerText(),/5,000/);await page.locator("#confirmQuoteDetails").check();await page.locator("#publishQuote").click();await page.waitForFunction(()=>document.getElementById("deskStatus").textContent.includes("Quote saved"));
 await page.evaluate(()=>localStorage.setItem("__retentionUser","buyer-demo"));await page.goto(base+"/farmers-market.html#my-quotes");
 await page.getByRole("button",{name:"Accept quote"}).click();await page.waitForFunction(()=>document.getElementById("myQuotes").textContent.includes("Quote response: Accepted"));
 const request=await page.evaluate(()=>JSON.parse(localStorage.getItem("__retentionFixture")).farmers_market_requests["request-1"]);assert.equal(request.quoteResponse,"Accepted");assert.equal(request.respondedQuoteId,request.quoteId);assert.equal(request.quoteTotal,5000);
 await page.evaluate(()=>localStorage.setItem("__retentionUser","mFmTWqhWOxfxE9G0yHDuzZrmKy13"));await page.goto(base+"/admin/farmers-market.html");await page.getByRole("button",{name:"Open request"}).click();await page.locator("#nextRequestStatus").selectOption("Confirmed");await page.locator("#quoteHandoff").fill("Fictional handoff");await page.locator("#confirmHandoff").check();await page.locator("#saveRequestStatus").click();await page.waitForFunction(()=>document.getElementById("deskStatus").textContent.includes("Request status updated"));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("__retentionFixture")).farmers_market_requests["request-1"].status),"Confirmed");
 console.log("Planner live options, budget, saved list, meal selection, cart merge, market/quote/customer acceptance/merchant handoff passed with synthetic fixture.");
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
