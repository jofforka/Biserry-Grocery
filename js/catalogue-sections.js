/** Customer-visible collections describe the food, never the supplier. */
export const SECTION_LABELS = Object.freeze({ groceries: "Groceries & Provisions", fresh: "Fresh & Frozen" });
const FRESH_CATEGORIES = new Set(["fresh", "fresh produce", "produce", "meat", "fish", "seafood", "poultry", "frozen", "frozen food", "frozen foods", "cold room", "cold-room", "fruit", "vegetables", "eggs"]);
export function productSection(product = {}) {
  if (product.storefrontSection === "fresh" || product.storefrontSection === "groceries") return product.storefrontSection;
  const category = String(product.category || "").toLowerCase().trim();
  if (FRESH_CATEGORIES.has(category)) return "fresh";
  // Existing legacy fish and seafood records sometimes sit in the seasoning category.
  const name = String(product.name || "").toLowerCase();
  if (/\b(?:periwinkles?|crayfish|catfish|stockfish|snails?|prawns?|shrimps?|fresh ugba)\b/.test(name)) return "fresh";
  return "groceries";
}
export function sectionFromUrl(params) {
  const source = params.get("source");
  if (source === "fresh" || source === "groceries") return source;
  // Keep old direct links functional without retaining the wholesale concept.
  const category = params.get("category");
  return category && FRESH_CATEGORIES.has(category.toLowerCase()) ? "fresh" : "groceries";
}
export function publicImageRef(url) {
  // Normalize old catalogue folders to the current customer-facing image namespace.
  return String(url||"assets/logo.png").replace(/^assets\/[a-z0-9-]+-products\/([a-z0-9-]+\.webp)$/i,"assets/fresh-food/$1");
}
export function safeCartItem(item) {
  const {cartId,productId,variantId,name,price,stock,imageUrl,quantity} = item;
  return {cartId,productId,variantId:variantId||null,name,price,stock,imageUrl:publicImageRef(imageUrl),quantity,collection:item.collection==="fresh"?"fresh":"groceries"};
}

const tidy=value=>String(value??"").normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
/** Do not infer freezing from the type of meat or fish. Only an explicit public category/name is evidence. */
export function isFrozenProduct(product={}) {
  const category=tidy(product.category);
  return ["frozen","frozen food","frozen foods","cold room","cold-room"].includes(category) ||
    /\bfrozen\b/.test(tidy(product.name));
}

/**
 * SKU aliases were canonicalized during the privacy migration. Collapse duplicates
 * only when the public SKU and all commercial choices match exactly. Keep actual
 * document and variant IDs intact for cart/fulfilment, and do not sum inventory.
 */
function commercialKey(product) {
  const sku=tidy(product.sku);
  if(!sku) return null; // names alone can identify different stock.
  const mode=value=>tidy(value);
  const status=value=>value!==false;
  const money=value=>Number.isFinite(Number(value))?Number(value):null;
  const options=(product.hasVariants?product.variants||[]:[]).filter(v=>v.isActive!==false).map(v=>JSON.stringify([
    tidy(v.sku),tidy(v.name),money(v.price),money(v.stock),mode(v.availabilityMode),status(v.isActive)
  ])).sort();
  return JSON.stringify([
    productSection(product),sku,tidy(product.name),tidy(product.brand),tidy(product.category),
    tidy(product.packSize),Boolean(product.hasVariants),tidy(product.variantLabel),
    money(product.price),money(product.stock),mode(product.availabilityMode),String(product.catalogueRevision||""),String(product.stockValidUntil||""),
    status(product.isActive),options
  ]);
}
export function uniqueDisplayProducts(products) {
  const result=[], keys=new Map(), ids=new Set();
  for(const product of products) {
    const id=String(product.id||"");
    if(id&&ids.has(id))continue;
    if(id)ids.add(id);
    const key=commercialKey(product);
    if(!key||!keys.has(key)) {
      if(key)keys.set(key,result.length);
      result.push(product);
    } else {
      const i=keys.get(key),old=result[i];
      // The imported descriptive ID is preferred over randomized aliases, with
      // deterministic tie-break. All underlying records remain available to lookup.
      const rank=p=>/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(String(p.id||""))?0:1;
      if(rank(product)<rank(old)||rank(product)===rank(old)&&String(product.id).localeCompare(String(old.id))<0)result[i]=product;
    }
  }
  return result;
}

