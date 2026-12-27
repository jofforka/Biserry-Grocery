const {test,before}=require("node:test");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
let m,p;
before(async()=>{
 m=await import("data:text/javascript;base64,"+fs.readFileSync(path.join(__dirname,"../js/partner-marketplace.js")).toString("base64"));
 p={...m.partnerProfile({name:"Fictional frozen shop",domain:"example.com",mode:"referral",tracking:"query",trackingParameter:"ref",trackingCode:"BISERRY",commission:"12.50",agreementRef:"fictional-agreement",agreementConfirmed:true,attributionConfirmed:true,termsConfirmed:true}),everPublished:true};
});
test("partner activation is fail closed until agreement, tracking and terms are reviewed",()=>{
 assert.equal(m.canPublishPartner(p),true);
 for(const patch of [{agreementConfirmed:false},{termsConfirmed:false},{attributionConfirmed:false},{agreementRef:""},{tracking:"none"},{trackingCode:""},{commissionBps:null},{mode:"integrated"}])assert.equal(m.canPublishPartner({...p,...patch}),false);
 const projection=m.publicPartner(p,"revision-0123456789");
 assert.deepEqual(Object.keys(projection).sort(),["active","domain","name","referralCode","revision","tracking"]);
 assert.equal(projection.referralCode,"");assert.equal(m.publicPartner({...p,tracking:"manual"},"revision-0123456789").referralCode,"BISERRY");
});
test("offer links have exact approved HTTPS host and partner-supplied attribution",()=>{
 const draft=m.offerDraft({name:"Frozen item",description:"Fictional sample",category:"Frozen food",path:"/product/sample",reviewed:true},p);
 assert.equal(draft.checkoutUrl,"https://example.com/product/sample?ref=BISERRY");
 assert.deepEqual(Object.keys(m.publicOffer(draft,p)).sort(),["category","checkoutUrl","description","name"]);
 for(const url of ["//evil.example","/\\evil.example","https://evil.example","/product?secret=bad","/product#fragment"])assert.throws(()=>m.referralURL(p,url));
 for(const url of ["https://example.com.evil.example/","https://example.com@evil.example/","https://example.com:123/","http://example.com/","javascript:alert(1)","https://example.com/#unsafe"])assert.equal(m.isSafeOfferURL(url,p.domain),false);
 assert.equal(m.isSafeOfferURL(draft.checkoutUrl,p.domain),true);
 assert.equal(m.referralURL({...p,tracking:"manual"},"/product/sample"),"https://example.com/product/sample");
 assert.throws(()=>m.publicOffer({...draft,reviewed:false},p));
});
test("completed order ledger calculates integer kobo and rejects unverified/invalid sales",()=>{
 const input={externalOrderRef:"ORDER_1",gross:"20000",eligible:"15000",completedOn:"2025-01-01",reportRef:"Partner statement",verified:true};
 const row=m.confirmedSale(input,p);assert.equal(row.id,"order_1");assert.equal(row.eligibleKobo,1500000);assert.equal(row.commissionKobo,187500);assert.equal(row.status,"earned");
 assert.throws(()=>m.confirmedSale({...input,verified:false},p));
 assert.throws(()=>m.confirmedSale({...input,eligible:"21000"},p));
 assert.throws(()=>m.confirmedSale({...input,completedOn:"9999-01-01"},p));
 assert.throws(()=>m.confirmedSale({...input,completedOn:"2025-02-30"},p));
 assert.throws(()=>m.confirmedSale(input,{...p,everPublished:false}));
 assert.throws(()=>m.percentageBps("100.01"));
 assert.equal(m.confirmedSale({...input,gross:"0.04",eligible:"0.04"},p).commissionKobo,1);
});
test("settlement and reversal require evidence, never move funds",()=>{
 assert.deepEqual(m.nextSettlement({status:"earned"},"settled","receipt-1"),{status:"settled",settlementRef:"receipt-1"});
 assert.deepEqual(m.nextSettlement({status:"settled"},"reversed","return-1"),{status:"reversed",settlementRef:"return-1"});
 assert.throws(()=>m.nextSettlement({status:"earned"},"settled",""));
 assert.throws(()=>m.nextSettlement({status:"reversed"},"earned","invalid"));
});

test("published agreement and tracking terms are immutable",()=>{
 assert.doesNotThrow(()=>m.assertUnchangedCommercialTerms(p,{...p,name:"Updated merchant name"}));
 for(const patch of [{commissionBps:1},{agreementRef:"new"}, {tracking:"manual"},{trackingCode:"OTHER"},{trackingParameter:"new"},{domain:"other.example.com"},{mode:"integrated"}])assert.throws(()=>m.assertUnchangedCommercialTerms(p,{...p,...patch}));
 assert.doesNotThrow(()=>m.assertUnchangedCommercialTerms({...p,everPublished:false},{...p,commissionBps:1}));
});
