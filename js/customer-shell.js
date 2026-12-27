import {safeRoute,backRoute} from "./journey-policy.js";
import {readRequestList,REQUEST_EVENT} from "./list-requests.js";
const page=document.body.dataset.customerPage,menu=document.getElementById("mobileMenuBtn"),nav=document.getElementById("mainNav"),back=document.getElementById("customerBack");
const lastKey="biserryLastShoppingRouteV1",browseKey="biserryLastCatalogueRouteV1";
function currentShop(){
 try{const path=safeRoute(location.href,location.origin);if(["shop.html","shopping-planner.html","index.html"].includes(path.split(/[?#]/)[0]))sessionStorage.setItem(lastKey,path);if(path.split(/[?#]/)[0]==="shop.html")sessionStorage.setItem(browseKey,path)}catch{}
}
let last="",lastBrowse="";try{last=sessionStorage.getItem(lastKey)||"";lastBrowse=sessionStorage.getItem(browseKey)||""}catch{}
if(back){
 const r=backRoute({url:location.href,origin:location.origin,referrer:document.referrer,lastShop:last,lastBrowse});back.href=r.href;
 const label=back.querySelector("[data-back-label]");if(label)label.textContent="Back to "+r.label;
}
function close(){nav?.classList.remove("open");menu?.setAttribute("aria-expanded","false")}
menu?.addEventListener("click",()=>{const on=nav?.classList.toggle("open");menu.setAttribute("aria-expanded",String(Boolean(on)))});
nav?.querySelectorAll("a").forEach(a=>a.addEventListener("click",close));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&nav?.classList.contains("open")){close();menu?.focus()}});
document.addEventListener("click",e=>{if(nav?.classList.contains("open")&&!nav.contains(e.target)&&!menu?.contains(e.target))close()});
document.addEventListener("click",e=>{if(e.target.closest?.("a[href]"))currentShop()},true);window.addEventListener("pagehide",currentShop);
function refreshCounts(){
 let cart=0;try{const rows=JSON.parse(localStorage.getItem("biserryCart")||"[]");if(Array.isArray(rows))cart=rows.reduce((s,r)=>s+(Number.isFinite(Number(r.quantity))&&Number(r.quantity)>0?Math.min(10000,Number(r.quantity)):0),0)}catch{}
 const count=readRequestList().length;
 for(const id of ["navCartCount","bottomCartCount","headerCartCount"]){const n=document.getElementById(id);if(n)n.textContent=String(cart)}
 for(const n of document.querySelectorAll("[data-list-count]")){n.textContent=String(count);n.hidden=count===0}
 for(const n of document.querySelectorAll("[data-request-count]"))n.textContent=String(count);
 const strip=document.getElementById("customerListStrip");if(strip)strip.hidden=count===0||page==="shopping-planner.html"||page==="farmers-market.html";
}
refreshCounts();window.addEventListener(REQUEST_EVENT,refreshCounts);window.addEventListener("biserry-cart-changed",refreshCounts);window.addEventListener("storage",refreshCounts);window.addEventListener("pageshow",refreshCounts);
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(()=>{}));
