const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const mod=import("../js/order-reservation-policy.js");
const bank={bankName:"Fixture Bank",accountName:"Fictional merchant",accountNumber:"1234567890"};
const base={orderId:"order-test-1",items:[{productId:"rice",quantity:1,price:500,variantId:null}],fulfillment:"Pickup",deliveryFee:0,customerName:"Fictional buyer",customerPhone:"08000000000",deliveryAddress:"",note:"",preferences:{mode:"earliest"},buyerToken:"a".repeat(64)};
const rice={name:"Rice",category:"grains",storefrontSection:"groceries",isActive:true,price:500,stock:50,availabilityMode:"confirmed",catalogueRevision:"reviewed-list"};
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
test("50 bags become 49 reserved immediately, locked amount and no false paid state",async()=>{
 const {normalizeRequest,makeReservation}=await mod;const input=normalizeRequest(base),r=makeReservation({input,products:new Map([["rice",rice]]),bank,now:new Date("2026-12-27T16:00:00Z")});
 assert.equal(r.writes.get("rice").stock,49);assert.equal(r.writes.get("rice").reservedStock,1);
 assert.equal(r.order.total,500);assert.equal(r.order.paymentReady,true);assert.equal(r.order.paymentStatus,"Unpaid");assert.equal(r.order.deliveryReleaseStatus,"Locked");assert.equal(r.order.stockDeducted,true);assert.equal(r.order.reservationState,"Held");
 assert.equal(r.order.reservationExpiresAt.toISOString(),"2026-12-27T16:30:00.000Z");assert.equal(r.tracking.customerPhone,undefined);assert.equal(r.tracking.items,undefined);
});
test("last unit, duplicate line, stale price, unknown stock, empty bank or cold zone all fail before payment",async()=>{
 const {normalizeRequest,makeReservation}=await mod;const p={...rice,stock:1};const reserve=(b,product=p,config=bank,zone)=>makeReservation({input:normalizeRequest(b),products:new Map([["rice",product]]),bank:config,zone});
 const first=reserve(base);assert.equal(first.writes.get("rice").stock,0);
 assert.throws(()=>reserve({...base,orderId:"order-test-2"},{...p,...first.writes.get("rice")}),/stock|availability/i);
 assert.throws(()=>reserve({...base,items:[base.items[0],base.items[0]]}),/stock|availability/i);
 assert.throws(()=>reserve(base,{...p,price:600}),/price|availability/i);
 assert.throws(()=>reserve(base,{...p,catalogueRevision:undefined}),/availability/i);
 assert.throws(()=>reserve(base,p,{}),/payment details/i);
 const zone={isActive:true,fee:1200,commissionPercent:20,biserryCommission:240,riderEarning:960,coldChainAvailable:false};
 assert.throws(()=>reserve({...base,fulfillment:"Delivery",deliveryZoneId:"zone",deliveryFee:1200,deliveryAddress:"Fixture",coldAck:true},{...p,category:"frozen"},bank,zone),/temperature-controlled/i);
});
test("variants reserve separately; locked price does not change on settlement and restore happens once",async()=>{
 const {normalizeRequest,makeReservation,settleReservedStock}=await mod;
 const p={...rice,hasVariants:true,stock:5,variants:[{id:"small",name:"5kg",price:500,stock:2,availabilityMode:"confirmed"},{id:"large",name:"10kg",price:900,stock:3,availabilityMode:"confirmed"}]};
 const input=normalizeRequest({...base,items:[{productId:"rice",variantId:"small",quantity:2,price:500},{productId:"rice",variantId:"large",quantity:1,price:900}]});
 let r=makeReservation({input,products:new Map([["rice",p]]),bank});
 const after={...p,...r.writes.get("rice")};assert.equal(after.stock,2);assert.equal(after.reservedStock,3);assert.deepEqual(after.variants.map(v=>[v.stock,v.reservedStock]),[[0,2],[2,1]]);
 const consumed=settleReservedStock(r.order,new Map([["rice",after]]),{restore:false});assert.equal(consumed.get("rice").stock,2);assert.equal(consumed.get("rice").reservedStock,0);
 const expired=settleReservedStock(r.order,new Map([["rice",after]]),{restore:true});assert.equal(expired.get("rice").stock,5);assert.equal(expired.get("rice").reservedStock,0);
 assert.throws(()=>settleReservedStock({...r.order,reservationState:"Expired"},new Map([["rice",after]]),{restore:true}),/resolved/);
});
test("expiry is barred when proof is awaiting or approved; cancellation restores only unresolved reservation",async()=>{
 const {canExpire}=await mod;const now=new Date("2026-12-27T17:00:00Z"),o={reservationState:"Held",orderStatus:"Pending",paymentStatus:"Unpaid",reservationExpiresAt:new Date("2026-12-27T16:30:00Z")};
 assert.equal(canExpire(o,null,now),true);assert.equal(canExpire(o,{status:"Awaiting Verification"},now),false);assert.equal(canExpire(o,{status:"Approved"},now),false);assert.equal(canExpire({...o,paymentStatus:"Paid"},null,now),false);assert.equal(canExpire({...o,reservationState:"Expired"},null,now),false);
});
test("trusted server is only creator of reservations; guest order proof expiry and admin receipt uniqueness gated",()=>{
 const rules=read("firestore.rules.v11.1-stability"),api=read("checkout-worker/index.mjs")+read("checkout-worker/reservation-service.mjs"),admin=read("js/admin-payments.js");
 assert.match(rules,/!request\.resource\.data\.keys\(\)\.hasAny\(\['reservationState'/);
 assert.match(rules,/request\.time <= .*reservationExpiresAt/);
 assert.match(api,/db\.transaction\(async tx/);
 assert.match(api,/prev\.tokenHash!==tokenHash\|\|prev\.digest!==digest/);
 assert.match(api,/await turnstile\(body\.turnstileToken/);
 assert.match(admin,/This verified bank reference was already used/);
 assert.match(admin,/settleReservedStock\(order/);
});

test("a 50-pack restock snapshot preserves one held pack; price can change without revoking locked order",async()=>{
 const {applyCountSnapshot}=await mod;
 assert.deepEqual(applyCountSnapshot({...rice,stock:49,reservedStock:1},{stock:50,price:600}),{stock:49,price:600,reservedStock:1});
 assert.throws(()=>applyCountSnapshot({...rice,reservedStock:2},{stock:1,price:600}),/below existing reservations/);
 const p={...rice,hasVariants:true,reservedStock:1,variants:[{id:"small",reservedStock:1,stock:1},{id:"large",stock:5}]};
 const updated=applyCountSnapshot(p,{variants:[{id:"small",stock:3,price:750},{id:"large",stock:5,price:1200}],stock:8});
 assert.equal(updated.stock,7);assert.equal(updated.variants[0].reservedStock,1);
 assert.throws(()=>applyCountSnapshot(p,{variants:[{id:"large",stock:5}]}),/omitted a reserved option/);
});
