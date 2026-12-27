const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const dep=process.env.FIRESTORE_TEST_DEPS||"";
const {initializeTestEnvironment,assertSucceeds,assertFails}=require(dep?path.join(dep,"@firebase/rules-unit-testing"):"@firebase/rules-unit-testing");
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,query,where,writeBatch,serverTimestamp}=require(dep?path.join(dep,"firebase","firestore"):"firebase/firestore");
(async()=>{
 const env=await initializeTestEnvironment({projectId:"demo-biserry-partners",firestore:{rules:fs.readFileSync(path.join(__dirname,"..","firestore.rules.v11.1-stability"),"utf8")}});
 try{
  const anon=env.unauthenticatedContext().firestore(), buyer=env.authenticatedContext("synthetic-buyer").firestore(), admin=env.authenticatedContext("mFmTWqhWOxfxE9G0yHDuzZrmKy13").firestore();
  const id="fictional-vendor", rev="revision-0123456789", rev2="revision-9876543210", oid="fictional-product";
  const profile={name:"Fictional seller",domain:"example.com",mode:"referral",tracking:"query",trackingParameter:"ref",trackingCode:"BISERRY",commissionBps:1250,agreementRef:"Fictional approval",agreementConfirmed:true,attributionConfirmed:true,termsConfirmed:true,integrationNote:"",integrationState:"not-requested",state:"draft",revision:"",everPublished:false,updatedAt:serverTimestamp()};
  const privateRef=d=>doc(d,"partnerAccounts",id), directory=d=>doc(d,"partnerDirectory",id), privateOffer=d=>doc(d,"partnerAccounts",id,"offers",oid), publicOffer=(d,r)=>doc(d,"partnerDirectory",id,"revisions",r,"offers",oid), sale=(d,sid)=>doc(d,"partnerAccounts",id,"sales",sid);
  await assertSucceeds(setDoc(privateRef(admin),profile));
  for(const d of [anon,buyer]){
   await assertFails(getDoc(privateRef(d)));await assertFails(getDocs(collection(d,"partnerAccounts")));
   await assertFails(setDoc(privateRef(d),profile));
   await assertFails(getDoc(directory(d)));await assertFails(getDocs(collection(d,"partnerDirectory",id,"revisions",rev,"offers")));
  }
  const publicProfile={active:true,name:profile.name,domain:profile.domain,revision:rev,tracking:profile.tracking,referralCode:""};
  const enable=async(p,projection)=>{
   const b=writeBatch(admin);b.set(privateRef(admin),{...p,state:"active",revision:projection.revision,everPublished:true,updatedAt:serverTimestamp()});b.set(directory(admin),projection);return b.commit();
  };
  await assertFails(enable({...profile,agreementConfirmed:false},publicProfile));
  await assertFails(enable({...profile,mode:"integrated",integrationState:"pending-server-adapter"},publicProfile));
  await assertFails(enable(profile,{...publicProfile,commissionBps:1250}));
  await assertFails(setDoc(directory(admin),publicProfile)); // private not activated atomically
  await assertSucceeds(enable(profile,publicProfile));
  for(const patch of [{commissionBps:1},{agreementRef:"new"},{tracking:"manual"},{trackingCode:"NEW"},{trackingParameter:"affiliate"}])await assertFails(updateDoc(privateRef(admin),{...patch,updatedAt:serverTimestamp()}));
  const list=await assertSucceeds(getDocs(query(collection(anon,"partnerDirectory"),where("active","==",true))));
  assert.equal(list.size,1);assert.equal(list.docs[0].data().commissionBps,undefined);
  await assertFails(setDoc(directory(buyer),publicProfile));
  const offer={name:"Frozen sample",category:"Frozen food",description:"Fictional test product",path:"/item",checkoutUrl:"https://example.com/item?ref=BISERRY",reviewed:true,publishedRevision:"",updatedAt:serverTimestamp()};
  await assertSucceeds(setDoc(privateOffer(admin),offer));
  await assertFails(getDoc(privateOffer(anon)));await assertFails(getDocs(collection(buyer,"partnerAccounts",id,"offers")));
  const offered={name:offer.name,category:offer.category,description:offer.description,checkoutUrl:offer.checkoutUrl};
  const publish=async(draft,view,r=rev)=>{
   const b=writeBatch(admin);b.set(privateOffer(admin),{...draft,publishedRevision:r,updatedAt:serverTimestamp()});b.set(publicOffer(admin,r),view);return b.commit();
  };
  await assertFails(publish({...offer,reviewed:false},offered));
  await assertFails(publish({...offer,checkoutUrl:"https://example.com.evil.example/item"}, {...offered,checkoutUrl:"https://example.com.evil.example/item"}));
  await assertFails(publish(offer,{...offered,privateCost:4}));
  await assertSucceeds(publish(offer,offered));
  const products=await assertSucceeds(getDocs(collection(anon,"partnerDirectory",id,"revisions",rev,"offers")));
  assert.equal(products.size,1);assert.deepEqual(products.docs[0].data(),offered);
  await assertFails(setDoc(publicOffer(buyer,rev),offered));
  const ledger={externalOrderRef:"ORDER_1",grossKobo:2000000,eligibleKobo:1500000,commissionBps:1250,commissionKobo:187500,completedOn:"2025-01-01",reportRef:"fictional completed report",status:"earned",settlementRef:"",createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
  const key=d=>doc(d,"partnerSaleKeys",profile.domain,"orders","order_1");
  const recordSale=(d,l=ledger)=>{
   const b=writeBatch(d);b.set(sale(d,"order_1"),l);b.set(key(d),{partnerId:id,createdAt:serverTimestamp()});return b.commit();
  };
  await assertFails(recordSale(buyer));await assertFails(setDoc(sale(admin,"order_2"),ledger));await assertFails(setDoc(sale(admin,"order_1"),ledger));
  await assertFails(recordSale(admin,{...ledger,commissionKobo:1}));
  await assertFails(recordSale(admin,{...ledger,status:"settled"}));
  await assertSucceeds(recordSale(admin));
  await assertFails(recordSale(admin)); // immutable duplicate
  const p2="fictional-vendor-agreement-2", p2ref=doc(admin,"partnerAccounts",p2), p2dir=doc(admin,"partnerDirectory",p2);
  await assertSucceeds(setDoc(p2ref,{...profile,agreementRef:"Fictional second agreement",commissionBps:800,updatedAt:serverTimestamp()}));
  const second=writeBatch(admin);second.update(p2ref,{state:"active",revision:rev,everPublished:true,updatedAt:serverTimestamp()});second.set(p2dir,publicProfile);await assertSucceeds(second.commit());
  const duplicate=writeBatch(admin);duplicate.set(doc(admin,"partnerAccounts",p2,"sales","order_1"),{...ledger,commissionBps:800,commissionKobo:120000});duplicate.set(key(admin),{partnerId:p2,createdAt:serverTimestamp()});await assertFails(duplicate.commit());
  const pause2=writeBatch(admin);pause2.update(p2ref,{state:"paused",revision:"",updatedAt:serverTimestamp()});pause2.delete(p2dir);await assertSucceeds(pause2.commit());
  await assertFails(getDoc(key(anon)));await assertFails(getDoc(key(buyer)));await assertFails(deleteDoc(key(admin)));
  for(const d of [anon,buyer]){await assertFails(getDoc(sale(d,"order_1")));await assertFails(getDocs(collection(d,"partnerAccounts",id,"sales")))}
  await assertFails(updateDoc(sale(admin,"order_1"),{commissionKobo:999999,updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(sale(admin,"order_1"),{status:"settled",settlementRef:"",updatedAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(sale(admin,"order_1"),{status:"settled",settlementRef:"synthetic-receipt",updatedAt:serverTimestamp()}));
  await assertSucceeds(updateDoc(sale(admin,"order_1"),{status:"reversed",settlementRef:"synthetic-return",updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(sale(admin,"order_1"),{status:"earned",settlementRef:"no",updatedAt:serverTimestamp()}));
  await assertFails(deleteDoc(sale(admin,"order_1")));
  const pause=writeBatch(admin);pause.update(privateRef(admin),{state:"paused",revision:"",updatedAt:serverTimestamp()});pause.delete(directory(admin));await assertSucceeds(pause.commit());
  await assertFails(getDoc(publicOffer(anon,rev)));
  assert.equal((await assertSucceeds(getDocs(query(collection(anon,"partnerDirectory"),where("active","==",true))))).size,0);
  await assertSucceeds(enable(profile,{...publicProfile,revision:rev2}));
  await assertFails(getDoc(publicOffer(anon,rev)));assert.equal((await assertSucceeds(getDocs(collection(anon,"partnerDirectory",id,"revisions",rev2,"offers")))).size,0);
  await assertSucceeds(publish(offer,offered,rev2));assert.equal((await assertSucceeds(getDoc(publicOffer(anon,rev2)))).data().name,offer.name);
  console.log("Firestore partner marketplace: draft privacy, approval, whitelist, attribution URL, commission integrity, atomic pause and revision isolation passed.");
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
