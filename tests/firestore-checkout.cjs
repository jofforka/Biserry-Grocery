const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const dep=process.env.FIRESTORE_TEST_DEPS||"";
const {initializeTestEnvironment,assertSucceeds,assertFails}=require(dep?path.join(dep,"@firebase/rules-unit-testing"):"@firebase/rules-unit-testing");
const {doc,getDoc,setDoc,updateDoc,writeBatch,serverTimestamp,Timestamp}=require(dep?path.join(dep,"firebase","firestore"):"firebase/firestore");
(async()=>{
 const env=await initializeTestEnvironment({projectId:"demo-biserry-checkout",firestore:{rules:fs.readFileSync(path.join(__dirname,"..","firestore.rules.v11.1-stability"),"utf8")}});
 const guest=env.unauthenticatedContext().firestore(),buyer=env.authenticatedContext("fictional-buyer").firestore(),other=env.authenticatedContext("other").firestore(),admin=env.authenticatedContext("mFmTWqhWOxfxE9G0yHDuzZrmKy13").firestore();
 const zone={zone:"Fixture Zone",isActive:true,fee:2000,commissionPercent:20,biserryCommission:400,riderEarning:1600,coldChainAvailable:false};
 const tracking={orderStatus:"Pending",paymentStatus:"Unpaid",paymentReady:false,coldChainRequired:false,deliveryReleaseStatus:"Locked",dispatchStatus:"Not Requested",fulfillment:"Delivery",total:3000,deliveryZoneId:"zone",deliveryZone:"Fixture Zone",deliveryFee:2000,commissionPercent:20,biserryCommission:400,riderEarning:1600,createdAt:0,updatedAt:0};
 const order={...tracking,customerUid:"fictional-buyer",customerName:"Fictional",customerPhone:"0000",deliveryAddress:"Private address",paymentMethod:"Bank Transfer",productTotal:1000,items:[],orderNote:"Private preference",fulfilmentPreferences:{timingMode:"scheduled",requestedDate:"2027-01-01",requestedWindow:"morning",substitutionPreference:"contact"}};
 function pair(db,id,o,t){const b=writeBatch(db);b.set(doc(db,"orders",id),o);b.set(doc(db,"orderTracking",id),t);return b.commit();}
 try{
  await env.withSecurityRulesDisabled(async context=>{const db=context.firestore();await setDoc(doc(db,"delivery_zones","zone"),zone);await setDoc(doc(db,"dispatchers","rider"),{isPublic:true,isApproved:true,isActive:true,isAvailable:true});});
  await assertSucceeds(pair(buyer,"valid",order,tracking));
  await assertFails(setDoc(doc(buyer,"orders","orphan"),order));
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),"orderTracking","oldMirror"),tracking));
  await assertFails(setDoc(doc(buyer,"orders","oldMirror"),order));
  const snap=await assertSucceeds(getDoc(doc(guest,"orderTracking","valid")));assert.equal(snap.data().paymentReady,false);assert.equal(snap.data().customerName,undefined);
  await assertFails(getDoc(doc(guest,"orders","valid")));
  await assertFails(updateDoc(doc(buyer,"orders","valid"),{paymentReady:true}));
  await assertFails(updateDoc(doc(buyer,"orderTracking","valid"),{paymentReady:true}));
  await assertFails(pair(buyer,"badTotal",order,{...tracking,total:1}));
  assert.equal((await assertSucceeds(getDoc(doc(guest,"orderTracking","badTotal")))).exists(),false);
  await assertFails(pair(other,"wrongOwner",order,tracking));
  await assertFails(pair(buyer,"unlocked",{...order,paymentReady:true},{...tracking,paymentReady:true}));
  await assertFails(pair(buyer,"frozenZone",{...order,coldChainRequired:true},{...tracking,coldChainRequired:true}));
  await assertFails(pair(buyer,"privateLeak",order,{...tracking,deliveryAddress:"Private"}));
  await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),"delivery_zones","zone"),{coldChainAvailable:true}));
  await assertSucceeds(pair(buyer,"frozenOk",{...order,coldChainRequired:true},{...tracking,coldChainRequired:true}));
  await assertSucceeds(updateDoc(doc(admin,"orders","frozenOk"),{paymentReady:true}));
  const dispatch={orderId:"frozenOk",customerUid:"fictional-buyer",dispatcherId:"rider",dispatcherName:"Fixture Rider",status:"Offered",zoneId:"zone",zoneName:"Fixture Zone",deliveryFee:2000,commissionPercent:20,biserryCommission:400,riderEarning:1600,paymentStatus:"Unpaid",deliveryReleaseStatus:"Locked",earningStatus:"Pending",settlementStatus:"Pending",createdAt:0,updatedAt:0};
  await assertFails(setDoc(doc(buyer,"dispatchRequests","frozenOk"),dispatch));
  const proof={orderId:"valid",amount:3000,paymentReference:"fixture",receiptUrl:"",status:"Awaiting Verification",submittedAt:0,updatedAt:0};
  await assertFails(setDoc(doc(buyer,"paymentProofs","valid"),proof));
  await assertSucceeds(updateDoc(doc(admin,"orders","valid"),{paymentReady:true}));
  await assertSucceeds(updateDoc(doc(admin,"orderTracking","valid"),{paymentReady:true}));
  await assertSucceeds(setDoc(doc(buyer,"paymentProofs","valid"),proof));
  // Pre-existing legacy orders retain payment access and exact mirror recovery. Old-shaped new orders cannot bypass review.
  const legacyOrder={...order},legacyTracking={...tracking};for(const k of ["paymentReady","coldChainRequired","fulfilmentPreferences"]){delete legacyOrder[k];delete legacyTracking[k];}
  await assertFails(setDoc(doc(buyer,"orders","legacyNew"),legacyOrder));
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),"orders","legacy"),legacyOrder));
  await assertFails(setDoc(doc(other,"orderTracking","legacy"),legacyTracking));
  await assertSucceeds(setDoc(doc(buyer,"orderTracking","legacy"),legacyTracking));
  await assertSucceeds(setDoc(doc(buyer,"paymentProofs","legacy"),{...proof,orderId:"legacy"}));
  await assertSucceeds(pair(guest,"pickup",{...order,customerUid:null,fulfillment:"Pickup",dispatchStatus:"Not Required",deliveryZoneId:null,deliveryZone:"",deliveryFee:0,commissionPercent:0,biserryCommission:0,riderEarning:0,total:1000},{...tracking,fulfillment:"Pickup",dispatchStatus:"Not Required",deliveryZoneId:null,deliveryZone:"",deliveryFee:0,commissionPercent:0,biserryCommission:0,riderEarning:0,total:1000}));
  // New reservation metadata is exclusively trusted-server created; legacy order creation closes when immediate mode is enabled.
  await assertFails(pair(buyer,"forgedReservation",{...order,reservationState:"Held",stockDeducted:true},tracking));
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();await setDoc(doc(db,"app_config","checkout"),{mode:"immediate-v1"});
    const future=Timestamp.fromMillis(Date.now()+60*60*1000),past=Timestamp.fromMillis(Date.now()-60*1000);
    const make=expiry=>({...order,paymentReady:true,reservationState:"Held",reservationExpiresAt:expiry,stockDeducted:true,stockRestored:false});
    await setDoc(doc(db,"orders","reserved"),make(future));
    await setDoc(doc(db,"orders","expiredReservation"),make(past));
    await setDoc(doc(db,"checkoutReceipts","reserved"),{tokenHash:"synthetic"});
  });
  await assertFails(pair(buyer,"staleManual",order,tracking));
  await assertFails(getDoc(doc(buyer,"checkoutReceipts","reserved")));
  await assertFails(setDoc(doc(buyer,"checkoutReservations","forged"),{orderId:"forged"}));
  await assertFails(setDoc(doc(buyer,"paymentProofs","reserved"),{...proof,orderId:"reserved"}));
  await assertSucceeds(setDoc(doc(buyer,"paymentProofs","reserved"),{...proof,orderId:"reserved",submittedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
  await assertFails(setDoc(doc(buyer,"paymentProofs","expiredReservation"),{...proof,orderId:"expiredReservation",submittedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
  console.log("Checkout Firestore: atomic mirrored order, owner privacy, tamper denial, cold-chain zone denial, pre-confirmation payment gate, pre-existing legacy compatibility, guest pickup passed");
 }finally{await env.cleanup();}
})().catch(err=>{console.error(err);process.exit(1)});
