const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const sections=import('../js/catalogue-sections.js');
const privacy=import('../js/catalogue-privacy.js');
const pricing=import('../js/fresh-price-policy.js');
const fulfilment=import('../js/fulfilment-policy.js');
const reference={id:"f1",category:"fresh",name:"Chicken",sku:"VENDOR-CHICKEN-2026",price:5000,stock:8,isActive:true,hasVariants:true,variants:[{id:"a",name:"1 kg",sku:"VENDOR-CHICKEN-2026-1KG",price:5000,stock:8,isActive:true,imageUrl:"assets/legacy-products/chicken-feet.webp",estimatedCost:3000},{id:"legacy",name:"Old",price:1000,stock:3,isActive:false}],supplier:"Private Vendor",source:"Private source",costPrice:3000,imageUrl:"assets/legacy-products/chicken-feet.webp"};
test("collection membership is food-based and honors explicit operator choices",async()=>{
 const {productSection,sectionFromUrl}=await sections;
 for(const name of ["Milo","Peak Milk","Rice"])assert.equal(productSection({name,category:"grains",source:"supplier"}),"groceries");
 for(const product of [{name:"Chicken",category:"fresh"},{name:"Fish",category:"frozen"},{name:"Dry Periwinkles",category:"spices"}])assert.equal(productSection(product),"fresh");
 assert.equal(productSection({category:"fresh",storefrontSection:"groceries"}),"groceries");
 assert.equal(sectionFromUrl(new URLSearchParams("category=fresh")),"fresh");
 assert.equal(sectionFromUrl(new URLSearchParams("source=wholesale")),"groceries");
});
test("private split preserves retail price, stock, status and variant IDs without leaking procurement",async()=>{
 const {splitProduct}=await privacy;
 const {publicData,privateData}=splitProduct(reference);
 assert.equal(publicData.storefrontSection,"fresh");
 assert.equal(publicData.sku,"BIS-CHICKEN-2026");
 assert.equal(publicData.imageUrl,"assets/fresh-food/chicken-feet.webp");
 assert.equal(publicData.price,reference.price);
 assert.equal(publicData.stock,reference.stock);
 assert.equal(publicData.isActive,reference.isActive);
 assert.equal(publicData.variants[0].id,"a");
 assert.equal(publicData.variants[1].isActive,false);
 assert.equal(publicData.variants[0].sku,"BIS-CHICKEN-2026-1KG");
 assert.equal(privateData.legacySku,"VENDOR-CHICKEN-2026");
 assert.equal(privateData.variantMetadata.a.estimatedCost,3000);
 assert.equal(privateData.supplier,"Private Vendor");
 assert.doesNotMatch(JSON.stringify(publicData),/VENDOR|legacy-products|supplier|costPrice|estimatedCost|Private Vendor|Private source/);
 assert.deepEqual(splitProduct(publicData).publicData,publicData);
 assert.deepEqual(require("../functions/catalogue-private.cjs").splitProduct(reference),{publicData,privateData});
});
test("supplier price list is exact-match and never infers customer retail",async()=>{
 const {planFreshPriceRows,applyFreshPricePlan,formatCsv,parseCsv,PRICE_HEADERS,exportPricingRows}=await pricing;
 const csv=formatCsv([PRICE_HEADERS,...exportPricingRows([reference])]);
 const rows=parseCsv(csv);
 assert.equal(rows.length,1);
 assert.equal(rows[0].variantId,"a");
 rows[0].supplierCost="3500";
 const plan=planFreshPriceRows([reference],rows);
 const result=applyFreshPricePlan(reference,{},plan);
 assert.equal(result.publicChanged,false);
 assert.deepEqual(result.publicData,{});
 assert.equal(result.privateData.variantMetadata.a.costPrice,3500);
 rows[0].sellingPrice="6000";rows[0].availableQuantity="6";
 const next=applyFreshPricePlan(reference,{},planFreshPriceRows([reference],rows));
 assert.equal(next.publicData.variants[0].price,6000);
 assert.equal(next.publicData.variants[0].stock,6);
 assert.equal(next.publicData.variants[1].isActive,false);
 assert.equal(next.publicData.stock,6);
 assert.equal(next.publicData.price,6000);
 assert.equal(next.publicData.isActive,undefined);
});
test("price update blocks duplicate, wrong variant, below cost, stale stock and wrong collection",async()=>{
 const {planFreshPriceRows,applyFreshPricePlan}=await pricing;
 const row={productId:"f1",variantId:"a",name:"Chicken",option:"1 kg",supplierCost:"4000",sellingPrice:"6000",availableQuantity:"10"};
 assert.throws(()=>planFreshPriceRows([reference],[row,row]),/Duplicate/);
 assert.throws(()=>planFreshPriceRows([reference],[{...row,variantId:"legacy"}]),/inactive/);
 assert.throws(()=>planFreshPriceRows([reference],[{...row,sellingPrice:"1000"}]),/below supplier/);
 assert.throws(()=>planFreshPriceRows([reference],[{...row,availableQuantity:"1.5"}]),/whole number/);
 assert.throws(()=>planFreshPriceRows([{...reference,storefrontSection:"groceries"}],[row]),/Not a Fresh/);
 const plan=planFreshPriceRows([reference],[row]);
 assert.throws(()=>applyFreshPricePlan({...reference,variants:[{...reference.variants[0],stock:2}]},{},plan),/changed/);
});
test("mixed order isolates fresh rows and public checkout strips supplier identifiers",async()=>{
 const {splitOrderItems,buildFreshHandoff}=await fulfilment;const {safeCartItem}=await sections;
 const items=[{productId:"g1",name:"Milo",quantity:2,collection:"fresh",supplierId:"private"},{productId:"f1",name:"Chicken - 1 kg",quantity:1,collection:"groceries"}];
 const groups=splitOrderItems(items,new Map([["g1",{category:"grains"}],["f1",reference]]));
 assert.equal(groups.groceries[0].name,"Milo");assert.equal(groups.fresh[0].name,"Chicken - 1 kg");
 const order={paymentStatus:"Unpaid",deliveryReleaseStatus:"Locked",fulfillment:"Delivery",deliveryAddress:"Private address",customerPhone:"Private phone"};
 let message=buildFreshHandoff("ref",order,groups.fresh);
 assert.match(message,/availability request/);assert.doesNotMatch(message,/Milo|Private address|Private phone|supplier/i);
 assert.throws(()=>buildFreshHandoff("ref",order,groups.fresh,{includeDelivery:true}),/verified/);
 message=buildFreshHandoff("ref",{...order,paymentStatus:"Paid",deliveryReleaseStatus:"Authorized"},groups.fresh,{includeDelivery:true});
 assert.match(message,/Private address/);assert.doesNotMatch(message,/Milo/);
 assert.doesNotMatch(JSON.stringify(safeCartItem(items[0])),/supplierId|private/);
});
test("public collection pages never advertise wholesalers or partners by name",()=>{
 for(const f of ["index.html","shop.html"]){
  const html=fs.readFileSync(path.join(root,f),"utf8");
  if(f==="shop.html"){assert.match(html,/data-source="groceries"/);assert.match(html,/data-source="fresh"/)}else{assert.match(html,/data-service="groceries" href="shop\.html\?source=groceries"/);assert.match(html,/data-service="fresh" href="shop\.html\?source=fresh"/)}
  assert.doesNotMatch(html,/Wholesale Products|Partner wholesale/i);
 }
 const rules=fs.readFileSync(path.join(root,"firestore.rules.v11.1-stability"),"utf8");
 assert.match(rules,/match \/productOperations\/\{productId\} \{ allow read, create, update, delete: if isAdmin\(\); \}/);
 assert.match(rules,/match \/freshFulfilments\/\{orderId\} \{ allow read, create, update, delete: if isAdmin\(\); \}/);
});
