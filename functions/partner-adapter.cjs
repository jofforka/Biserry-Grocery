"use strict";
// Server-only adapter contract and planning guard. Not exported as a Firebase function,
// performs no network calls and cannot activate a partner or move funds.
// A real approved provider adapter must implement the operations listed below.
const {createHash}=require("node:crypto");
const REQUIRED_OPERATIONS=Object.freeze(["fetchCatalogue","confirmOffer","submitOrder","fetchOrderStatus","fetchCompletedSales"]);
const TOKEN=/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const validToken=(s,label)=>{if(typeof s!=="string"||!TOKEN.test(s))throw new Error("Invalid "+label);return s};
const safeNumber=(v,label)=>{if(!Number.isSafeInteger(v)||v<0)throw new Error("Invalid "+label);return v};
const safeText=(v,label,max)=>{if(typeof v!=="string"||!v.trim()||v.length>max)throw new Error("Invalid "+label);return v.trim()};
function requireReviewedContract(p){
 if(!p||p.mode!=="integrated"||p.agreementConfirmed!==true||p.termsConfirmed!==true||p.integrationReviewConfirmed!==true||!p.agreementRef)throw new Error("Partner agreement and server integration review are pending.");
 validToken(p.id,"partner identifier");
 return p;
}
function validateCatalogueDraft(contract,snapshot){
 requireReviewedContract(contract);
 if(!snapshot||snapshot.currency!=="NGN"||!Array.isArray(snapshot.items)||snapshot.items.length>2000)throw new Error("Invalid complete NGN snapshot.");
 const version=validToken(snapshot.version,"provider snapshot version");
 const seen=new Set();
 const products=snapshot.items.map(x=>{
  const sku=validToken(x.sku,"provider SKU"),pack=validToken(x.packId,"pack ID"),key=sku+"/"+pack;
  if(seen.has(key))throw new Error("Duplicate provider SKU/pack");seen.add(key);
  const retailKobo=safeNumber(x.retailKobo,"partner retail amount"),quantity=safeNumber(x.quantity,"verified available quantity");
  if(quantity>0&&retailKobo===0)throw new Error("Available partner item missing a price.");
  return {partnerId:contract.id,providerSku:sku,packId:pack,name:safeText(x.name,"product name",120),retailKobo,quantity,snapshotVersion:version,state:"private-review"};
 });
 // No public catalogue writes. Operator approval/reconciliation remains mandatory.
 return Object.freeze({partnerId:contract.id,version,products,publicationAllowed:false});
}
function prepareAuthorizedHandoff(contract,order){
 requireReviewedContract(contract);
 if(!order||order.paymentStatus!=="Paid"||order.fulfilmentAuthorization!==true||order.partnerCustomerConsent!==true||!order.authorizationRef)throw new Error("Paid order, permission to share delivery data and fulfilment release are required.");
 const orderId=validToken(order.orderId,"Biserry order ID");
 if(!Array.isArray(order.lines)||!order.lines.length||order.lines.length>200)throw new Error("Missing specific confirmed partner order lines.");
 const seen=new Set();
 const lines=order.lines.map(l=>{
  if(l.partnerId!==contract.id||l.stockConfirmed!==true)throw new Error("Unconfirmed or wrong partner item.");
  const providerSku=validToken(l.providerSku,"provider SKU"),packId=validToken(l.packId,"pack ID"),key=providerSku+"/"+packId;
  if(seen.has(key))throw new Error("Duplicate handoff item");seen.add(key);
  const confirmedQuantity=safeNumber(l.confirmedQuantity,"confirmed quantity");
  const quantity=safeNumber(l.quantity,"quantity");
  if(quantity===0||quantity>confirmedQuantity)throw new Error("Requested quantity exceeds confirmed stock.");
  return {providerSku,packId,quantity,confirmedRetailKobo:safeNumber(l.confirmedRetailKobo,"confirmed partner price")};
 });
 const idempotencyKey=createHash("sha256").update(contract.id+"\0"+orderId).digest("hex");
 // PII excluded from this draft. A real reviewed adapter separately receives only
 // authorised delivery fields required by the agreed fulfilment contract.
 return Object.freeze({partnerId:contract.id,orderId,idempotencyKey,lines,authorizationRef:safeText(order.authorizationRef,"authorization reference",160),networkEnabled:false});
}
module.exports={REQUIRED_OPERATIONS,validateCatalogueDraft,prepareAuthorizedHandoff};
