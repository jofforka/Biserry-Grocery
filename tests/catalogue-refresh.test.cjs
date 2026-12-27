const {test}=require('node:test');
const assert=require('node:assert/strict');
const api=import('../js/catalogue-refresh-policy.js');
const existing=[
 {id:"g1",name:"Biscuit",sku:"BIS-BISCUIT",category:"grains",price:480,stock:9,isActive:true,storefrontSection:"groceries"},
 {id:"g2",name:"Milo",sku:"BIS-MILO",category:"drinks",price:2500,stock:10,isActive:true,storefrontSection:"groceries"},
 {id:"g3",name:"Peak Milk",sku:"BIS-MILK",category:"drinks",price:450,stock:0,isActive:false,storefrontSection:"groceries"},
 {id:"f1",name:"Chicken",sku:"BIS-CHICKEN",category:"fresh",price:5000,stock:8,isActive:true,storefrontSection:"fresh",hasVariants:true,variants:[{id:"a",name:"1 kg",sku:"BIS-1KG",price:5000,stock:4,isActive:true},{id:"b",name:"2 kg",sku:"BIS-2KG",price:9000,stock:4,isActive:true}]}
];
test("complete grocery list activates exact products, applies markup and retires missing grocery only",async()=>{
 const {parseSupplierList,planCatalogueRefresh,calculateRetail}=await api;
 assert.equal(calculateRetail(500,10),550);
 const rows=parseSupplierList("Product Name,Wholesale Price,Quantity,Retail Price\nBiscuit,500,24,\nPeak Milk,450,,550\n");
 const plan=planCatalogueRefresh(existing,rows,{section:"groceries",markupPct:10,roundingStep:1,supplier:"Private operator label"});
 assert.deepEqual(plan.errors,[]);
 assert.equal(plan.activeBefore,2);assert.equal(plan.published,2);
 assert.deepEqual(plan.retire.map(x=>x.id),["g2"]);
 assert.deepEqual(plan.updates.map(x=>x.id),["g1","g3"]);
 assert.equal(plan.updates[0].patch.price,550);assert.equal(plan.updates[0].patch.stock,24);
 assert.equal(plan.updates[0].privateData.costPrice,500);
 assert.equal(plan.updates[1].patch.isActive,true);assert.equal(plan.updates[1].patch.price,550);assert.equal(plan.updates[1].patch.stock,0);assert.equal(plan.updates[1].patch.availabilityMode,"enquiry");
 assert.doesNotMatch(JSON.stringify(plan.updates.map(x=>x.patch)),/costPrice|supplier|markupPct/);
 assert.ok(!plan.updates.some(x=>x.id==="f1"));
});
test("fresh list changes only listed variant, preserving stable IDs and retiring the missing option",async()=>{
 const {parseSupplierList,planCatalogueRefresh}=await api;
 const rows=parseSupplierList("name,option,wholesaleCost,quantity\nChicken,1 kg,4000,6\n");
 const plan=planCatalogueRefresh(existing,rows,{section:"fresh",markupPct:25});
 assert.deepEqual(plan.errors,[]);
 assert.equal(plan.published,1);
 const patch=plan.updates[0].patch;
 assert.equal(patch.variants[0].id,"a");assert.equal(patch.variants[0].price,5000);assert.equal(patch.variants[0].stock,6);
 assert.equal(patch.variants[1].isActive,false);assert.equal(patch.variants[1].id,"b");assert.equal(patch.price,5000);
 assert.equal(plan.updates[0].privateData.variantMetadata.a.costPrice,4000);
});
test("uncertain or incomplete list blocks the entire refresh",async()=>{
 const {parseSupplierList,planCatalogueRefresh}=await api;
 const options={section:"groceries",markupPct:10};
 for(const csv of ["name,wholesaleCost\nBiscit,500","name,wholesaleCost\nBiscuit,0","name,wholesaleCost\nBiscuit,","name,wholesaleCost\nBiscuit,500\nBiscuit,500","name,wholesaleCost,quantity\nBiscuit,500,0","name,wholesaleCost,sellingPrice\nBiscuit,500,400"]){
  const plan=planCatalogueRefresh(existing,parseSupplierList(csv),options);assert.ok(plan.errors.length,csv);assert.equal(plan.updates,undefined);
 }
 const duplicates=[...existing,{...existing[0],id:"dup"}];
 assert.match(planCatalogueRefresh(duplicates,parseSupplierList("name,wholesaleCost\nBiscuit,500"),options).errors[0],/Multiple/);
 assert.throws(()=>planCatalogueRefresh(existing,parseSupplierList("name,wholesaleCost\nBiscuit,500"),{section:"groceries",markupPct:""}),/approved markup/);
});
test("only explicitly confirmed new item can be added; preserves honest uncertainty",async()=>{
 const {parseSupplierList,planCatalogueRefresh}=await api;
 const plan=planCatalogueRefresh(existing,parseSupplierList("name,category,wholesaleCost,createNew,quantity\nNew Brand Cereal,grains,1000,Yes,4"),{section:"groceries",markupPct:15});
 assert.deepEqual(plan.errors,[]);assert.equal(plan.newItems.length,1);
 assert.equal(plan.newItems[0].publicData.name,"New Brand Cereal");assert.equal(plan.newItems[0].publicData.price,1150);assert.equal(plan.newItems[0].publicData.stock,4);assert.equal(plan.newItems[0].publicData.imageUrl,"assets/logo.png");
 assert.equal(plan.retire.length,2);
 const invalid=planCatalogueRefresh(existing,parseSupplierList("name,category,wholesaleCost,createNew\nChicken,grains,1000,Yes"),{section:"groceries",markupPct:15});
 assert.match(invalid.errors[0],/already exists/);
});
test("CSV and tab-separated lists are supported, not guessed from documents",async()=>{
 const {parseSupplierList}=await api;
 assert.equal(parseSupplierList("Item\tSupplier Cost\tQty\nBiscuit\t₦500\t5")[0].cost,"₦500");
 assert.equal(parseSupplierList('name,wholesalePrice\n"Rice, 5 kg",5000')[0].name,"Rice, 5 kg");
 assert.throws(()=>parseSupplierList("name,description,price\nBiscuit,unknown,500"),/one column/);
});