/** Price/availability label for one selected purchasable unit, not product aggregate. */
export function lagosDate(at=new Date()) {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(at);
  const value=type=>parts.find(p=>p.type===type)?.value;
  return value("year")+"-"+value("month")+"-"+value("day");
}
export function stockValidityExpired(product,at=new Date()) {
  const date=product?.stockValidUntil;
  if(!date)return false;
  // A malformed supplied expiry is not proof of validity.
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+"T00:00:00Z"))||new Date(date+"T00:00:00Z").toISOString().slice(0,10)!==date)return true;
  return date<lagosDate(at);
}
export function productAvailability(product,variant,at=new Date()) {
  const line=variant||product||{};
  const price=Number(line.price||0),stock=Number(line.stock||0);
  const mode=String(line.availabilityMode||"");
  const explicitPreorder=mode==="preorder"||/\bpre[- ]?order\b/.test(tidy(product?.name))||/\bpre[- ]?order\b/.test(tidy(variant?.name));
  const confirmed=typeof product?.catalogueRevision==="string"&&Boolean(product.catalogueRevision.trim())&&mode==="confirmed"&&(!product?.hasVariants||Boolean(variant));
  if(mode==="unavailable"||line.isActive===false||product?.isActive===false)return {kind:"unavailable",label:"Out of stock",stock,price};
  if(price<=1||!Number.isFinite(price))return {kind:"unpriced",label:"Price being confirmed",stock,price};
  if(explicitPreorder)return {kind:"preorder",label:"Pre-order · confirm timing",stock,price};
  if(stockValidityExpired(product,at))return {kind:"enquiry",label:"Stock check due · confirm availability",stock,price};
  if(!confirmed||mode==="enquiry")return {kind:"enquiry",label:mode==="enquiry"?"Listed · confirm quantity":"Reference price · confirm availability",stock,price};
  if(stock<=0||!Number.isFinite(stock))return {kind:"unavailable",label:"Out of stock",stock,price};
  return {kind:"confirmed",label:"Stock listed as available",stock,price};
}

/** Derive a comparison price only from an unambiguous stated weight/volume. */
export function comparisonUnitPrice(price,pack) {
  const label=tidy(pack);
  const match=label.match(/^(\d+(?:\.\d+)?)\s*(kg|g|litres?|liters?|l|ml)$/)||
    label.match(/^[^()]+\(\s*(\d+(?:\.\d+)?)\s*(kg|g|litres?|liters?|l|ml)\s*\)$/);
  if(!match||!/^(?:[\d.]+\s*(?:kg|g|litres?|liters?|l|ml)|[^()]*\b(?:carton|pack|bag|bottle|slot)\b[^()]*\([^()]+\))$/.test(label)||!/^[0-9]/.test(match[1]))return null;
  const amount=Number(match[1]),unit=match[2];
  if(!(amount>0)||!(Number(price)>1))return null;
  const metric=unit==="g"||unit==="ml"?amount/1000:amount;
  return {amount:Number(price)/metric,unit:["g","kg"].includes(unit)?"kg":"L"};
}

/** Normal browsing can stage an order request from a previously listed pack.
 * This is intentionally separate from productAvailability, which remains
 * strict for staff approval and payment. No legacy stock is marked confirmed. */
export function shoppingAvailability(product,variant,at=new Date()){
  const state=productAvailability(product,variant,at),line=variant||product||{};
  const legacy=!(typeof product?.catalogueRevision==="string"&&product.catalogueRevision.trim());
  const mode=String(line.availabilityMode||product?.availabilityMode||"").toLowerCase();
  const ordinary=legacy&&product?.isActive===true&&line.isActive!==false&&(!product.hasVariants||Boolean(variant))&&
    ["","confirmed"].includes(mode)&&product.preorder!==true&&line.preorder!==true&&
    state.kind==="enquiry"&&!stockValidityExpired(product,at)&&Number.isFinite(state.stock)&&state.stock>0&&Number.isFinite(state.price)&&state.price>1;
  return ordinary?{...state,kind:"request",label:"Price & stock checked before payment"}:state;
}
export const canRequestOrder=availability=>["confirmed","request"].includes(availability?.kind);
