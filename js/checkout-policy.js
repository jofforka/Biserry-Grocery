import {productAvailability,shoppingAvailability,canRequestOrder,lagosDate} from "./catalogue-sections.js";
/** Customer requests, not guarantees; only explicit catalogue and zone metadata counts. */
export const TIME_WINDOWS = Object.freeze({
  anytime: "Any time", morning: "Morning", afternoon: "Afternoon", evening: "Evening"
});
export const SUBSTITUTIONS = Object.freeze({
  contact: "Contact me before any replacement",
  omit: "No substitutes; contact me about unavailable items"
});
export function localDateString(date = new Date()) {
  return lagosDate(date);
}
export function validLocalDate(value, today = localDateString()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "") || value < today) return false;
  const [year,month,day] = value.split("-").map(Number), parsed = new Date(year,month-1,day);
  return parsed.getFullYear()===year && parsed.getMonth()===month-1 && parsed.getDate()===day;
}
function hasLabel(value, pattern) { return pattern.test(String(value || "").trim().toLowerCase()); }
export function needsColdChain(product={}, option={}) {
  return product.coldChainRequired===true || option.coldChainRequired===true ||
    [product.storageType, option.storageType, product.category, option.category, product.name, option.name]
      .some(value=>hasLabel(value,/\b(?:frozen|cold[- ]room)\b/));
}
export function requiresEnquiry(product={}, option=product) {
  const mode=option.availabilityMode||product.availabilityMode;
  return ["enquiry","preorder","pre-order","unavailable"].includes(String(mode||"").toLowerCase()) ||
    option.preorder===true || product.preorder===true ||
    [product.name,option.name].some(value=>hasLabel(value,/\bpre[- ]?order\b/));
}
export function getPreferences({mode="earliest",date="",window="anytime",substitutions="contact"}={}, today=localDateString()) {
  if (!["earliest","scheduled"].includes(mode)) throw new Error("Choose when you would like your order.");
  if (mode==="scheduled"&&!validLocalDate(date,today)) throw new Error("Choose a valid date, today or later.");
  if (!Object.hasOwn(TIME_WINDOWS,window)) throw new Error("Choose a valid time preference.");
  if (!Object.hasOwn(SUBSTITUTIONS,substitutions)) throw new Error("Choose a substitution preference.");
  return {timingMode:mode,requestedDate:mode==="scheduled"?date:"",requestedWindow:mode==="scheduled"?window:"anytime",substitutionPreference:substitutions};
}
export function formatOrderNote(note,prefs,cold=false) {
  return [
    prefs.timingMode==="scheduled" ? `Requested date: ${prefs.requestedDate} • ${TIME_WINDOWS[prefs.requestedWindow]} (awaits confirmation)` : "Timing: earliest available, to be confirmed",
    `Substitutions: ${SUBSTITUTIONS[prefs.substitutionPreference]}`,
    ...(cold?["Frozen goods: temperature-controlled handover requested and conditions acknowledged."]:[]),
    ...(String(note||"").trim()?[String(note).trim()]:[])
  ].join("\n");
}
export function eligibleZone(zone) {
  return zone?.isActive===true && ["fee","commissionPercent","biserryCommission","riderEarning"].every(key=>typeof zone[key]==="number" && Number.isFinite(zone[key]) && zone[key]>=0);
}
export function validateColdFulfilment({requiresColdChain,fulfillment,zone,acknowledged}) {
  if (!requiresColdChain) return;
  if (fulfillment==="Delivery" && zone?.coldChainAvailable!==true) throw new Error("Temperature-controlled delivery is not confirmed for this zone. Choose pickup or contact Biserry to arrange frozen delivery.");
  if (!acknowledged) throw new Error("Please acknowledge the frozen-food handling note before placing your order.");
}
export function verifiedLineName(product,item) {
  const variant=item.variantId?(product.variants||[]).find(v=>String(v.id)===String(item.variantId)):null;
  return variant?`${product.name} - ${variant.name}`:String(product.name||"Product");
}
/** Screen products from current catalogue; aggregate duplicate cart lines to prevent quantity bypass. */
export function validateLine(product,item,previousQuantity=0,reviewed=true) {
  if (!product || product.isActive!==true) throw new Error("This product is no longer available. Remove it from your cart.");
  const variant=item.variantId?(product.variants||[]).find(v=>String(v.id)===String(item.variantId)&&v.isActive!==false):null;
  if ((item.variantId&&!variant)||(!item.variantId&&product.hasVariants)) throw new Error("The product option has changed. Remove it and choose a current size.");
  const current=variant||product;
  if (requiresEnquiry(product,current) || (reviewed==="request"&&!canRequestOrder(shoppingAvailability(product,variant))) || (reviewed===true&&productAvailability(product,variant).kind!=="confirmed")) throw new Error("This item requires availability or preorder confirmation. Remove it and contact Biserry before making payment.");
  const quantity=Number(item.quantity),price=Number(current.price),stock=Number(current.stock);
  if (!Number.isInteger(quantity)||quantity<1||!Number.isFinite(price)||price<=1||price!==Number(item.price)||!Number.isFinite(stock)||stock<quantity+previousQuantity) throw new Error("This product has a new price or availability. Remove it and select it again.");
  return {quantity,price,coldChainRequired:needsColdChain(product,current)};
}

/** Validate the exact current catalogue and selected zone before opening payment or releasing an order.
 * Staff still must physically verify and allocate stock: this readback does not reserve it.
 */
export async function validateOrderReview(order,{getProduct,getZone},reviewed=true) {
  const seen=new Map(), cache=new Map();
  let expected=0,cold=false;
  if(!Array.isArray(order.items)||!order.items.length) throw new Error("The order has no product lines.");
  for(const item of order.items){
    const id=String(item.productId||"");if(!id)throw new Error("The order has an invalid product.");
    if(!cache.has(id))cache.set(id,await getProduct(id));
    const product=cache.get(id),key=JSON.stringify([id,item.variantId||""]),prior=seen.get(key)||0;
    const checked=validateLine(product,item,prior,reviewed);
    if(reviewed&&item.name!==verifiedLineName(product,item))throw new Error("An order product description does not match the current catalogue.");
    seen.set(key,prior+checked.quantity);
    expected+=checked.price*checked.quantity;cold ||= checked.coldChainRequired;
  }
  const deliveryFee=order.deliveryFee;
  if(!Number.isFinite(deliveryFee)||deliveryFee<0||expected!==Number(order.productTotal)||expected+deliveryFee!==Number(order.total))throw new Error("Order totals do not match the current catalogue.");
  if(order.fulfillment==="Delivery") {
    const zone=await getZone(order.deliveryZoneId);
    if(!eligibleZone(zone)||zone.fee!==deliveryFee)throw new Error("Delivery zone or fee has changed. Review the order with the customer.");
    if(cold&&zone.coldChainAvailable!==true)throw new Error("Temperature-controlled delivery has not been confirmed for the selected zone.");
  }else if(order.fulfillment!=="Pickup"||deliveryFee!==0)throw new Error("Invalid pickup or delivery information.");
  if(cold!==Boolean(order.coldChainRequired))throw new Error("Frozen handling has changed; ask the customer to submit a new request.");
  return {expected,cold};
}
