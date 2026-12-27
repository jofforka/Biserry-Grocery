import {eligibleZone,getPreferences,validateColdFulfilment,validateLine,verifiedLineName,formatOrderNote} from "./checkout-policy.js";
import {productSection} from "./catalogue-sections.js";

export const HOLD_MS=30*60*1000;
export const MAX_LINES=40;
const validId=/^[A-Za-z0-9_-]{1,150}$/;
export class CheckoutError extends Error {
  constructor(message,status=409){super(message);this.status=status}
}
const fail=(m,s=409)=>{throw new CheckoutError(m,s)};
const requireText=(v,max,key)=>{if(typeof v!=="string"||!v.trim()||v.trim().length>max)fail("Enter a valid "+key+".",400);return v.trim()};
const money=v=>typeof v==="number"&&Number.isSafeInteger(Math.round(v*100))&&v>=0&&Math.abs(v*100-Math.round(v*100))<0.00001;
const cents=v=>Math.round(v*100);
const count=v=>Number.isSafeInteger(v)&&v>=0;
const id=(v,key)=>{if(typeof v!=="string"||!validId.test(v))fail("Invalid "+key+".",400);return v};
export function normalizeRequest(body){
  if(!body||typeof body!=="object")fail("Invalid checkout.",400);
  const orderId=id(body.orderId,"order reference");
  if(!Array.isArray(body.items)||!body.items.length||body.items.length>MAX_LINES)fail("Choose 1–"+MAX_LINES+" different basket items.",400);
  const grouped=new Map();
  for(const raw of body.items){
    const productId=id(raw?.productId,"product"),variantId=raw.variantId==null?null:id(raw.variantId,"option");
    if(!Number.isSafeInteger(raw.quantity)||raw.quantity<1||raw.quantity>100||!money(raw.price)||raw.price<=1)fail("Invalid basket quantity or price.",400);
    const key=JSON.stringify([productId,variantId]),old=grouped.get(key);
    if(old&&old.price!==raw.price)fail("Your basket contains inconsistent prices.");
    const quantity=(old?.quantity||0)+raw.quantity;if(quantity>100)fail("Quantity limit reached.",400);
    grouped.set(key,{productId,variantId,quantity,price:raw.price});
  }
  const fulfillment=body.fulfillment;
  if(!["Delivery","Pickup"].includes(fulfillment))fail("Choose delivery or pickup.",400);
  const deliveryZoneId=fulfillment==="Delivery"?id(body.deliveryZoneId,"delivery zone"):null;
  if(!money(body.deliveryFee)||fulfillment==="Pickup"&&body.deliveryFee!==0)fail("Invalid delivery amount.",400);
  const customerName=requireText(body.customerName,120,"name"),customerPhone=requireText(body.customerPhone,40,"phone number");
  const deliveryAddress=fulfillment==="Delivery"?requireText(body.deliveryAddress,500,"delivery address"):"";
  if(typeof body.note!=="string"||body.note.length>1000)fail("Invalid order instructions.",400);
  const prefs=getPreferences(body.preferences);
  const token=requireText(body.buyerToken,128,"order token");
  if(!/^[A-Za-z0-9_-]{32,128}$/.test(token))fail("Invalid order token.",400);
  return {orderId,items:[...grouped.values()],fulfillment,deliveryZoneId,deliveryFee:body.deliveryFee,customerName,customerPhone,deliveryAddress,note:body.note,prefs,coldAck:body.coldAck===true,buyerToken:token};
}
const lineReservation=(p,v)=>{const n=(v||p).reservedStock??0;if(!count(n))fail("Stock needs reconciliation.");return n};
const exactBank=d=>d&&typeof d.bankName==="string"&&d.bankName.trim()&&typeof d.accountName==="string"&&d.accountName.trim()&&typeof d.accountNumber==="string"&&/^\d{10}$/.test(d.accountNumber.trim());
export function makeReservation({input,products,zone,bank,identity={},now=new Date()}){
 if(!exactBank(bank))fail("Payment details are not available. Please try again later.",503);
 if(input.fulfillment==="Delivery"&&(!eligibleZone(zone)||cents(zone.fee)!==cents(input.deliveryFee)))fail("Delivery fee or availability has changed. Review your basket.");
 const writes=new Map(),items=[];let totalKobo=0,cold=false;
 for(const line of input.items){
  const p=products.get(line.productId);
  let checked;try{checked=validateLine(p,line,0,true)}catch(e){fail((p?.name||"An item")+": "+e.message)}
  const original=products.get(line.productId);
  const v=line.variantId?(original.variants||[]).find(x=>String(x.id)===line.variantId):null;
  if(!count(checked.quantity)||!count(v?v.stock:p.stock))fail("Inventory units must be whole packs.");
  let updated=writes.get(line.productId);
  if(!updated){updated={stock:original.stock,reservedStock:original.reservedStock??0,...(original.hasVariants?{variants:original.variants.map(x=>({...x}))}:{})};if(!count(updated.reservedStock))fail("Stock needs reconciliation.");writes.set(line.productId,updated)}
  if(v){
    const i=updated.variants.findIndex(x=>String(x.id)===line.variantId),u=updated.variants[i];lineReservation(original,v);
    if(u.stock<line.quantity)fail("Not enough stock.");
    updated.variants[i]={...u,stock:u.stock-line.quantity,reservedStock:(u.reservedStock??0)+line.quantity};
    updated.stock=updated.variants.filter(x=>x.isActive!==false).reduce((sum,x)=>sum+Number(x.stock||0),0);
  }else{
    lineReservation(original,null);
    if(updated.stock<line.quantity)fail("Not enough stock.");
    updated.stock-=line.quantity;
  }
  updated.reservedStock+=line.quantity;
  if(!money(checked.price))fail("Product price needs correction.");
  totalKobo+=cents(checked.price)*line.quantity;
  if(!Number.isSafeInteger(totalKobo))fail("Basket total is too large.",400);
  cold ||= checked.coldChainRequired;
  items.push({productId:line.productId,variantId:line.variantId,name:verifiedLineName(p,line),price:checked.price,quantity:line.quantity,collection:productSection(p),coldChainRequired:checked.coldChainRequired});
 }
 validateColdFulfilment({requiresColdChain:cold,fulfillment:input.fulfillment,zone,acknowledged:input.coldAck});
 const fee=input.fulfillment==="Delivery"?zone.fee:0,expires=new Date(now.getTime()+HOLD_MS);
 const order={customerUid:identity.uid||null,customerEmail:identity.email||"",customerName:input.customerName,customerPhone:input.customerPhone,
 deliveryAddress:input.deliveryAddress,fulfillment:input.fulfillment,deliveryZoneId:input.deliveryZoneId,deliveryZone:zone?.zone||zone?.zoneName||zone?.name||"",deliveryFee:fee,commissionPercent:zone?.commissionPercent||0,biserryCommission:zone?.biserryCommission||0,riderEarning:zone?.riderEarning||0,
 paymentMethod:"Bank Transfer",orderNote:formatOrderNote(input.note,input.prefs,cold),fulfilmentPreferences:input.prefs,coldChainRequired:cold,items,productTotal:totalKobo/100,total:(totalKobo+cents(fee))/100,
 orderStatus:"Pending",paymentStatus:"Unpaid",paymentReady:true,deliveryReleaseStatus:"Locked",dispatchStatus:input.fulfillment==="Delivery"?"Not Requested":"Not Required",
 reservationState:"Held",reservationExpiresAt:expires,stockDeducted:true,stockRestored:false,createdAt:now,updatedAt:now};
 const tracking={};for(const key of ["orderStatus","paymentStatus","paymentReady","coldChainRequired","deliveryReleaseStatus","dispatchStatus","fulfillment","total","deliveryZoneId","deliveryZone","deliveryFee","commissionPercent","biserryCommission","riderEarning","reservationState","reservationExpiresAt","createdAt","updatedAt"])tracking[key]=order[key];
 return {order,tracking,writes,bank:{bankName:bank.bankName.trim(),accountName:bank.accountName.trim(),accountNumber:bank.accountNumber.trim()}};
}
// Existing reservations use immutable ordered line quantities, never current prices.
export function settleReservedStock(order,products,{restore}){
 if(order.reservationState!=="Held")fail("The reservation has already been resolved.");
 const writes=new Map();
 for(const line of order.items){
  const p=products.get(line.productId);
  if(!p||!count(line.quantity)||line.quantity<1)fail("Reserved item needs inventory reconciliation.");
  let u=writes.get(line.productId);
  if(!u){u={stock:p.stock,reservedStock:p.reservedStock,...(p.hasVariants?{variants:p.variants.map(v=>({...v}))}:{})};writes.set(line.productId,u);}
  if(!count(u.reservedStock)||u.reservedStock<line.quantity)fail("Reserved stock is inconsistent.");
  u.reservedStock-=line.quantity;
  if(line.variantId){
    const idx=u.variants?.findIndex(v=>String(v.id)===line.variantId)??-1;
    if(idx<0)fail("Reserved option is missing.");
    const v=u.variants[idx];if(!count(v.reservedStock)||v.reservedStock<line.quantity||!count(v.stock))fail("Reserved option is inconsistent.");
    v.reservedStock-=line.quantity;if(restore)v.stock+=line.quantity;
    u.stock=u.variants.filter(x=>x.isActive!==false).reduce((sum,x)=>sum+Number(x.stock||0),0);
  }else if(restore){if(!count(u.stock))fail("Stock is inconsistent.");u.stock+=line.quantity;}
 }
 return writes;
}
export function canExpire(order,proof,now){
 return order.reservationState==="Held"&&order.orderStatus==="Pending"&&order.paymentStatus!=="Paid"&&order.paymentStatus!=="Awaiting Verification"&&proof?.status!=="Awaiting Verification"&&proof?.status!=="Approved"&&order.reservationExpiresAt instanceof Date&&order.reservationExpiresAt<=now;
}

