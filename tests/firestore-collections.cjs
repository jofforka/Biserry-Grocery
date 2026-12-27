const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const dep=process.env.FIRESTORE_TEST_DEPS||"";
const {initializeTestEnvironment,assertSucceeds,assertFails}=require(dep?path.join(dep,"@firebase/rules-unit-testing"):"@firebase/rules-unit-testing");
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,query,where}=require(dep?path.join(dep,"firebase","firestore"):"firebase/firestore");
(async()=>{
const env=await initializeTestEnvironment({projectId:"demo-biserry-collections",firestore:{rules:fs.readFileSync(path.join(__dirname,"..","firestore.rules.v11.1-stability"),"utf8")}});
try{
 const anonymous=env.unauthenticatedContext().firestore();
 const buyer=env.authenticatedContext("fictional-buyer").firestore();
 const admin=env.authenticatedContext("mFmTWqhWOxfxE9G0yHDuzZrmKy13").firestore();
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore();
  await setDoc(doc(db,"products","f1"),{name:"Chicken",storefrontSection:"fresh",isActive:true,price:6000,stock:5});
  await setDoc(doc(db,"products","draft"),{name:"Draft",storefrontSection:"fresh",isActive:false,price:0,stock:0});
  await setDoc(doc(db,"productOperations","f1"),{supplier:"Private supplier",costPrice:4000});
  await setDoc(doc(db,"freshFulfilments","o1"),{status:"Partner confirmed"});
  await setDoc(doc(db,"catalogueRefreshes","r1"),{section:"fresh",markupPct:20});
 });
 const publicSnap=await assertSucceeds(getDocs(query(collection(anonymous,"products"),where("isActive","==",true),where("storefrontSection","==","fresh"))));
 assert.equal(publicSnap.size,1);assert.equal(publicSnap.docs[0].get("price"),6000);
 assert.equal(publicSnap.docs[0].get("supplier"),undefined);
 for(const db of [anonymous,buyer])for(const c of ["productOperations","freshFulfilments","catalogueRefreshes"]){
  const id=c==="productOperations"?"f1":c==="freshFulfilments"?"o1":"r1";
  await assertFails(getDoc(doc(db,c,id)));await assertFails(getDocs(collection(db,c)));await assertFails(setDoc(doc(db,c,id),{costPrice:1}));
 }
 await assertFails(getDoc(doc(anonymous,"products","draft")));
 await assertSucceeds(getDoc(doc(admin,"productOperations","f1")));
 await assertSucceeds(updateDoc(doc(admin,"productOperations","f1"),{costPrice:4500}));
 await assertSucceeds(updateDoc(doc(admin,"products","f1"),{price:7000}));
 await assertFails(updateDoc(doc(admin,"products","draft"),{isActive:true}));
 await assertSucceeds(updateDoc(doc(admin,"products","draft"),{isActive:true,availabilityMode:"enquiry",catalogueRevision:"review-1"}));
 await assertSucceeds(updateDoc(doc(admin,"products","draft"),{isActive:false}));
 await assertFails(updateDoc(doc(admin,"products","draft"),{isActive:true}));
 await assertSucceeds(updateDoc(doc(admin,"products","draft"),{isActive:true,availabilityMode:"confirmed",catalogueRevision:"review-2"}));
 await assertFails(updateDoc(doc(admin,"products","f1"),{supplier:"Private supplier"}));
 await assertFails(setDoc(doc(admin,"products","bad"),{isActive:true,costPrice:4000}));
 await assertSucceeds(setDoc(doc(admin,"freshFulfilments","o2"),{status:"Availability requested"}));
 await assertSucceeds(setDoc(doc(admin,"catalogueRefreshes","r2"),{section:"fresh",markupPct:10}));
 await assertFails(updateDoc(doc(admin,"catalogueRefreshes","r1"),{markupPct:0}));
 console.log("Firestore emulator: active collection read, private supplier and handoff denial, authorized updates, private-field publication rejection passed.");
}finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
