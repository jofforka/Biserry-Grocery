import { productSection, publicImageRef, safeCartItem, shoppingAvailability, canRequestOrder, uniqueDisplayProducts } from "./catalogue-sections.js";

export const money = value => new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(value);
const integer = n => Number.isSafeInteger(Number(n)) && Number(n)>0;
const norm = n => String(n??"").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export const itemKey = (id,variantId) => String(id)+(variantId?"__"+String(variantId):"");

/** Return only currently purchasable, exact product/pack options; never guess a substitute. */
export function liveOptions(products=[]) {
  return uniqueDisplayProducts(products).filter(p=>p?.isActive===true && p.id).flatMap(p=>{
    const variants=p.hasVariants?(Array.isArray(p.variants)?p.variants.filter(v=>v.id && v.isActive!==false):[]):[p];
    return variants.filter(v=>canRequestOrder(shoppingAvailability(p,v===p?null:v)) && !(v===p && p.hasVariants)
      && Number.isFinite(Number(v.price)) && Number(v.price)>1 && integer(v.stock)).map(v=>{
      const variantId=p.hasVariants?String(v.id):null;
      return {...safeCartItem({cartId:itemKey(p.id,variantId),productId:String(p.id),variantId,name:String(p.name||"Product")+(variantId?" — "+String(v.name||"Option"):""),
        price:Number(v.price),stock:Number(v.stock),imageUrl:publicImageRef(v.imageUrl||p.imageUrl||p.image),quantity:1,collection:productSection(p)}),availabilityLabel:shoppingAvailability(p,v===p?null:v).label};
    });
  });
}
/** Legacy, enquiry and pre-order records may prompt a quote, never a cart line. */
export function referenceOptions(products=[]) {
  return uniqueDisplayProducts(products).filter(p=>p?.isActive===true && p.id).flatMap(p=>{
    const variants=p.hasVariants?(Array.isArray(p.variants)?p.variants.filter(v=>v.id && v.isActive!==false):[]):[p];
    return variants.map(v=>{
      const state=shoppingAvailability(p,v===p?null:v);
      if(canRequestOrder(state))return null;
      const id=p.hasVariants?String(v.id):null;
      return {cartId:itemKey(p.id,id),productId:String(p.id),variantId:id,name:String(p.name||"Product")+(id?" — "+String(v.name||"Option"):""),nameBase:String(p.name||"Product"),unit:id?String(v.name||"selected pack"):String(p.packSize||"pack"),imageUrl:publicImageRef(v.imageUrl||p.imageUrl||p.image),price:state.price,availabilityLabel:state.label};
    }).filter(Boolean);
  });
}
export const toRefs = lines => lines.filter(i=>i?.productId && integer(i.quantity)).map(i=>({productId:String(i.productId),variantId:i.variantId?String(i.variantId):null,quantity:Number(i.quantity),name:String(i.name||"Product").slice(0,180)}));

