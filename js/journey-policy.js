/** Every back destination is an explicit, same-site shopping route. No history.go or untrusted redirect. */
const pages=new Set(["index.html","shop.html","shopping-planner.html","farmers-market.html","cart.html","checkout.html","track-order.html","order-success.html","payment.html","account.html","partners.html","shopping-help.html","dispatch.html","dispatch-track.html","offline.html","food-savings.html"]);
const shopping=new Set(["index.html","shop.html","shopping-planner.html"]);
const labels={"index.html":"Home","shop.html":"Shop","shopping-planner.html":"My list","farmers-market.html":"Price request","cart.html":"Cart","checkout.html":"Checkout","track-order.html":"Track order","account.html":"My account","partners.html":"Partner shops","shopping-help.html":"Help","dispatch.html":"Delivery service","dispatch-track.html":"Track delivery","food-savings.html":"Save for food"};
const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v)?v:"";
function leaf(url){return url.pathname.split("/").pop()||"index.html"}
export function safeRoute(raw,origin){
 try{
  if(typeof raw!=="string"||!raw.trim())return "";
  const u=new URL(raw,origin+"/");
  if(u.origin!==origin||!pages.has(leaf(u))||u.pathname!=="/"&&u.pathname!=="/"+leaf(u))return "";
  const file=leaf(u),qs=new URLSearchParams();
  if(file==="shop.html"||file==="index.html"){
    const source=u.searchParams.get("source"),category=u.searchParams.get("category"),q=u.searchParams.get("q");
    if(["groceries","fresh"].includes(source))qs.set("source",source);
    if(category&&/^[a-z-]{1,30}$/.test(category))qs.set("category",category);
    if(q)qs.set("q",q.slice(0,120));
  }
  if(["track-order.html","payment.html","order-success.html","dispatch.html"].includes(file)){
    const id=validId(u.searchParams.get("order"));if(id)qs.set("order",id);
  }
  if(file==="dispatch-track.html"){const id=validId(u.searchParams.get("booking"));if(id)qs.set("booking",id);}
  if(file==="farmers-market.html"){
    const type=u.searchParams.get("type");if(["bulk","business"].includes(type))qs.set("type",type);
    if(u.searchParams.get("from")==="list")qs.set("from","list");
  }
  const hash=(file==="shopping-planner.html"&&["#requests","#basket","#meals","#saved","#bulk","#business"].includes(u.hash)||file==="farmers-market.html"&&["#request","#my-quotes"].includes(u.hash))?u.hash:"";
  return file+(qs.size?"?"+qs.toString():"")+hash;
 }catch{return ""}
}
const routeFile=r=>String(r||"").split(/[?#]/)[0];
export function backRoute({url,origin,referrer="",lastShop="",lastBrowse=""}){
  const u=new URL(url,origin+"/"),page=leaf(u),previous=safeRoute(referrer,origin),last=safeRoute(lastShop,origin),browse=safeRoute(lastBrowse,origin),order=validId(u.searchParams.get("order"));
  const returnShop=shopping.has(routeFile(previous))?previous:shopping.has(routeFile(last))?last:"shop.html";
  let href="index.html";
  switch(page){
   case "shop.html": href="index.html";break;
   case "shopping-planner.html": href=routeFile(previous)==="index.html"?previous:routeFile(previous)==="shop.html"?previous:routeFile(browse)==="shop.html"?browse:routeFile(last)==="shop.html"?last:"shop.html";break;
   case "cart.html": href=returnShop;break;
   case "checkout.html": href="cart.html";break;
   case "payment.html":case "order-success.html":href="track-order.html"+(order?"?order="+encodeURIComponent(order):"");break;
   case "farmers-market.html":if(routeFile(previous)==="index.html"){href=previous;break;}href=routeFile(last)==="shopping-planner.html"?last:routeFile(previous)==="shopping-planner.html"&&previous.includes("#")?previous:"shopping-planner.html#requests";if(!href.includes("#"))href+="#requests";break;
   case "partners.html":case "food-savings.html":href=returnShop;break;
   case "track-order.html":href=routeFile(previous)==="account.html"?"account.html":"index.html";break;
   case "dispatch.html":href=order?"track-order.html?order="+encodeURIComponent(order):"index.html";break;
   case "dispatch-track.html":href=routeFile(previous)==="index.html"?"index.html":"dispatch.html";break;
   case "shopping-help.html":href=previous&&routeFile(previous)!==page&&!["checkout.html","payment.html","order-success.html","farmers-market.html"].includes(routeFile(previous))?previous:"index.html";break;
  }
  if(!href||routeFile(href)===page)href="index.html";
  return {href,label:labels[routeFile(href)]||"Home"};
}
export function navSection(page){
 const name=routeFile(page)||"index.html";
 if(["shop.html","partners.html"].includes(name))return "shop";
 if(["shopping-planner.html","farmers-market.html"].includes(name))return "list";
 if(["cart.html","checkout.html"].includes(name))return "cart";
 if(["track-order.html","payment.html","order-success.html","account.html","dispatch-track.html"].includes(name))return "orders";
 return "home";
}