/** Complete supplier/physical stock snapshot includes units already held.
 * Sellable stock is the count minus existing reservations, not an accidental refill.
 * A discrepancy must be reconciled rather than silently revoking a paid/held order.
 */
export function applyCountSnapshot(current,patch){
 const held=current.reservedStock??0;
 if(!count(held))fail("Reserved stock needs reconciliation.");
 if(!held)return patch;
 if(current.hasVariants){
   if(!Array.isArray(patch.variants))fail("The stock snapshot must retain reserved options.");
   const old=new Map((current.variants||[]).map(v=>[String(v.id),v]));
   let preserved=0;
   const variants=patch.variants.map(v=>{
     const reserved=old.get(String(v.id))?.reservedStock??0;
     if(!count(reserved)||!count(v.stock)||v.stock<reserved)fail("Physical option count is below existing reservations; reconcile the stock list.");
     preserved+=reserved;
     return {...v,stock:v.stock-reserved,reservedStock:reserved};
   });
   if(preserved!==held)fail("The snapshot omitted a reserved option.");
   return {...patch,variants,stock:variants.filter(v=>v.isActive!==false).reduce((sum,v)=>sum+v.stock,0),reservedStock:held};
 }
 if(!count(patch.stock)||patch.stock<held)fail("Physical stock count is below existing reservations; reconcile the stock list.");
 return {...patch,stock:patch.stock-held,reservedStock:held};
}