test("legacy activation controls cannot bypass the reviewed full-list workflow",()=>{
 const fs=require('node:fs');const path=require('node:path');
 const root=path.resolve(__dirname,'..');
 const admin=fs.readFileSync(path.join(root,'js/admin-products.js'),'utf8');
 const rules=fs.readFileSync(path.join(root,'firestore.rules.v11.1-stability'),'utf8');
 assert.match(admin,/Activate products through the complete Catalogue Refresh price list/);
 assert.match(rules,/reviewedCatalogueActivation\(\)/);
 assert.match(rules,/catalogueRevision != resource.data.get/);
});

test("unique master catalogue match is added only when present on the approved list",async()=>{
 const {parseSupplierList,planCatalogueRefresh,masterCandidates}=await api;
 const masterIndex=[{n:"Milo Food Drink Sachet 400 g",c:"drinks",k:"BSV-MILO-400-G"},{n:"Plain Rice 5 kg",c:"grains",k:"BSV-RICE-5-KG"},{n:"Frozen Chicken 1 kg",c:"fresh",k:"BS-FREEZE"}];
 assert.equal(masterCandidates(masterIndex,"groceries",existing).length,2);
 const rows=parseSupplierList("name,wholesaleCost,quantity,sku\nMilo Food Drink Sachet 400 g,500,7,PRIVATE-SOURCE-REF");
 const plan=planCatalogueRefresh(existing,rows,{section:"groceries",markupPct:10,masterIndex});
 assert.deepEqual(plan.errors,[]);
 assert.equal(plan.newItems.length,1);
 assert.equal(plan.matched[0].kind,"Master catalogue match");
 assert.equal(plan.newItems[0].publicData.sku,"BSV-MILO-400-G");
 assert.equal(plan.newItems[0].publicData.price,550);
 assert.equal(plan.newItems[0].privateData.supplierItemCode,"PRIVATE-SOURCE-REF");
 assert.ok(!plan.newItems.some(x=>x.publicData.name==="Plain Rice 5 kg"));
 assert.doesNotMatch(JSON.stringify(plan.newItems[0].publicData),/PRIVATE-SOURCE-REF|supplierItemCode|costPrice/);
});
test("an external item code can resolve a unique exact existing product name without exposing the code",async()=>{
 const {parseSupplierList,planCatalogueRefresh}=await api;
 const rows=parseSupplierList("name,sku,wholesaleCost,quantity\nBiscuit,PRIVATE-CODE,500,3");
 const plan=planCatalogueRefresh(existing,rows,{section:"groceries",markupPct:10});
 assert.deepEqual(plan.errors,[]);
 assert.equal(plan.updates[0].privateData.supplierItemCode,"PRIVATE-CODE");
 assert.equal(plan.updates[0].patch.sku,undefined);
});
test("explicit frozen preorder, dated snapshot and gross margin stay distinct from stock",async()=>{
 const {parseSupplierList,planCatalogueRefresh}=await api;
 const plan=planCatalogueRefresh(existing,parseSupplierList("name,option,category,wholesaleCost,available\nChicken,1 kg,frozen,500,Preorder"),{section:"fresh",markupPct:10,snapshotDate:"2026-12-26",validUntil:"2027-01-05",today:"2026-12-27"});
 assert.deepEqual(plan.errors,[]);assert.equal(plan.updates[0].patch.category,"frozen");
 assert.equal(plan.updates[0].patch.variants[0].availabilityMode,"preorder");
 assert.equal(plan.updates[0].patch.stock,0);assert.equal(plan.updates[0].patch.availabilityMode,"preorder");assert.equal(plan.updates[0].patch.stockValidUntil,"2027-01-05");assert.equal(plan.matched[0].grossMarginPct,9.09);
 assert.throws(()=>parseSupplierList("name,cost,marginPct\nChicken,500,10"),/Margin is not markup/);
 assert.throws(()=>planCatalogueRefresh(existing,parseSupplierList("name,option,wholesaleCost\nChicken,1 kg,500"),{section:"fresh",markupPct:10,snapshotDate:"2027-01-01",today:"2026-12-27"}),/not later/);
});
