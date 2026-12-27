import admin from "firebase-admin";
import {isDeepStrictEqual} from "node:util";
import {splitProduct,PRIVATE_PRODUCT_FIELDS,PRIVATE_VARIANT_FIELDS} from "../js/catalogue-privacy.js";
const raw=process.env.FIREBASE_SERVICE_ACCOUNT;
if(!raw)throw new Error("Existing Firebase service account not available.");
const credential=JSON.parse(raw);
if(credential.project_id!=="biserry-groceries-os")throw new Error("Firebase project mismatch.");
admin.initializeApp({credential:admin.credential.cert(credential),projectId:credential.project_id});
const db=admin.firestore(),F=admin.firestore.FieldValue;
const apply=process.env.APPLY_COLLECTION_PRIVACY==="true";
const MAX=2500;
const snap=await db.collection("products").limit(MAX+1).get();
if(snap.size>MAX)throw new Error("Catalogue exceeds bounded migration scope; review first.");
const counts={mode:apply?"apply":"preview",total:snap.size,active:0,activeGroceries:0,activeFresh:0,needsUpdate:0,privateRecords:0,skuAliases:0,variantAliases:0,applied:0,unchanged:0,pendingImports:0};
const commercial=p=>({name:p.name,category:p.category,price:p.price,stock:p.stock,isActive:p.isActive,hasVariants:p.hasVariants,variants:(p.variants||[]).map(v=>({id:v.id,name:v.name,price:v.price,stock:v.stock,isActive:v.isActive}))});
function plan(p){
 const {publicData,privateData}=splitProduct(p);
 if(!isDeepStrictEqual(commercial(p),commercial(publicData)))throw new Error("Unexpected commercial change.");
 const patch={};
 for(const [k,v] of Object.entries(publicData))if(!isDeepStrictEqual(v,p[k]))patch[k]=v;
 for(const k of PRIVATE_PRODUCT_FIELDS)if(Object.hasOwn(p,k))patch[k]=F.delete();
 if(PRIVATE_PRODUCT_FIELDS.some(k=>Object.hasOwn(publicData,k)))throw new Error("Private product property remains.");
 if((publicData.variants||[]).some(v=>PRIVATE_VARIANT_FIELDS.some(k=>Object.hasOwn(v,k))))throw new Error("Private variant property remains.");
 return {publicData,privateData,patch};
}
const initial=[];
for(const row of snap.docs){
 const p=row.data(),next=plan(p);
 if(p.isActive===true){counts.active++;counts[next.publicData.storefrontSection==="fresh"?"activeFresh":"activeGroceries"]++}
 if(Object.keys(next.patch).length)counts.needsUpdate++;
 if(Object.keys(next.privateData).length)counts.privateRecords++;
 if(next.privateData.legacySku)counts.skuAliases++;
 counts.variantAliases+=Object.values(next.privateData.variantMetadata||{}).filter(v=>v.legacySku).length;
 if(Object.keys(next.patch).length)initial.push(row.ref);
}
const pending=await db.collection("supplierImports").where("status","==","pending").limit(50).get();counts.pendingImports=pending.size;
if(apply&&counts.pendingImports)throw new Error("Pending legacy supplier imports exist; complete or review them before migrating.");
if(apply){
 for(let i=0;i<initial.length;i+=12){
  await Promise.all(initial.slice(i,i+12).map(async ref=>{
    const did=await db.runTransaction(async tx=>{
      const row=await tx.get(ref);if(!row.exists)return false;
      const p=row.data(),{patch,privateData}=plan(p);
      if(!Object.keys(patch).length)return false;
      if(Object.keys(privateData).length){
        const privateRef=db.collection("productOperations").doc(row.id);
        tx.set(privateRef,{...privateData,migratedAt:F.serverTimestamp()},{merge:true});
      }
      tx.update(ref,patch);return true;
    });
    if(did)counts.applied++;else counts.unchanged++;
  }));
 }
 const after=await db.collection("products").limit(MAX+1).get();
 if(after.size!==snap.size)throw new Error("Catalogue count changed during migration; verify concurrent updates.");
 const still=after.docs.filter(d=>Object.keys(plan(d.data()).patch).length);
 if(still.length)throw new Error("Unmigrated product records remain: "+still.length);
 const afterActive=after.docs.filter(d=>d.get("isActive")===true).length;
 if(afterActive!==counts.active)throw new Error("Active count changed during migration.");
}
console.log(JSON.stringify(counts));
