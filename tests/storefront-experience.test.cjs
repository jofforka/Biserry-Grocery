const {test}=require('node:test');
const assert=require('node:assert/strict');
const tools=import('../js/catalogue-sections.js');
const base={id:'fresh-chicken',sku:'BIS-CHICKEN',name:'Fresh Chicken',brand:'',packSize:'',category:'fresh',storefrontSection:'fresh',isActive:true,hasVariants:true,stock:20,price:5000,catalogueRevision:'approved',availabilityMode:'confirmed',variants:[{id:'one',name:'1 kg',price:5000,stock:10,availabilityMode:'confirmed'},{id:'two',name:'2 kg',price:10000,stock:10,availabilityMode:'confirmed'}]};
test('presentation groups only exact equal public SKU offers without altering document or variant IDs',async()=>{
  const {uniqueDisplayProducts}=await tools;
  const alias={...base,id:'AX9Vj3q',imageUrl:'assets/fresh-food/chicken.webp',variants:base.variants.map(v=>({...v,id:v.id+'-alias'}))};
  const originals=[alias,base];
  const frozenInput=JSON.stringify(originals);
  const picked=uniqueDisplayProducts(originals);
  assert.deepEqual(picked,[base]);
  assert.equal(JSON.stringify(originals),frozenInput);
  for(const differing of [{sku:'OTHER'},{brand:'Other brand'},{stock:21},{packSize:'Different pack'},{catalogueRevision:'next'},{stockValidUntil:'2027-01-01'},{price:6000},{variants:[{...base.variants[0],price:5500},base.variants[1]]},{variants:[{...base.variants[0],stock:11},base.variants[1]]},{variants:[base.variants[0]]}]){
    assert.equal(uniqueDisplayProducts([base,{...base,...differing,id:'other'}]).length,2);
  }
  assert.equal(uniqueDisplayProducts([{...base,sku:''},{...base,id:'other',sku:''}]).length,2);
});
test('frozen department uses explicit category or name, not inferred poultry/fish',async()=>{
  const {isFrozenProduct}=await tools;
  assert.equal(isFrozenProduct(base),false);
  assert.equal(isFrozenProduct({name:'Chicken carton 10kg',category:'fresh'}),false);
  for(const p of [{name:'Frozen croaker',category:'fresh'},{name:'Goat',category:'frozen'},{name:'Fish',category:'cold room'}])assert.equal(isFrozenProduct(p),true);
});
test('only an approved exact variant with valid snapshot can be added; legacy, enquiry, preorder and stale stock cannot',async()=>{
  const {productAvailability}=await tools;
  const v=base.variants[0];
  assert.equal(productAvailability(base,v).kind,'confirmed');
  assert.equal(productAvailability(base,null).kind,'enquiry');
  assert.equal(productAvailability({...base,catalogueRevision:null},v).kind,'enquiry');
  assert.match(productAvailability({...base,catalogueRevision:null},v).label,/Reference price/);
  assert.equal(productAvailability(base,{...v,availabilityMode:'enquiry'}).kind,'enquiry');
  assert.equal(productAvailability(base,{...v,availabilityMode:'preorder'}).kind,'preorder');
  assert.equal(productAvailability({...base,name:'Asa cutlets - preorder'},v).kind,'preorder');
  assert.equal(productAvailability(base,{...v,price:0}).kind,'unpriced');
  assert.equal(productAvailability(base,{...v,stock:0}).kind,'unavailable');
  assert.equal(productAvailability(base,{...v,availabilityMode:'unavailable'}).kind,'unavailable');
  const expiry={...base,stockValidUntil:'2027-01-15'};
  assert.equal(productAvailability(expiry,v,new Date('2027-01-15T22:59:59Z')).kind,'confirmed');
  assert.match(productAvailability(expiry,v,new Date('2027-01-15T23:00:00Z')).label,/Stock check due/);
  assert.equal(productAvailability({...expiry,stockValidUntil:'2027-02-30'},v).kind,'enquiry');
});
test('unit prices are calculated only for explicitly stated exact metric quantities',async()=>{
 const {comparisonUnitPrice}=await tools;
 assert.deepEqual(comparisonUnitPrice(62000,'Carton (10 kg)'),{amount:6200,unit:'kg'});
 assert.deepEqual(comparisonUnitPrice(3000,'300 g'),{amount:10000,unit:'kg'});
 assert.deepEqual(comparisonUnitPrice(6000,'500 ml'),{amount:12000,unit:'L'});
 for(const pack of ['Half carton','12-15 kg','Carton (10-11 kg)','10 pieces','2.5 kg live weight','Travel Pack 1 (3.5 kg approx)',''])assert.equal(comparisonUnitPrice(62000,pack),null);
});

test('legacy product photo fallback is exact SKU/name matched, never guessed for new inventory',async()=>{
 const {verifiedLegacyProductPhoto}=await import('../js/catalogue-product-photos.js');
 assert.equal(verifiedLegacyProductPhoto({name:'Chicken Cut - Broiler',sku:'BIS-CHICKEN-CUT-BROILER-2026'}),'assets/fresh-food/chicken-cut-broiler.webp');
 assert.equal(verifiedLegacyProductPhoto({name:'Chicken Cut - Broiler',sku:'BIS-CHICKEN-CUT-BROILER-2026',catalogueRevision:'today'}),'');
 assert.equal(verifiedLegacyProductPhoto({name:'Turkey',sku:'BIS-CHICKEN-CUT-BROILER-2026'}),'');
 assert.equal(verifiedLegacyProductPhoto({name:'New Food',sku:'BIS-NEW-FOOD-2026'}),'');
});
test("ordinary legacy listing can enter an unpaid order request, never marked approved stock",async()=>{
 const {shoppingAvailability,productAvailability,canRequestOrder}=await tools;
 const p={isActive:true,name:"Milk",stock:4,price:550};
 assert.equal(productAvailability(p,null).kind,"enquiry");
 assert.equal(shoppingAvailability(p,null).kind,"request");
 assert.equal(canRequestOrder(shoppingAvailability(p,null)),true);
 assert.equal(canRequestOrder(shoppingAvailability({...p,availabilityMode:"enquiry"},null)),false);
 assert.equal(canRequestOrder(shoppingAvailability({...p,name:"Milk preorder"},null)),false);
 assert.equal(canRequestOrder(shoppingAvailability({...p,stockValidUntil:"2000-01-01"},null)),false);
 assert.equal(canRequestOrder(shoppingAvailability({...p,stock:0},null)),false);
});