export function reconcileRefs(requested,options,existing=[]) {
  const map=new Map(options.map(i=>[itemKey(i.productId,i.variantId),i]));
  const already=new Map();
  for (const i of existing) if(i?.productId&&integer(i.quantity)) {const k=itemKey(i.productId,i.variantId);already.set(k,(already.get(k)||0)+Number(i.quantity));}
  const totals=new Map(), misses=[];
  for(const i of requested||[]) {
    if(!i?.productId||!integer(i.quantity)) continue;
    const key=itemKey(i.productId,i.variantId),prev=totals.get(key);
    totals.set(key,{...i,quantity:Number(i.quantity)+(prev?.quantity||0)});
  }
  const lines=[],adjusted=[];
  for(const [k,i] of totals) {
    const v=map.get(k);
    if(!v){misses.push(i.name||"Unavailable product");continue;}
    const quantity=Math.min(i.quantity,Math.max(0,v.stock-(already.get(k)||0)));
    if(quantity!==i.quantity)adjusted.push({name:v.name,requested:i.quantity,quantity});
    if(quantity>0)lines.push({...v,quantity});
  }
  return {lines,misses,adjusted,total:Math.round(100*lines.reduce((sum,i)=>sum+i.price*i.quantity,0))/100};
}
export function mergeCart(existing=[],added=[]) {
  const out=[...existing.map(safeCartItem)];
  for(const line of added) {
    const key=itemKey(line.productId,line.variantId);
    const old=out.findIndex(i=>itemKey(i.productId,i.variantId)===key);
    if(old===-1)out.push(safeCartItem(line));
    else out[old]=safeCartItem({...line,quantity:Math.min(line.stock,Number(out[old].quantity||0)+line.quantity)});
  }
  return out;
}
export const recipes=Object.freeze([
  {id:"jollof",title:"Jollof rice",description:"Build your own pantry-to-plate list.",ingredients:[
    ["Rice",["rice"]],["Tomatoes / tomato paste",["tomato","tomatoes"]],["Onion",["onion"]],["Oil",["oil"]],["Jollof seasoning",["jollof","curry","seasoning"]],["Chicken or another protein",["chicken","turkey","fish","beef"]]]},
  {id:"egusi",title:"Egusi soup",description:"Choose your preferred protein and soup essentials.",ingredients:[
    ["Egusi",["egusi"]],["Palm oil",["palm oil"]],["Leafy vegetables",["ugu","spinach","vegetable","bitter leaf"]],["Crayfish",["crayfish"]],["Protein",["beef","cow meat","goat meat","stockfish","catfish"]],["Swallow",["garri","fufu","semovita","wheat"]]]},
  {id:"stew",title:"Nigerian tomato stew",description:"Choose the exact packs that suit your household.",ingredients:[
    ["Tomatoes / paste",["tomato","tomatoes"]],["Pepper",["pepper"]],["Onion",["onion"]],["Oil",["oil"]],["Protein",["chicken","goat meat","cow meat","fish"]],["Seasoning",["seasoning","curry","thyme"]]]}
]);
export function matchIngredient(options, terms) {
  return options.filter(o=>terms.some(t=>(" "+norm(o.name)+" ").includes(" "+norm(t)+" ")));
}
export function validateConciergeLines(lines) {
  if(!Array.isArray(lines)||lines.length<1||lines.length>30) throw new Error("Enter 1–30 items.");
  return lines.map(row=>{
    const name=String(row.name??"").trim(),unit=String(row.unit??"").trim(),quantity=Number(row.quantity);
    if(!name||name.length>120||!unit||unit.length>40||!integer(quantity)||quantity>10000) throw new Error("Each row needs an item, whole quantity (1–10,000), and unit.");
    return {name,unit,quantity};
  });
}
export function quotePrice(lines,delivery) {
  const safe=validateConciergeLines(lines);
  const fee=Number(delivery);
  if(delivery===""||!Number.isSafeInteger(fee)||fee<0||fee>10000000)throw new Error("Enter a confirmed delivery fee (0 if pickup/free).");
  const priced=safe.map((row,i)=>{
    const unitPrice=Number(lines[i].unitPrice);
    if(!Number.isSafeInteger(unitPrice)||unitPrice<1||unitPrice>10000000) throw new Error("Enter a positive whole-naira price for every quoted row.");
    return {...row,unitPrice,lineTotal:row.quantity*unitPrice};
  });
  const subtotal=priced.reduce((a,b)=>a+b.lineTotal,0);
  if(!Number.isSafeInteger(subtotal)||subtotal>1000000000)throw new Error("Quote total exceeds the supported limit.");
  return {lines:priced,subtotal,deliveryFee:fee,total:subtotal+fee};
}
export function quoteIsOpen(request, now=Date.now()){
  const expiry=request?.quoteExpiresAt?.toMillis?.()??(request?.quoteExpiresAt?.seconds!==undefined?request.quoteExpiresAt.seconds*1000:(typeof request?.quoteExpiresAt==="string"?Date.parse(request.quoteExpiresAt):Number(request?.quoteExpiresAt)));
  return request?.status==="Quoted" && request.quoteResponse==="Pending" && Number.isFinite(expiry) && expiry>now;
}
