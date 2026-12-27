const {chromium}=require(process.env.PLAYWRIGHT_PATH||"playwright");
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const fixture={
 products:{
  rice:{name:"Rice",category:"grains",storefrontSection:"groceries",isActive:true,price:500,stock:5,availabilityMode:"confirmed",catalogueRevision:"r1"},
  frozen:{name:"Frozen Chicken",category:"frozen",storefrontSection:"fresh",isActive:true,price:2500,stock:4,availabilityMode:"confirmed",catalogueRevision:"r1"},
  stale:{name:"Legacy",category:"grains",storefrontSection:"groceries",isActive:true,price:200,stock:4},
  expired:{name:"Expired rice",category:"grains",storefrontSection:"groceries",isActive:true,price:500,stock:5,availabilityMode:"confirmed",catalogueRevision:"r1",stockValidUntil:"2000-01-01"},
  preorder:{name:"Fish (pre-order)",category:"fresh",storefrontSection:"fresh",isActive:true,price:900,stock:10,availabilityMode:"confirmed",catalogueRevision:"r1"}
 },
 delivery_zones:{zone1:{zone:"Fixture zone",isActive:true,fee:2000,commissionPercent:20,biserryCommission:400,riderEarning:1600,coldChainAvailable:false},zone2:{zone:"Fixture cold chain",isActive:true,fee:2500,commissionPercent:20,biserryCommission:500,riderEarning:2000,coldChainAvailable:true}},
 orderTracking:{legacy1:{total:1000,paymentStatus:"Unpaid",deliveryReleaseStatus:"Locked",orderStatus:"Pending",fulfillment:"Pickup"}},
 app_config:{payment:{bankName:"Fixture Bank",accountName:"Fictional",accountNumber:"1234567890"}}
};
const firebaseStub=`
const store=${JSON.stringify(fixture)};
const writes=JSON.parse(localStorage.getItem("__checkoutWrites")||"[]");
for(const w of writes){store[w.collection]??={};store[w.collection][w.id]={...store[w.collection][w.id],...w.data}}
export const auth={currentUser:location.pathname.includes("/admin/")?{uid:"mFmTWqhWOxfxE9G0yHDuzZrmKy13"}:null},db={};
export const authReady=Promise.resolve(auth.currentUser);
export const collection=(db,name)=>({name});export const query=(col,...parts)=>({...col,parts});
export const where=(field,op,value)=>({field,op,value});export const orderBy=()=>({});export const limit=()=>({});export const startAfter=()=>({});
export const onAuthStateChanged=(a,cb)=>{queueMicrotask(()=>cb(auth.currentUser));return()=>{}};
export const signOut=async()=>{};export const signInWithEmailAndPassword=async()=>({user:auth.currentUser});
let counter=0;
export const doc=(d,name,id)=>name===undefined?({name:d.name,id:"order-"+(++counter)}):({name,id});
export const serverTimestamp=()=>Date.now();
const snap=(id,value)=>({id,exists:()=>value!==undefined,data:()=>value,get:k=>value?.[k]});
export const getDoc=async ref=>snap(ref.id,store[ref.name]?.[ref.id]);
export const getDocs=async ref=>{const docs=Object.entries(store[ref.name]||{}).filter(([id,v])=>!ref.parts||ref.parts.every(p=>!p.field||p.op!=="=="||v[p.field]===p.value)).map(([id,v])=>snap(id,v));return {docs,size:docs.length,empty:!docs.length,forEach:cb=>docs.forEach(cb)};};
function write(ref,data){store[ref.name]??={};store[ref.name][ref.id]={...store[ref.name][ref.id],...data};writes.push({collection:ref.name,id:ref.id,data});localStorage.setItem("__checkoutWrites",JSON.stringify(writes))}
export const setDoc=async(ref,data)=>write(ref,data);export const updateDoc=setDoc;
export const addDoc=async(ref,data)=>{const id="add-"+(++counter);write({name:ref.name,id},data);return{id}};
export const writeBatch=()=>{const batch=[];return {set:(...args)=>batch.push(args),commit:async()=>{for(const args of batch)write(...args);localStorage.setItem("__checkoutBatchSize",String(batch.length))}}};
export const runTransaction=async(db,fn)=>fn({get:getDoc,set:write,update:write});
export const onSnapshot=(ref,options,cb,err)=>{
 const emit=()=>{const saved=JSON.parse(localStorage.getItem("__checkoutWrites")||"[]");let value=store[ref.name]?.[ref.id];for(const w of saved)if(w.collection===ref.name&&w.id===ref.id)value={...value,...w.data};cb({...snap(ref.id,value),metadata:{fromCache:localStorage.getItem("__checkoutCache")==="1",hasPendingWrites:false}});};queueMicrotask(emit);window.addEventListener("fixture-order-update",emit);return()=>window.removeEventListener("fixture-order-update",emit);
};
`;
(async()=>{
 const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,"http://localhost").pathname);try{res.setHeader("Content-Type",file.endsWith(".js")?"application/javascript":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":"application/octet-stream");res.end(fs.readFileSync(file))}catch{res.statusCode=404;res.end("not found")}});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const launch={headless:true};if(process.env.CHROMIUM_EXECUTABLE)launch.executablePath=process.env.CHROMIUM_EXECUTABLE;
 const browser=await chromium.launch(launch),page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/js/firebase-service.js",route=>route.fulfill({contentType:"application/javascript",body:firebaseStub}));
 page.on("dialog",d=>d.accept());
 const base="http://127.0.0.1:"+server.address().port;
 async function basket(ids){
  await page.goto(base+"/checkout.html");await page.evaluate(items=>{localStorage.setItem("biserryCart",JSON.stringify(items.map(({id,p})=>({cartId:id,productId:id,variantId:null,name:p.name,price:p.price,quantity:1,stock:p.stock,collection:p.storefrontSection}))))},ids.map(id=>({id,p:fixture.products[id]})));await page.reload();
  await page.waitForFunction(()=>document.getElementById("deliveryZone").options.length===3);
 }
 try{
  await page.goto(base+"/payment.html?order=legacy1");await page.locator("#paymentProofForm").waitFor({state:"visible"});
  await basket(["stale"]);await page.locator("#fulfillment").selectOption("Pickup");await page.waitForFunction(()=>!document.getElementById("placeOrderBtn").disabled);
  await basket(["expired"]);await page.waitForFunction(()=>document.getElementById("checkoutError").textContent.includes("requires availability"));assert.equal(await page.locator("#placeOrderBtn").isDisabled(),true);
  await basket(["preorder"]);await page.waitForFunction(()=>document.getElementById("checkoutError").textContent.includes("requires availability"));assert.equal(await page.locator("#placeOrderBtn").isDisabled(),true);
  await basket(["rice","frozen"]);
  assert.equal(await page.locator("#checkoutPreferences").getAttribute("open"),null);
  assert.equal(await page.locator("#placeOrderBtn").innerText(),"Place order");
  assert.equal(await page.locator("#paymentMethod").count(),0);
  assert.match(await page.locator("#checkoutBankDetails").innerText(),/payment details appear on your order page/);
  assert.ok(await page.locator(".checkoutSummary").evaluate(el=>el.getBoundingClientRect().top<document.getElementById("checkoutForm").getBoundingClientRect().top));
  for(const width of [320,390,768,1366]){await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),"checkout overflow "+width);}
  await page.setViewportSize({width:390,height:844});await page.locator("#coldChainPanel").waitFor({state:"visible"});
  await page.locator("#deliveryZone").selectOption("zone1");assert.match(await page.locator("#checkoutDeliveryFee").innerText(),/2,000/);assert.match(await page.locator("#checkoutTotal").innerText(),/5,000/);
  assert.match(await page.locator("#coldChainNote").innerText(),/not confirmed/);await page.locator("#coldChainAck").check();assert.equal(await page.locator("#placeOrderBtn").isDisabled(),true);
  await page.locator("#deliveryZone").selectOption("zone2");assert.equal(await page.locator("#coldChainAck").isChecked(),false);await page.locator("#coldChainAck").check();assert.equal(await page.locator("#placeOrderBtn").isDisabled(),false);
  await page.locator("#fulfillment").selectOption("Pickup");await page.locator("#coldChainAck").check();assert.match(await page.locator("#checkoutDeliveryFee").innerText(),/0/);
  await page.locator("#customerName").fill("Fictional Customer");await page.locator("#customerPhone").fill("08000000000");
  await page.locator("#checkoutPreferences summary").click();await page.locator("#timingMode").selectOption("scheduled");await page.locator("#requestedDate").fill("2099-01-02");await page.locator("#requestedWindow").selectOption("morning");await page.locator("#substitutionPreference").selectOption("omit");await page.locator("#orderNote").fill("Fixture instruction");
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);assert.equal(overflow,false);
  await page.locator("#placeOrderBtn").click();await page.waitForURL("**/order-success.html?order=order-1");
  const writes=await page.evaluate(()=>JSON.parse(localStorage.getItem("__checkoutWrites")));
  assert.equal(writes.length,2);assert.equal(await page.evaluate(()=>localStorage.getItem("__checkoutBatchSize")),"2");
  const o=writes.find(w=>w.collection==="orders").data,t=writes.find(w=>w.collection==="orderTracking").data;
  assert.equal(o.paymentReady,false);assert.equal(o.coldChainRequired,true);assert.equal(o.total,3000);assert.equal(o.fulfillment,"Pickup");assert.equal(o.fulfilmentPreferences.requestedDate,"2099-01-02");
  assert.match(o.orderNote,/No substitutes/);assert.equal(t.paymentReady,false);assert.equal(t.coldChainRequired,true);assert.doesNotMatch(JSON.stringify(t),/Fictional|Fixture instruction|08000000000|2099/);
  await page.waitForFunction(()=>document.getElementById("orderNextStatus").textContent==="Confirming your order");
  assert.equal(await page.locator("#payOrderLink").isVisible(),false);assert.equal(await page.locator("#dispatchOrderLink").isVisible(),false);
  const updateTracking=async(data,cached=false)=>page.evaluate(({data,cached})=>{const rows=JSON.parse(localStorage.getItem("__checkoutWrites"));rows.push({collection:"orderTracking",id:"order-1",data});localStorage.setItem("__checkoutWrites",JSON.stringify(rows));if(cached)localStorage.setItem("__checkoutCache","1");else localStorage.removeItem("__checkoutCache");window.dispatchEvent(new Event("fixture-order-update"));},{data,cached});
  await updateTracking({paymentReady:true},true);assert.equal(await page.locator("#payOrderLink").isVisible(),false);
  await updateTracking({paymentReady:true});await page.locator("#payOrderLink").waitFor({state:"visible"});assert.match(await page.locator("#orderReleaseNote").innerText(),/3,000/);
  await updateTracking({orderStatus:"Cancelled"});await page.waitForFunction(()=>document.getElementById("orderNextStatus").textContent==="Order cancelled");assert.equal(await page.locator("#payOrderLink").isVisible(),false);
  await updateTracking({orderStatus:"Pending",paymentReady:false});
  // Restore the original persisted fixture before exercising the real admin confirmation path.
  await page.evaluate(()=>localStorage.setItem("__checkoutWrites",JSON.stringify(JSON.parse(localStorage.getItem("__checkoutWrites")).slice(0,2))));
  await page.goto(base+"/payment.html?order=order-1");await page.waitForFunction(()=>document.getElementById("paymentStatusPill").textContent==="Awaiting confirmation");
  assert.doesNotMatch(await page.locator("#paymentBankDetails").innerText(),/Fixture Bank|1234567890/);assert.equal(await page.locator("#paymentProofForm").isVisible(),false);
  await page.goto(base+"/track-order.html?order=order-1");await page.locator("#trackOrderResult").waitFor({state:"visible"});assert.match(await page.locator("#trackOrderResult").innerText(),/Awaiting stock & handover confirmation/);
  await page.goto(base+"/admin/orders.html");await page.getByRole("button",{name:"Confirm availability & open payment"}).click();await page.waitForFunction(()=>document.getElementById("ordersTable").innerText.includes("Availability and handover accepted"));
  await page.goto(base+"/order-success.html?order=order-1");await page.locator("#payOrderLink").waitFor({state:"visible"});await page.locator("#payOrderLink").click();await page.locator("#paymentProofForm").waitFor({state:"visible"});assert.match(await page.locator("#paymentBankDetails").innerText(),/Fixture Bank/);
  // A received transfer proof must suppress every pay-again action, including tracking.
  // This is a fictional status update only (no payment or receipt submission).
  await updateTracking({paymentStatus:"Awaiting Verification"});
  await page.reload();await page.waitForFunction(()=>document.getElementById("paymentStatusPill").textContent==="Awaiting Verification");
  assert.equal(await page.locator("#paymentProofForm").isVisible(),false);
  assert.doesNotMatch(await page.locator("#paymentBankDetails").innerText(),/Fixture Bank|1234567890/);
  await page.goto(base+"/order-success.html?order=order-1");await page.waitForFunction(()=>document.getElementById("orderNextStatus").textContent==="Checking transfer");
  assert.equal(await page.locator("#payOrderLink").isVisible(),false);
  await page.goto(base+"/track-order.html?order=order-1");await page.locator("#trackOrderResult").waitFor({state:"visible"});
  assert.match(await page.locator("#trackOrderResult").innerText(),/Transfer proof received/);
  assert.equal(await page.getByRole("link",{name:"Pay by bank transfer",exact:true}).count(),0);
  await page.goto(base+"/admin/delivery-zones.html");await page.locator('[data-edit="zone1"]').click();assert.equal(await page.locator("#zoneColdChainAvailable").isChecked(),false);
  await page.locator("#zoneColdChainAvailable").check();await page.locator("#saveZoneBtn").click();await page.waitForFunction(()=>document.getElementById("zoneStatus").textContent==="Delivery zone saved.");
  const zoneWrites=await page.evaluate(()=>JSON.parse(localStorage.getItem("__checkoutWrites")).filter(w=>w.collection==="delivery_zones"));assert.equal(zoneWrites.at(-1).data.coldChainAvailable,true);assert.equal(zoneWrites.at(-1).id,"zone1");
  await page.evaluate(()=>{localStorage.removeItem("__checkoutWrites");sessionStorage.clear();});
  await basket(["stale"]);await page.locator("#fulfillment").selectOption("Pickup");await page.waitForFunction(()=>!document.getElementById("placeOrderBtn").disabled);
  await page.locator("#customerName").fill("Fictional legacy buyer");await page.locator("#customerPhone").fill("08000000000");await page.locator("#placeOrderBtn").click();await page.waitForURL("**/order-success.html?order=order-1");
  const pending=await page.evaluate(()=>JSON.parse(localStorage.getItem("__checkoutWrites")).find(w=>w.collection==="orders").data);
  assert.equal(pending.total,200);assert.equal(pending.paymentReady,false);
  await page.goto(base+"/payment.html?order=order-1");await page.waitForFunction(()=>document.getElementById("paymentStatusPill").textContent==="Awaiting confirmation");assert.equal(await page.locator("#paymentProofForm").isVisible(),false);
  // Immediate mode: fictional browser endpoint only; never send a real order or transfer.
  await page.evaluate(()=>{localStorage.setItem("__checkoutWrites",JSON.stringify([{collection:"app_config",id:"checkout",data:{mode:"immediate-v1",apiUrl:"https://biserry-checkout.jayofforka.workers.dev",turnstileSiteKey:"fixture-key"}}]));sessionStorage.clear();});
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js*",route=>route.fulfill({contentType:"application/javascript",body:"window.turnstile={render:(el,o)=>{queueMicrotask(()=>o.callback('fixture-proof'));return 'fixture-widget'},reset:()=>{}}"}));
  let reservedCall=0;await page.route("https://biserry-checkout.jayofforka.workers.dev/v1/reserve",async route=>{
    const headers={"access-control-allow-origin":"*","access-control-allow-headers":"content-type,authorization","access-control-allow-methods":"POST,OPTIONS"};
    if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
    reservedCall++;const q=route.request().postDataJSON();assert.equal(q.items.length,1);assert.equal(q.items[0].quantity,1);assert.equal(q.items[0].price,500);assert.equal(q.turnstileToken,"fixture-proof");assert.equal(q.fulfillment,"Pickup");
    const when=new Date(Date.now()+25*60*1000).toISOString(),result={orderId:q.orderId,items:[{productId:"rice",name:"Rice",quantity:1,price:500}],total:500,productTotal:500,deliveryFee:0,paymentReady:true,reservationExpiresAt:when};
    await page.evaluate(({id,when})=>{const writes=JSON.parse(localStorage.getItem("__checkoutWrites"));writes.push({collection:"orderTracking",id,data:{orderStatus:"Pending",paymentStatus:"Unpaid",paymentReady:true,deliveryReleaseStatus:"Locked",reservationState:"Held",reservationExpiresAt:when,total:500,fulfillment:"Pickup"}});localStorage.setItem("__checkoutWrites",JSON.stringify(writes));},{id:q.orderId,when});
    return route.fulfill({contentType:"application/json",headers,body:JSON.stringify(result)});
  });
  await basket(["rice"]);await page.locator("#fulfillment").selectOption("Pickup");await page.locator("#customerName").fill("Fictional immediate shopper");await page.locator("#customerPhone").fill("08000000000");
  await page.waitForFunction(()=>!document.getElementById("placeOrderBtn").disabled&&document.getElementById("placeOrderBtn").textContent==="Place order & pay");await page.locator("#placeOrderBtn").click();
  await page.waitForURL(/payment\.html\?order=[0-9a-f-]+/);await page.locator("#paymentProofForm").waitFor({state:"visible"});
  assert.equal(reservedCall,1);assert.match(await page.locator("#paymentBankDetails").innerText(),/Fixture Bank[\s\S]*1234567890/);assert.match(await page.locator("#reservationDeadline").innerText(),/reserved until/);
  const wa=await page.locator("#paymentOrderWhatsApp").getAttribute("href");assert.ok(wa.startsWith("https://wa.me/2348118103510?text="));assert.match(decodeURIComponent(wa),/Rice × 1/);assert.equal(await page.context().pages().length,1);
  // Now show confirmed-only products in the actual customer Shop.
  await page.goto(base+"/shop.html?source=groceries");await page.locator("[data-product-id=rice]").waitFor();assert.equal(await page.locator("[data-product-id=stale]").count(),0);
  assert.equal(errors.length,0,errors.join("\n"));console.log("Mobile checkout acceptance: legacy ordinary request with payment locked, expired & pre-order hold, known-zone cold-chain gate, pickup, exact total, requested date and substitutions, atomic order/tracking, private notes, payment blocked then enabled by explicit admin confirmation.");
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
