const test=require("node:test"),assert=require("node:assert/strict");
const {REQUIRED_OPERATIONS,validateCatalogueDraft,prepareAuthorizedHandoff}=require("../functions/partner-adapter.cjs");
const c={id:"fictional-vendor",mode:"integrated",agreementConfirmed:true,termsConfirmed:true,integrationReviewConfirmed:true,agreementRef:"Test agreement"};
test("integrated provider snapshot prepares private drafts only and rejects duplicates / missing confirmation",()=>{
 const i={sku:"ITEM",packId:"PACK",name:"Fictional grocery",retailKobo:100000,quantity:2};
 const snapshot={currency:"NGN",version:"v1",items:[i]};
 const result=validateCatalogueDraft(c,snapshot);
 assert.equal(result.publicationAllowed,false);assert.equal(result.products[0].state,"private-review");
 assert.throws(()=>validateCatalogueDraft({...c,integrationReviewConfirmed:false},snapshot));
 assert.throws(()=>validateCatalogueDraft(c,{...snapshot,items:[i,i]}));
 assert.throws(()=>validateCatalogueDraft(c,{...snapshot,items:[{...i,retailKobo:0}]}));
});
test("partner handoff plan needs payment, consent, release and confirmed stock and stays offline",()=>{
 const line={partnerId:c.id,providerSku:"ITEM",packId:"PACK",stockConfirmed:true,quantity:1,confirmedQuantity:1,confirmedRetailKobo:100000};
 const order={orderId:"ORDER",paymentStatus:"Paid",fulfilmentAuthorization:true,partnerCustomerConsent:true,authorizationRef:"synthetic release",lines:[line],customerName:"do not copy",customerPhone:"not copied"};
 const result=prepareAuthorizedHandoff(c,order);
 assert.equal(result.networkEnabled,false);assert.equal(result.idempotencyKey,prepareAuthorizedHandoff(c,order).idempotencyKey);
 assert.doesNotMatch(JSON.stringify(result),/customerName|customerPhone|do not copy|not copied/);
 for(const patch of [{paymentStatus:"Unpaid"},{partnerCustomerConsent:false},{fulfilmentAuthorization:false},{lines:[{...line,quantity:2}]}])assert.throws(()=>prepareAuthorizedHandoff(c,{...order,...patch}));
 assert.deepEqual(REQUIRED_OPERATIONS,["fetchCatalogue","confirmOffer","submitOrder","fetchOrderStatus","fetchCompletedSales"]);
});
