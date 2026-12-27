const test=require("node:test"),assert=require("node:assert/strict");
const p=import("../js/retention-policy.js");
const products=[
  {id:"rice",name:"Rice (5 kg)",isActive:true,catalogueRevision:"review-1",availabilityMode:"confirmed",price:2500,stock:5,storefrontSection:"groceries"},
  {id:"oil",name:"Palm oil",isActive:true,catalogueRevision:"review-1",hasVariants:true,variants:[{id:"small",name:"1 litre",availabilityMode:"confirmed",price:1000,stock:2},{id:"large",name:"5 litre",availabilityMode:"confirmed",price:3000,stock:7,isActive:false}]},
  {id:"fish",name:"Catfish",isActive:true,storefrontSection:"fresh",hasVariants:true,variants:[{id:"s",name:"1 kg",price:1200,stock:3,availabilityMode:"enquiry"}]},
  {id:"legacy",name:"Old flour",isActive:true,price:750,stock:5},
  {id:"paste",name:"Tomato paste",isActive:false,price:1000,stock:100}
];
test("shopping planner includes ordinary legacy packs for unpaid requests; special packs remain enquiries",async()=>{
  const {liveOptions,referenceOptions}=await p;const rows=liveOptions(products);assert.ok(referenceOptions(products).some(r=>r.productId==="fish"));assert.ok(rows.find(r=>r.productId==="legacy").availabilityLabel.includes("before payment"));assert.deepEqual(rows.map(r=>r.cartId),["rice","oil__small","legacy"]);assert.equal(rows[1].price,1000);assert.equal(rows[1].variantId,"small");
});
test("recipe matching suggests current candidate packs without implicit substitutions",async()=>{
 const {liveOptions,matchIngredient}=await p;assert.equal(matchIngredient(liveOptions(products),["palm oil"]).length,1);assert.equal(matchIngredient(liveOptions(products),["tomato"]).length,0);
});
test("budget reconciliation uses real stock/price and aggregates duplicates",async()=>{
 const {liveOptions,reconcileRefs}=await p;
 const r=reconcileRefs([{productId:"rice",quantity:2},{productId:"rice",quantity:4},{productId:"fish",variantId:"s",quantity:1,name:"Catfish"}],liveOptions(products),[{productId:"rice",quantity:2}]);
 assert.equal(r.lines[0].quantity,3);assert.equal(r.total,7500);assert.equal(r.adjusted[0].requested,6);assert.deepEqual(r.misses,["Catfish"]);
});
test("adding a plan keeps unrelated cart entries and exact variant identity",async()=>{
 const {liveOptions,mergeCart}=await p;const [rice,oil]=liveOptions(products);
 const before=[{...rice,quantity:2},{...oil,quantity:1}];const merged=mergeCart(before,[{...rice,quantity:3}]);assert.equal(merged.length,2);assert.equal(merged[0].quantity,5);assert.equal(merged[1].variantId,"small");
});
test("market itemised quote requires meaningful units, integers and reviewed delivery fees",async()=>{
 const {quotePrice,validateConciergeLines}=await p;const lines=[{name:"Rice",quantity:2,unit:"5 kg pack",unitPrice:3000},{name:"Plantain",quantity:1,unit:"bunch",unitPrice:2000}];const q=quotePrice(lines,500);assert.equal(q.subtotal,8000);assert.equal(q.total,8500);assert.equal(q.lines[0].lineTotal,6000);
 assert.throws(()=>quotePrice(lines,""));assert.throws(()=>quotePrice([{...lines[0],unitPrice:0}],0));assert.throws(()=>validateConciergeLines([{...lines[0],quantity:1.5}]));assert.throws(()=>validateConciergeLines([{...lines[0],unit:""}]));
});
test("quote response only available for pending unexpired quote",async()=>{
 const {quoteIsOpen}=await p;const base={status:"Quoted",quoteResponse:"Pending",quoteExpiresAt:{seconds:10}};assert.equal(quoteIsOpen(base,9000),true);assert.equal(quoteIsOpen(base,11000),false);assert.equal(quoteIsOpen({...base,quoteResponse:"Accepted"},9000),false);assert.equal(quoteIsOpen({...base,status:"Confirmed"},9000),false);
});
