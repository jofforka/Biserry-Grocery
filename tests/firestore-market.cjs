const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),dep=process.env.FIRESTORE_TEST_DEPS||"";
const {initializeTestEnvironment,assertSucceeds,assertFails}=require(dep?path.join(dep,"@firebase/rules-unit-testing"):"@firebase/rules-unit-testing");
const {doc,collection,getDoc,getDocs,setDoc,updateDoc,query,where,serverTimestamp,Timestamp}=require(dep?path.join(dep,"firebase","firestore"):"firebase/firestore");
(async()=>{
 const env=await initializeTestEnvironment({projectId:"demo-biserry-collections",firestore:{rules:fs.readFileSync(path.join(__dirname,"..","firestore.rules.v11.1-stability"),"utf8")}});
 try{
 const guest=env.unauthenticatedContext().firestore(),owner=env.authenticatedContext("quote-owner").firestore(),other=env.authenticatedContext("another-customer").firestore(),admin=env.authenticatedContext("mFmTWqhWOxfxE9G0yHDuzZrmKy13").firestore();
 const request={customerName:"Fictional buyer",customerPhone:"08000000000",deliveryAddress:"Fictional address",shoppingList:"2 packs rice",budgetRange:"",preferredDeliveryDate:"",notes:"",status:"New",createdAt:serverTimestamp(),customerUid:"quote-owner",version:2,requestKind:"business",requestLines:[{name:"Rice",unit:"5 kg pack",quantity:2}],fulfillment:"Delivery",frequency:"Weekly",organisation:"Fictional company"};
 const ref=(db,id)=>doc(db,"farmers_market_requests",id);const id="market-private-demo";
 await assertSucceeds(setDoc(ref(owner,id),request));await assertSucceeds(setDoc(ref(guest,"market-guest-demo"),{...request,customerUid:null}));
 await assertFails(setDoc(ref(other,"fake-uid"),request));await assertFails(setDoc(ref(guest,"guest-with-account"),request));
 await assertFails(setDoc(ref(owner,"fake-accepted"),{...request,status:"Confirmed"}));
 await assertFails(setDoc(ref(owner,"fake-quote"),{...request,quoteTotal:1}));
 await env.withSecurityRulesDisabled(async ctx=>setDoc(ref(ctx.firestore(),"legacy-admin"),{customerUid:"quote-owner",notes:"private sourcing notes"}));
 await assertFails(getDoc(ref(owner,"legacy-admin")));await assertFails(updateDoc(ref(admin,"legacy-admin"),{version:2}));
 await assertFails(getDoc(ref(guest,id)));await assertFails(getDoc(ref(other,id)));await assertFails(getDoc(ref(owner,"market-guest-demo")));await assertSucceeds(getDoc(ref(owner,id)));
 const ownRows=await assertSucceeds(getDocs(query(collection(owner,"farmers_market_requests"),where("customerUid","==","quote-owner"),where("version","==",2))));assert.equal(ownRows.size,1);
 await assertFails(getDocs(collection(owner,"farmers_market_requests")));await assertSucceeds(getDoc(ref(admin,id)));
 const quote={status:"Quoted",quoteResponse:"Pending",quoteId:"approved-quote-v1",quoteExpiresAt:Timestamp.fromMillis(Date.now()+3600000),quoteTotal:8500,quoteLines:[{name:"Rice",unit:"5 kg pack",quantity:2,unitPrice:4000,lineTotal:8000}]};
 await assertFails(updateDoc(ref(admin,id),{supplierCost:4000}));
 await assertSucceeds(updateDoc(ref(admin,id),quote));const response={quoteResponse:"Accepted",respondedQuoteId:quote.quoteId,quoteRespondedAt:serverTimestamp()};
 await assertFails(updateDoc(ref(other,id),response));await assertFails(updateDoc(ref(owner,id),{...response,quoteTotal:1}));await assertFails(updateDoc(ref(owner,id),{...response,respondedQuoteId:"obsolete"}));
 await assertSucceeds(updateDoc(ref(owner,id),response));await assertFails(updateDoc(ref(owner,id),{...response,quoteResponse:"Declined"}));await assertFails(updateDoc(ref(owner,id),{status:"Delivered"}));
 await assertSucceeds(updateDoc(ref(admin,id),{...quote,quoteExpiresAt:Timestamp.fromMillis(Date.now()-1000)}));await assertFails(updateDoc(ref(owner,id),response));
 console.log("Market request privacy, quote ownership, amount immutability, exact/current response and expired quote denial passed.");
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exit(1)});
