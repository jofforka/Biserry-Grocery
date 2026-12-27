const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const policy=import("../js/checkout-policy.js");
const reviewed={name:"Rice",category:"grains",isActive:true,price:500,stock:3,availabilityMode:"confirmed",catalogueRevision:"r1"};
const zone={isActive:true,fee:2000,commissionPercent:20,biserryCommission:400,riderEarning:1600};
const item={productId:"rice",name:"Rice",quantity:2,price:500};
test("checkout scheduling is a valid Lagos-date request with explicit substitution preference",async()=>{
 const {validLocalDate,getPreferences,formatOrderNote,localDateString}=await policy;
 assert.equal(localDateString(new Date("2026-12-27T23:02:00Z")),"2026-12-28");
 assert.equal(validLocalDate("2027-02-30","2027-01-01"),false);
 assert.equal(validLocalDate("2026-12-31","2027-01-01"),false);
 assert.throws(()=>getPreferences({mode:"scheduled",date:"2026-12-31"},"2027-01-01"),/valid date/);
 const prefs=getPreferences({mode:"scheduled",date:"2027-01-02",window:"morning",substitutions:"omit"},"2027-01-01");
 assert.match(formatOrderNote("Gate directions",prefs,true),/awaits confirmation[\s\S]*No substitutes[\s\S]*Frozen goods[\s\S]*Gate directions/);
});
test("reviewed SKU only; expired, legacy, preorder and duplicate cart quantities fail safely",async()=>{
 const {validateLine}=await policy;
 assert.deepEqual(validateLine(reviewed,item),{quantity:2,price:500,coldChainRequired:false});
 assert.throws(()=>validateLine({...reviewed,catalogueRevision:""},item),/requires availability/);
 assert.deepEqual(validateLine({...reviewed,catalogueRevision:"",availabilityMode:""},item,0,"request"),{quantity:2,price:500,coldChainRequired:false});
 assert.throws(()=>validateLine({...reviewed,stockValidUntil:"2000-01-01"},item,0,"request"),/requires availability/);
 assert.throws(()=>validateLine({...reviewed,stockValidUntil:"2000-01-01"},item),/requires availability/);
 assert.throws(()=>validateLine({...reviewed,name:"Pre-order Rice"},item),/preorder/);
 assert.throws(()=>validateLine(reviewed,item,2),/availability/);
 assert.throws(()=>validateLine(reviewed,{...item,price:1}),/new price/);
});
test("only explicit frozen metadata requires confirmed cold-chain delivery",async()=>{
 const {needsColdChain,validateColdFulfilment}=await policy;
 assert.equal(needsColdChain({name:"Fresh chicken",category:"meat"}),false);
 assert.equal(needsColdChain({name:"Chicken",category:"frozen foods"}),true);
 assert.equal(needsColdChain({name:"Chicken",storageType:"frozen"}),true);
 assert.throws(()=>validateColdFulfilment({requiresColdChain:true,fulfillment:"Delivery",zone,acknowledged:true}),/not confirmed/);
 assert.throws(()=>validateColdFulfilment({requiresColdChain:true,fulfillment:"Pickup",acknowledged:false}),/acknowledge/);
 assert.doesNotThrow(()=>validateColdFulfilment({requiresColdChain:true,fulfillment:"Delivery",zone:{...zone,coldChainAvailable:true},acknowledged:true}));
});
test("admin approval derives real catalogue quantity, frozen handling, fees and exact total",async()=>{
 const {validateOrderReview}=await policy;
 const order={items:[item],fulfillment:"Delivery",deliveryZoneId:"A",deliveryFee:2000,productTotal:1000,total:3000,coldChainRequired:false};
 const reader={getProduct:async()=>reviewed,getZone:async()=>zone};
 assert.deepEqual(await validateOrderReview(order,reader),{expected:1000,cold:false});
 await assert.rejects(validateOrderReview({...order,total:4000},reader),/totals/);
 await assert.rejects(validateOrderReview({...order,items:[{...item,name:"Different product"}]},reader),/description/);
 await assert.rejects(validateOrderReview({...order,items:[item,item],productTotal:2000,total:4000},reader),/availability/);
 await assert.rejects(validateOrderReview({...order,items:[{...item,name:"Frozen chicken"}]},{...reader,getProduct:async()=>({...reviewed,name:"Frozen chicken"})}),/Temperature-controlled/);
 await assert.rejects(validateOrderReview({...order,items:[{...item,name:"Frozen chicken"}],coldChainRequired:false},{getProduct:async()=>({...reviewed,name:"Frozen chicken"}),getZone:async()=>({...zone,coldChainAvailable:true})}),/Frozen handling/);
});
test("new order is atomic and payment readiness is server-gated",()=>{
 const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
 assert.match(read("js/checkout.js"),/batch\.set\(orderRef,order\);batch\.set\(doc\(db,"orderTracking",orderRef\.id\)/);
 assert.match(read("js/checkout.js"),/paymentReady:false/);
 assert.match(read("js/admin-orders.js"),/tx\.update\(orderRef,\{paymentReady:true/);
 assert.match(read("js/payment.js"),/if\(tracking\.paymentReady===false\)/);
 assert.match(read("firestore.rules.v11.1-stability"),/existsAfter[\s\S]*validNewTracking\(orderId\)/);
 assert.match(read("firestore.rules.v11.1-stability"),/paymentReadyForOrder\(orderId\)/);
});

test("checkout simplifies payment while preserving the confirmation gate and uses one foreground status listener",()=>{
 const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8");
 const checkout=read("checkout.html"), success=read("js/order-success.js"), tracking=read("js/order-tracking.js"), watch=read("js/order-status-watch.js"), payment=read("js/payment.js");
 assert.match(checkout,/id="checkoutPreferences" class="checkoutOptions"/);
 assert.doesNotMatch(checkout,/id="paymentMethod"/);
 assert.match(checkout,/id="placeOrderBtn"[^>]+>Place order/);
 assert.match(success,/current\.paymentReady===true/);
 assert.match(success,/current\.orderStatus==="Cancelled"/);
 assert.match(success,/watchOrderStatus\(orderId/);
 assert.match(tracking,/watchOrderStatus\(clean/);
 assert.match(watch,/onSnapshot\(doc\(db,"orderTracking",id\)/);
 assert.match(watch,/snapshot\.metadata\?\.fromCache\|\|snapshot\.metadata\?\.hasPendingWrites/);
 assert.match(watch,/document\.visibilityState==="hidden"/);
 assert.match(watch,/unsubscribe\(\)/);
 assert.match(payment,/ts\.metadata\?\.fromCache/);
 assert.match(payment,/current\.metadata\?\.fromCache/);
 assert.match(read("js/admin-orders.js"),/Confirm Biserry bank payment details before opening payment/);
});
