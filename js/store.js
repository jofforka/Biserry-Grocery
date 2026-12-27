import {addRequestLine,readRequestList} from "./list-requests.js";
import { db, collection, getDocs, addDoc, serverTimestamp, query, where, limit, startAfter } from "./firebase-service.js";
import { BUSINESS } from "./firebase-config.js";
import { SECTION_LABELS, productSection, sectionFromUrl, safeCartItem, publicImageRef, isFrozenProduct, uniqueDisplayProducts, shoppingAvailability as legacyShoppingAvailability, productAvailability, canRequestOrder, comparisonUnitPrice } from "./catalogue-sections.js";

import {checkoutConfiguration} from "./immediate-checkout.js";
import { verifiedLegacyProductPhoto } from "./catalogue-product-photos.js";

let immediateCatalogue=false;
const shoppingAvailability=(p,v)=>immediateCatalogue?productAvailability(p,v):legacyShoppingAvailability(p,v);
const listedForPurchase=p=>!immediateCatalogue||(p.hasVariants?(p.variants||[]).some(v=>productAvailability(p,v).kind==="confirmed"):productAvailability(p,null).kind==="confirmed");
const CART_STORAGE_KEY = "biserryCart";
const WISHLIST_STORAGE_KEY = "biserryWishlist";
const RECENT_STORAGE_KEY = "biserryRecentlyViewed";
const CATALOGUE_ASSET_VERSION = "20260927-b04";

let products=[], cart=loadCart(), wishlist=loadWishlist(), selectedQuantities={}, selectedVariants={}, currentCategory="all", currentSource=sectionFromUrl(new URLSearchParams(location.search)), activeModalProductId=null, activeModalImageIndex=0;
let searchIndexPromise=null, remoteSearchResults=null, activeSearchRequest=0, searchTimer=null;
const PRODUCT_BATCH_SIZE=24;
const SHOP_CATALOGUE_LIMIT=150;
const SEARCH_MAX_MATCHES=60;
const CATEGORY_ORDER=["grains","oil","spices","fresh","drinks","household"];
const CATEGORY_LABELS={grains:"Grains",oil:"Oils",spices:"Spices",fresh:"Fresh Produce",drinks:"Drinks",household:"Household",meat:"Meat & Poultry",seafood:"Fish & Seafood",produce:"Produce & Eggs",frozen:"Frozen Food"};
const FRESH_CATEGORY_ORDER=["meat","seafood","frozen","produce","fresh"];
function catalogueCategory(product){
  if(productSection(product)!=="fresh")return String(product.category||"other").toLowerCase();
  const name=String(product.name||"").toLowerCase(),category=String(product.category||"").toLowerCase();
  if(isFrozenProduct(product))return "frozen";
  if(/\b(?:fish|catfish|crayfish|stockfish|panla|croaker|mangala|shrimps?|prawns?|periwinkles?|snails?|tilapia|titus|shawa|hake|asa|seafood|mackerel)\b/.test(name))return "seafood";
  if(/\b(?:chicken|turkey|beef|cow|goat|ram|grasscutter|antelope|guinea fowl|sausage|meat|gizzard|poultry)\b/.test(name))return "meat";
  if(/\b(?:yam|potato|pepper|ugba|eggs?|vegetables?|fruit|tomato|onion|plantain)\b/.test(name))return "produce";
  return "fresh";
}
let productCursor=null, productCatalogueExhausted=false, productLoading=false, catalogueLoadFailed=false;
let sectionEpoch=0;
const sectionPages=new Map();

const productGrid=document.getElementById("productGrid"), featuredGrid=document.getElementById("featuredGrid"), searchInput=document.getElementById("searchInput"), categoryFilters=document.getElementById("categoryFilters"), catalogueTitle=document.getElementById("catalogueTitle"), catalogueIntro=document.getElementById("catalogueIntro");
const cartItems=document.getElementById("cartItems"), cartTotal=document.getElementById("cartTotal"), cartCount=document.getElementById("cartCount"), navCartCount=document.getElementById("navCartCount"), floatingCartCount=document.getElementById("floatingCartCount"), bottomCartCount=document.getElementById("bottomCartCount");
const checkoutPreview=document.getElementById("checkoutPreview"), checkoutTotal=document.getElementById("checkoutTotal");
const floatingCartBtn=document.getElementById("floatingCartBtn"), bottomCartBtn=document.getElementById("bottomCartBtn"), miniCart=document.getElementById("miniCart"), miniCartOverlay=document.getElementById("miniCartOverlay"), closeMiniCartBtn=document.getElementById("closeMiniCartBtn"), miniCartItems=document.getElementById("miniCartItems"), miniCartTotal=document.getElementById("miniCartTotal");
const mobileMenuBtn=document.getElementById("mobileMenuBtn"), mainNav=document.getElementById("mainNav"), clearCartBtn=document.getElementById("clearCartBtn"), farmersMarketForm=document.getElementById("farmersMarketForm");

function loadCart(){try{return (JSON.parse(localStorage.getItem(CART_STORAGE_KEY))||[]).map(safeCartItem)}catch{return[]}}
function saveCart(){localStorage.setItem(CART_STORAGE_KEY,JSON.stringify(cart));window.dispatchEvent(new Event("biserry-cart-changed"))}
function loadWishlist(){try{return JSON.parse(localStorage.getItem(WISHLIST_STORAGE_KEY))||[]}catch{return[]}}
function saveWishlist(){localStorage.setItem(WISHLIST_STORAGE_KEY,JSON.stringify(wishlist))}
function rememberViewed(p){try{let r=JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY)||"[]");r=[{id:p.id,name:p.name,imageUrl:p.imageUrl||p.image||"assets/logo.png",price:p.price||0,category:p.category||""},...r.filter(x=>String(x.id)!==String(p.id))].slice(0,12);localStorage.setItem(RECENT_STORAGE_KEY,JSON.stringify(r));}catch{}}
function normalizeSearch(v){return String(v||"").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g," ").trim()}
const productSource=productSection;
function sourceLabel(source){return SECTION_LABELS[source]||SECTION_LABELS.groceries}
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const arg=value=>esc(JSON.stringify(String(value)));
function formatNaira(amount){return new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(amount||0)}
function normalizeImageUrl(url){if(!url||String(url).trim()==="assets/logo.png")return"assets/product-photo-pending.svg";const clean=publicImageRef(String(url).trim());const file=clean.match(/drive\.google\.com\/file\/d\/([^/]+)/);if(file?.[1])return`https://drive.google.com/thumbnail?id=${file[1]}&sz=w1000`;const id=clean.match(/[?&]id=([^&]+)/);if(clean.includes("drive.google.com")&&id?.[1])return`https://drive.google.com/thumbnail?id=${id[1]}&sz=w1000`;if(clean.startsWith("assets/fresh-food/")){const separator=clean.includes("?")?"&":"?";return clean.includes(`v=${CATALOGUE_ASSET_VERSION}`)?clean:`${clean}${separator}v=${CATALOGUE_ASSET_VERSION}`}return clean}
function toast(msg){const el=document.getElementById("cartToast");if(!el)return;el.textContent=msg;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),1600)}

function initHeroSlider(){const slides=[...document.querySelectorAll(".heroSlide")],dotsWrap=document.getElementById("heroDots"),prevBtn=document.querySelector(".heroPrev"),nextBtn=document.querySelector(".heroNext");if(!slides.length||!dotsWrap)return;let current=0,timer=null;dotsWrap.innerHTML=slides.map((_,i)=>`<button type="button" data-slide="${i}"></button>`).join("");const dots=[...dotsWrap.querySelectorAll("button")];function show(i){current=(i+slides.length)%slides.length;slides.forEach((s,x)=>s.classList.toggle("active",x===current));dots.forEach((d,x)=>d.classList.toggle("active",x===current))}function restart(){if(timer)clearInterval(timer);timer=setInterval(()=>show(current+1),5500)}prevBtn?.addEventListener("click",()=>{show(current-1);restart()});nextBtn?.addEventListener("click",()=>{show(current+1);restart()});dots.forEach(d=>d.addEventListener("click",()=>{show(Number(d.dataset.slide));restart()}));show(0);restart()}

function showProductSkeletons(){if(productGrid && !products.length)productGrid.innerHTML=Array.from({length:8},()=>`<div class="card productSkeleton"><div class="skeletonImage"></div><div class="cardBody"><div class="skeletonLine wide"></div><div class="skeletonLine"></div><div class="skeletonLine short"></div></div></div>`).join("");}
async function loadProducts({append=false}={}){
  if(productLoading||productCatalogueExhausted&&append)return;
  const source=currentSource, epoch=sectionEpoch, isCollection=Boolean(productGrid||featuredGrid);
  productLoading=true;catalogueLoadFailed=false;if(!append)showProductSkeletons();
  productGrid?.setAttribute("aria-busy","true");
  const moreBtn=document.getElementById("loadMoreProductsBtn");
  if(moreBtn){moreBtn.disabled=true;moreBtn.textContent="Loading…";}
  try{
    const pageLimit=productGrid?SHOP_CATALOGUE_LIMIT:PRODUCT_BATCH_SIZE;
    const base=query(collection(db,"products"),where("isActive","==",true),
      ...(isCollection?[where("storefrontSection","==",source)]:[]),
      ...(append&&productCursor?[startAfter(productCursor)]:[]),limit(pageLimit));
    let snap=await getDocs(base);
    // Compatible during the catalogue migration and with previously saved public links.
    if(isCollection&&!append&&!snap.size){
      snap=await getDocs(query(collection(db,"products"),where("isActive","==",true),limit(SHOP_CATALOGUE_LIMIT)));
    }
    if(epoch!==sectionEpoch)return;
    const incoming=snap.docs.map(d=>({id:d.id,...d.data()})).filter(p=>!isCollection||productSection(p)===source);
    products=append?dedupeProducts([...products,...incoming]):dedupeProducts(incoming);
    productCursor=snap.docs[snap.docs.length-1]||productCursor;
    productCatalogueExhausted=snap.size<pageLimit||(!incoming.length&&snap.size>0);
    sectionPages.set(source,{products,productCursor,productCatalogueExhausted});
  }catch(e){
    if(epoch!==sectionEpoch)return;
    console.warn("Product load failed:",e.message);if(!append)products=[];
    catalogueLoadFailed=true;
  }finally{if(epoch===sectionEpoch)productLoading=false;}
  if(epoch!==sectionEpoch)return;
  productGrid?.setAttribute("aria-busy","false");
  updateSourceUi();renderCategoryFilters();renderProducts();renderFeatured();renderCart();updateLoadMoreButton();
}
function updateLoadMoreButton(){const btn=document.getElementById("loadMoreProductsBtn");if(!btn)return;btn.style.display=productCatalogueExhausted&&!catalogueLoadFailed?"none":"inline-flex";btn.disabled=false;btn.textContent=catalogueLoadFailed?"Retry catalogue":"Load more products";}
window.loadMoreProducts=()=>loadProducts({append:!catalogueLoadFailed});
function applyUrlCategory(){
  const params=new URLSearchParams(location.search),cat=params.get("category");
  currentSource=sectionFromUrl(params);
  if(cat&&!(currentSource==="fresh"&&cat==="fresh"))currentCategory=cat;
  if(searchInput&&params.get("q"))searchInput.value=params.get("q").slice(0,160);
}
function updateSourceUi(){
  document.querySelectorAll(".catalogueSourceBtn").forEach(btn=>{
    const active=btn.dataset.source===currentSource;
    btn.classList.toggle("active",active);
    btn.setAttribute("aria-pressed",String(active));
  });
  if(catalogueTitle)catalogueTitle.textContent=sourceLabel(currentSource);
  if(catalogueIntro)catalogueIntro.textContent=currentSource==="fresh"
    ?"Meat, fish, frozen foods and fresh produce."
    :"Everyday provisions, pantry staples, drinks and household essentials.";
  const link=document.getElementById("viewCollectionLink");
  if(link){link.href="shop.html?source="+currentSource;link.textContent="Explore all "+(currentSource==="fresh"?"fresh & frozen":"groceries");}
  const homeSource=document.getElementById("homeSearchSource");
  if(homeSource)homeSource.value=currentSource;
  const homeSearch=document.getElementById("homeSearchInput");
  if(homeSearch)homeSearch.placeholder=currentSource==="fresh"?"Find chicken, fish, frozen food…":"Find rice, milk, oil…";
  renderHomeDepartments();
}
const SHORT_DEPARTMENTS={meat:"Meat",seafood:"Fish",frozen:"Frozen",produce:"Produce",household:"Household"};
const DEPARTMENT_ICONS={grains:"🌾",oil:"🫗",spices:"🌶",drinks:"🥤",household:"⌂",meat:"🍗",seafood:"🐟",frozen:"❄",produce:"🥬",fresh:"🌿"};
function departmentsFor(source){return source==="fresh"?["frozen","meat","seafood","produce"]:["grains","oil","spices","drinks","household"];}
function renderHomeDepartments(){
  const nav=document.getElementById("homeDepartments");
  if(!nav)return;
  nav.innerHTML=departmentsFor(currentSource).map(key=>`<a class="departmentTile" href="shop.html?source=${currentSource}&amp;category=${key}"><span aria-hidden="true">${DEPARTMENT_ICONS[key]||"•"}</span>${esc(categoryLabel(key))}</a>`).join("");
}
function renderCategoryFilters(){
  if(!categoryFilters)return;
  const list=products.filter(p=>productSource(p)===currentSource);
  // Stable department navigation, including Frozen before any partner stock is approved.
  const categories=[...new Set([...departmentsFor(currentSource),...list.map(catalogueCategory).filter(Boolean)])]
    .filter(key=>!(currentSource==="fresh"&&key==="fresh"))
    .sort((a,b)=>(a==="frozen"?-1:b==="frozen"?1:categoryRank(a)-categoryRank(b))||categoryLabel(a).localeCompare(categoryLabel(b)));
  if(currentCategory!=="all"&&!categories.includes(String(currentCategory).toLowerCase())&&productCatalogueExhausted)currentCategory="all";
  categoryFilters.innerHTML=[{key:"all",label:"All"},...categories.map(key=>({key,label:categoryLabel(key)}))]
    .map(item=>`<button class="filter ${currentCategory===item.key?"active":""}" data-category="${esc(item.key)}" aria-pressed="${currentCategory===item.key}" aria-label="${esc(item.label)}" type="button">${DEPARTMENT_ICONS[item.key]?`<span class="filterIcon" aria-hidden="true">${DEPARTMENT_ICONS[item.key]}</span> `:""}<span class="filterFullLabel">${esc(item.label)}</span><span class="filterShortLabel" aria-hidden="true">${esc(SHORT_DEPARTMENTS[item.key]||item.label)}</span></button>`).join("");
}
function getSelectedQuantity(id){return selectedQuantities[id]||1}
function availableVariants(product){return (product?.variants||[]).filter(v=>v.isActive!==false&&(!immediateCatalogue||productAvailability(product,v).kind==="confirmed"))}
function getSelectedVariant(product){if(!product?.hasVariants)return null;const variants=availableVariants(product),vid=selectedVariants[product.id]||variants[0]?.id;return variants.find(v=>String(v.id)===String(vid))||variants[0]||null}
window.selectVariant=(id,vid)=>{selectedVariants[id]=vid;selectedQuantities[id]=1;const focusId=document.activeElement?.id;renderProducts();renderFeatured();if(String(activeModalProductId)===String(id)){activeModalImageIndex=0;refreshProductModal()}if(focusId)document.getElementById(focusId)?.focus({preventScroll:true})};
window.increaseProductQty=id=>{const p=products.find(x=>String(x.id)===String(id));if(!p)return;const v=getSelectedVariant(p),availability=shoppingAvailability(p,v),stock=canRequestOrder(availability)?availability.stock:999,q=getSelectedQuantity(id);if(q>=stock){alert("Selected quantity cannot exceed the listed quantity.");return}selectedQuantities[id]=q+1;renderProducts();renderFeatured();if(String(activeModalProductId)===String(id))refreshProductModal()};
window.decreaseProductQty=id=>{selectedQuantities[id]=Math.max(1,getSelectedQuantity(id)-1);renderProducts();renderFeatured();if(String(activeModalProductId)===String(id))refreshProductModal()};
window.toggleWishlist=id=>{wishlist=wishlist.includes(id)?wishlist.filter(x=>x!==id):[...wishlist,id];saveWishlist();renderProducts();renderFeatured();toast(wishlist.includes(id)?"Saved in My list → Saved items":"Removed from saved items")};

function priceDisplay(product,variant,availability){
  const pack=variant?.name||product.packSize||"";
  const unit=comparisonUnitPrice(availability.price,pack);
  return `<p class="price">${Number.isFinite(availability.price)&&availability.price>1?formatNaira(availability.price):"Price unavailable"}</p>${unit?`<p class="unitPrice">${formatNaira(unit.amount)} / ${unit.unit}</p>`:pack?"":'<p class="unitPrice">Per listed item</p>'}`;
}
function productPhoto(p,v){
  const parent=String(p.imageUrl||p.image||""),variant=String(v?.imageUrl||"");
  const local=verifiedLegacyProductPhoto(p);
  if(variant&&variant!==parent)return {src:normalizeImageUrl(variant),fallback:local?normalizeImageUrl(local):"",alt:p.name};
  const src=normalizeImageUrl(local||variant||parent);
  return {src,fallback:"",alt:src==="assets/product-photo-pending.svg"?"Photo pending":p.name};
}
window.useProductPhotoFallback=img=>{
  const fallback=img.dataset.photoFallback||"";
  if(fallback){img.dataset.photoFallback="";img.src=fallback;img.alt="Product reference photo; selected pack may differ.";return}
  img.onerror=null;img.alt="Photo pending";img.src="assets/product-photo-pending.svg";
};
function productCard(p){
  const v=getSelectedVariant(p),availability=shoppingAvailability(p,v),q=getSelectedQuantity(p.id),photo=productPhoto(p,v),wished=wishlist.includes(p.id);
  const enquiry=["enquiry","preorder"].includes(availability.kind),canBuy=canRequestOrder(availability),inRequest=readRequestList().some(r=>r.productId===String(p.id)&&r.variantId===String(v?.id||"")),action=canBuy?"Add to cart":enquiry?(inRequest?"View my list":"Add to list"):availability.kind==="unpriced"?"Price unavailable":"Out of stock";
  const variantHtml=p.hasVariants&&availableVariants(p).length?`<div class="variantBox"><label for="variant-${esc(p.id)}">${esc(p.variantLabel||"Size")}</label><select id="variant-${esc(p.id)}" aria-label="Choose ${esc(p.variantLabel||"size")} for ${esc(p.name)}" onchange="selectVariant(${arg(p.id)},this.value)">${availableVariants(p).map(x=>`<option value="${esc(x.id)}" ${v?.id===x.id?"selected":""}>${esc(x.name)}</option>`).join("")}</select></div>`:"";
  return `<article class="card" data-product-id="${esc(p.id)}">
    <button class="productImage productImageButton" type="button" onclick="openProductModal(${arg(p.id)})" aria-label="View ${esc(p.name)}"><img src="${esc(photo.src)}" alt="${esc(photo.alt)}" data-photo-fallback="${esc(photo.fallback)}" loading="lazy" decoding="async" width="220" height="170" onerror="useProductPhotoFallback(this)"><span class="imageHint">View product</span></button>
    <div class="cardBody"><div class="productMeta"><h3>${esc(p.name)}</h3></div>
    ${variantHtml}${!p.hasVariants&&p.packSize?`<p class="productPackSize">${esc(p.packSize)}</p>`:""}
    ${priceDisplay(p,v,availability)}
    <p class="stockText availability-${availability.kind}">${esc(availability.label)}</p>
    ${canBuy?`<div class="quantityRow"><button class="qtyBtn" aria-label="Decrease quantity for ${esc(p.name)}" onclick="decreaseProductQty(${arg(p.id)})" type="button" ${q<=1?"disabled":""}>−</button><div class="qtyDisplay" aria-label="Quantity">${q}</div><button class="qtyBtn" aria-label="Increase quantity for ${esc(p.name)}" onclick="increaseProductQty(${arg(p.id)})" type="button" ${q>=availability.stock?"disabled":""}>+</button></div>`:""}
    <div class="productActionRow"><button class="wishlistBtn ${wished?'active':''}" aria-label="${wished?"Remove from saved items":"Save this item"}" aria-pressed="${wished}" onclick="toggleWishlist(${arg(p.id)})" type="button">${wished?"♥":"♡"}</button><button class="btn addBtn ${enquiry?"enquiryBtn":""}" onclick="${enquiry?"requestAvailability":"addOneToCart"}(${arg(p.id)})" type="button" ${(!canBuy&&!enquiry)?"disabled":""}>${action}</button></div>
    </div></article>`;
}
function categoryRank(category){const order=currentSource==="fresh"?FRESH_CATEGORY_ORDER:CATEGORY_ORDER;const i=order.indexOf(String(category||"").toLowerCase());return i<0?order.length:i}
function categoryLabel(category){const key=String(category||"").toLowerCase();return CATEGORY_LABELS[key]||String(category||"Other").replace(/[-_]+/g," ").replace(/\b\w/g,m=>m.toUpperCase())}
function dedupeProducts(list){
  const seen=new Set();
  return list.filter(p=>{const key=String(p?.id||p?.sku||p?.name||"");if(!key||seen.has(key))return false;seen.add(key);return true;});
}
async function loadSearchIndex(){
  if(!searchIndexPromise){
    searchIndexPromise=fetch("assets/product-search-index.json?v=20261227")
      .then(r=>{if(!r.ok)throw new Error("Search index unavailable");return r.json();})
      .catch(e=>{searchIndexPromise=null;throw e;});
  }
  return searchIndexPromise;
}
function indexMatchScore(item,needle){
  const name=normalizeSearch(item.n),sub=normalizeSearch(item.s),sku=normalizeSearch(item.k),cat=normalizeSearch(item.c);
  if(name===needle)return 0;
  if(name.startsWith(needle))return 1;
  if(name.split(" ").includes(needle))return 2;
  if(name.includes(needle))return 3;
  if(sub.includes(needle))return 4;
  if(sku.includes(needle))return 5;
  if(cat.includes(needle))return 6;
  return 99;
}
async function searchFullCatalogue(term){
  const needle=normalizeSearch(term);
  if(needle.length<2){remoteSearchResults=null;renderProducts();return;}
  const requestId=++activeSearchRequest;
  const status=document.getElementById("catalogueSearchStatus");
  if(status)status.textContent="Searching this collection…";
  try{
    const index=await loadSearchIndex();
    const matched=(index.products||[])
      .map(item=>({item,score:indexMatchScore(item,needle)}))
      .filter(x=>x.score<99)
      .sort((a,b)=>a.score-b.score||String(a.item.n).localeCompare(String(b.item.n)))
      .slice(0,SEARCH_MAX_MATCHES)
      .map(x=>x.item);
    const names=[...new Set(matched.map(x=>x.n).filter(Boolean))];
    const found=[];
    for(let i=0;i<names.length;i+=30){
      const batch=names.slice(i,i+30);
      if(!batch.length)continue;
      const snap=await getDocs(query(collection(db,"products"),where("isActive","==",true),where("storefrontSection","==",currentSource),where("name","in",batch)));
      snap.docs.forEach(d=>found.push({id:d.id,...d.data()}));
    }
    if(requestId!==activeSearchRequest)return;
    products=dedupeProducts([...products,...found.filter(p=>productSection(p)===currentSource)]);
    const localMatches=products.filter(p=>productSearchText(p).includes(needle));
    remoteSearchResults=dedupeProducts(localMatches);
    if(status)status.textContent=remoteSearchResults.length
      ?`${uniqueDisplayProducts(remoteSearchResults).length} matching listing(s) in this collection.`
      :"No matching active product found.";
  }catch(e){
    console.warn("Full catalogue search failed:",e.message);
    if(requestId!==activeSearchRequest)return;
    remoteSearchResults=null;
    if(status)status.textContent="Showing matches from the loaded catalogue.";
  }
  renderProducts();
}
function productSearchText(p){
  const variants=availableVariants(p).map(v=>`${v.name||""} ${v.sku||""}`).join(" ");
  return normalizeSearch([
    p.name,p.category,p.sku,p.brand,p.packSize,p.productNote,
    ...(Array.isArray(p.searchAliases)?p.searchAliases:[]),variants
  ].filter(Boolean).join(" "));
}
function getFiltered(){
  const term=normalizeSearch(searchInput?.value||"");
  const catalogue=term.length>=2&&Array.isArray(remoteSearchResults)?remoteSearchResults:products;
  return uniqueDisplayProducts(catalogue.filter(p=>{
    const sourceOk=productSource(p)===currentSource;
    const categoryOk=currentCategory==="all"||catalogueCategory(p)===String(currentCategory).toLowerCase()||currentCategory==="fresh"&&productSection(p)==="fresh";
    return listedForPurchase(p)&&sourceOk&&categoryOk&&(!term||productSearchText(p).includes(term));
  })).sort((a,b)=>categoryRank(catalogueCategory(a))-categoryRank(catalogueCategory(b))||categoryLabel(catalogueCategory(a)).localeCompare(categoryLabel(catalogueCategory(b)))||String(a.name||"").localeCompare(String(b.name||"")));
}
function groupedProductHtml(list){
  const groups=new Map();
  list.forEach(p=>{const key=catalogueCategory(p);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p)});
  return [...groups.entries()]
    .sort((a,b)=>categoryRank(a[0])-categoryRank(b[0])||categoryLabel(a[0]).localeCompare(categoryLabel(b[0])))
    .map(([category,items])=>`<div class="catalogueCategoryHeader"><span>${esc(categoryLabel(category))}</span><small>${items.length} product${items.length===1?"":"s"}</small></div>${items.map(productCard).join("")}`)
    .join("");
}
function updateShoppingGuide(){
 const el=document.getElementById("shoppingGuide");if(!el)return;
 const scoped=uniqueDisplayProducts(products.filter(p=>listedForPurchase(p)&&productSection(p)===currentSource));
 if(!scoped.length){el.textContent="Pick a collection to see products. Special requests can go into My list.";return;}
 const confirmed=scoped.some(p=>p.hasVariants?availableVariants(p).some(v=>canRequestOrder(shoppingAvailability(p,v))):canRequestOrder(shoppingAvailability(p,null)));
 el.textContent=confirmed?"Add to cart. We check stock and price before payment.":"No products ready for a normal cart request in this selection. Use My list for special items.";
}
function renderProducts(){
  updateShoppingGuide();
  if(!productGrid)return;
  const filtered=getFiltered(),term=(searchInput?.value||"").trim(),summary=document.getElementById("collectionSummary");
  if(summary)summary.textContent=catalogueLoadFailed&&!products.length?"Catalogue unavailable":productLoading&&!products.length?"Loading…":`${filtered.length} listing${filtered.length===1?"":"s"}`;
  const clear=document.getElementById("clearSearch");if(clear)clear.hidden=!term;
  if(filtered.length){
    productGrid.innerHTML=(currentCategory==="all"||term)?groupedProductHtml(filtered):filtered.map(productCard).join("");
  }else{
    const emptyTitle=catalogueLoadFailed?"Catalogue temporarily unavailable":productLoading?"Loading catalogue…":term?"No matching products":currentCategory==="frozen"?"No frozen food listed yet":currentSource==="fresh"?"No items in this department":"No groceries listed here yet";
    const emptyText=catalogueLoadFailed?"Try again or contact Biserry. No availability can be verified while the catalogue is unavailable.":productLoading?"Please wait while the catalogue loads.":term?"Try a shorter search or another collection.":currentCategory==="frozen"?"Frozen products appear here once approved. Add what you need to a market list and ask for prices.":"Try another category or ask Biserry about availability.";
    const other=currentSource==="fresh"?"groceries":"fresh",otherLabel=currentSource==="fresh"?"Groceries & Provisions":"Fresh & Frozen";
    const next=(!productLoading&&!catalogueLoadFailed&&term)?'<div class="retentionActions"><a class="btn" href="shop.html?source='+other+'&q='+encodeURIComponent(term)+'">Search '+esc(otherLabel)+'</a><a class="btn outline" href="farmers-market.html?item='+encodeURIComponent(term)+'#request">Ask for this item</a></div>':currentCategory==="frozen"&&!catalogueLoadFailed?'<a class="btn outline" href="farmers-market.html#request">Ask about frozen food</a>':"";
    productGrid.innerHTML=`<div class="emptyState premiumEmpty sourceEmptyState"><strong>${emptyTitle}</strong><br><span>${emptyText}</span>${next}</div>`;
  }
}
function renderFeatured(){
  updateShoppingGuide();
  if(!featuredGrid)return;
  const collection=uniqueDisplayProducts(products.filter(p=>listedForPurchase(p)&&productSection(p)===currentSource)),featured=collection.filter(p=>p.isFeatured||p.featured).slice(0,8),display=(featured.length?featured:collection).slice(0,8);
  featuredGrid.innerHTML=display.length?display.map(productCard).join(""):`<div class="emptyState">${catalogueLoadFailed?"Catalogue temporarily unavailable.":productLoading?"Loading catalogue…":"No featured products listed yet."}</div>`;
}

window.requestAvailability=id=>{
  const p=products.find(x=>String(x.id)===String(id));if(!p)return;
  const v=getSelectedVariant(p),q=getSelectedQuantity(id),availability=shoppingAvailability(p,v);
  if(!["enquiry","preorder"].includes(availability.kind))return;
  const label=v?.name||p.packSize||"pack",wide=String(label).length>40;
  const result=addRequestLine({productId:String(p.id),variantId:String(v?.id||""),name:wide?p.name+" — "+label:p.name,unit:wide?"selected pack":label,quantity:q});
  if(!result.ok){toast(result.reason||"Could not save the list on this device.");return;}
  if(result.already){location.href="shopping-planner.html#requests";return;}
  renderProducts();renderFeatured();if(activeModalProductId===id)refreshProductModal();
  toast("Added to My list. Ask for prices when ready.");
};
window.addOneToCart=id=>{selectedQuantities[id]=1;window.addToCart(id)};
window.addToCart=id=>{
  const p=products.find(x=>String(x.id)===String(id));if(!p)return;
  const v=getSelectedVariant(p),availability=shoppingAvailability(p,v),q=getSelectedQuantity(id),cartId=v?`${p.id}__${v.id}`:p.id,price=availability.price,stock=availability.stock,name=v?`${p.name} - ${v.name}`:p.name,img=normalizeImageUrl(v?.imageUrl||p.imageUrl||p.image);
  if(!canRequestOrder(availability)){toast("Please confirm availability with Biserry before ordering.");return}
  if(stock<=0||q>stock){alert("This item is not available in the selected quantity.");return}
  const existing=cart.find(i=>String(i.cartId)===String(cartId));if(existing){if(stock&&existing.quantity+q>stock){alert("Cart quantity cannot exceed the listed quantity.");return}existing.quantity+=q;existing.price=price;existing.stock=stock}else cart.push({cartId,productId:p.id,variantId:v?.id||null,name,price,stock,imageUrl:img,quantity:q,collection:productSource(p)});selectedQuantities[id]=1;saveCart();renderProducts();renderFeatured();renderCart();toast("Added to cart")
};
window.increaseCartQty=cid=>{const i=cart.find(x=>String(x.cartId)===String(cid));if(!i)return;if(i.stock&&i.quantity>=Number(i.stock)){alert("Quantity cannot exceed available stock.");return}i.quantity++;saveCart();renderCart()};
window.decreaseCartQty=cid=>{const i=cart.find(x=>String(x.cartId)===String(cid));if(!i)return;i.quantity--;if(i.quantity<=0)cart=cart.filter(x=>String(x.cartId)!==String(cid));saveCart();renderCart()};
window.removeFromCart=cid=>{cart=cart.filter(x=>String(x.cartId)!==String(cid));saveCart();renderCart()};
function subtotal(){return cart.reduce((s,i)=>s+Number(i.price||0)*Number(i.quantity||1),0)}
function count(){return cart.reduce((s,i)=>s+Number(i.quantity||1),0)}
function renderMiniCart(){if(!miniCartItems||!miniCartTotal)return;if(!cart.length){miniCartItems.innerHTML='<div class="emptyState">Your cart is empty.</div>';miniCartTotal.textContent=formatNaira(0);return}miniCartItems.innerHTML=cart.map(i=>`<div class="miniCartItem"><img src="${esc(normalizeImageUrl(i.imageUrl))}" onerror="this.onerror=null;this.src='assets/product-photo-pending.svg'"><div><strong>${esc(i.name)}</strong><span>${formatNaira(i.price)} x ${i.quantity}</span></div><button onclick="removeFromCart(${arg(i.cartId)})" type="button">×</button></div>`).join("");miniCartTotal.textContent=formatNaira(subtotal())}
function renderCart(){const next=document.getElementById("cartNext");if(next){next.href=cart.length?"checkout.html":"shop.html";next.textContent=cart.length?"Send order →":"Find products →";}const c=count();if(cartCount)cartCount.textContent=c;if(navCartCount)navCartCount.textContent=c;if(floatingCartCount)floatingCartCount.textContent=c;if(bottomCartCount)bottomCartCount.textContent=c;if(!cart.length){if(cartItems)cartItems.innerHTML='<div class="emptyState"><strong>Your cart is empty.</strong><p>Shop available products or open My list to ask for prices.</p><a class="btn" href="shop.html">Find products</a> <a class="btn outline" href="shopping-planner.html#requests">Open my list</a></div>';if(checkoutPreview)checkoutPreview.innerHTML='<div class="emptyState">No item selected yet.</div>';if(cartTotal)cartTotal.textContent=formatNaira(0);if(checkoutTotal)checkoutTotal.textContent=formatNaira(0);renderMiniCart();return}if(cartItems)cartItems.innerHTML=cart.map(i=>`<div class="cartItem"><div><strong>${esc(i.name)}</strong><br><span>${formatNaira(i.price)} x ${i.quantity}</span><br><span>Subtotal: ${formatNaira(i.price*i.quantity)}</span></div><div class="cartControls"><button onclick="decreaseCartQty(${arg(i.cartId)})" type="button">−</button><span>${i.quantity}</span><button onclick="increaseCartQty(${arg(i.cartId)})" type="button">+</button><button class="removeBtn" onclick="removeFromCart(${arg(i.cartId)})" type="button">×</button></div></div>`).join("");if(checkoutPreview)checkoutPreview.innerHTML=cart.map(i=>`<div class="previewItem"><span>${esc(i.name)} x ${Number(i.quantity)}</span><strong>${formatNaira(i.price*i.quantity)}</strong></div>`).join("");if(cartTotal)cartTotal.textContent=formatNaira(subtotal());if(checkoutTotal)checkoutTotal.textContent=formatNaira(subtotal());renderMiniCart()}
let cartTrigger=null;
function openMiniCart(){cartTrigger=document.activeElement;miniCart?.classList.add("open");miniCart?.setAttribute("aria-hidden","false");if(miniCart)miniCart.inert=false;miniCartOverlay?.classList.add("show");closeMiniCartBtn?.focus()}
function closeMiniCart(){miniCart?.classList.remove("open");miniCart?.setAttribute("aria-hidden","true");if(miniCart)miniCart.inert=true;miniCartOverlay?.classList.remove("show");cartTrigger?.focus?.()}
document.addEventListener("keydown",event=>{
  const modal=document.querySelector(".productModalOverlay.show .productModal"),drawer=miniCart?.classList.contains("open")?miniCart:null;
  if(event.key==="Escape"){if(modal)closeProductModal();else if(drawer)closeMiniCart();return;}
  const active=modal||drawer;if(!active||event.key!=="Tab")return;
  const focusable=[...active.querySelectorAll('button:not(:disabled),a[href],select:not(:disabled),input:not(:disabled)')].filter(el=>el.getClientRects().length);
  if(!focusable.length)return;
  if(event.shiftKey&&document.activeElement===focusable[0]){focusable.at(-1).focus();event.preventDefault();}
  else if(!event.shiftKey&&document.activeElement===focusable.at(-1)){focusable[0].focus();event.preventDefault();}
});

function galleryImages(p){const v=getSelectedVariant(p);return [...new Set([productPhoto(p,v).src,verifiedLegacyProductPhoto(p),v?.imageUrl,p.imageUrl,p.image,...(p.galleryImages||[]),...(v?.galleryImages||[])].filter(Boolean).map(normalizeImageUrl))]}
function ensureModal(){if(document.getElementById("productModalOverlay"))return;const m=document.createElement("div");m.id="productModalOverlay";m.className="productModalOverlay";m.innerHTML=`<div class="productModal" role="dialog" aria-modal="true" aria-labelledby="productModalName"><button class="productModalClose" aria-label="Close product details" onclick="closeProductModal()" type="button">×</button><div class="productModalGallery"><button class="galleryArrow left" aria-label="Previous photo" onclick="changeProductModalImage(-1)" type="button">‹</button><img id="productModalImage" src="assets/product-photo-pending.svg" alt="Product photo" onerror="this.onerror=null;this.src='assets/product-photo-pending.svg'"><button class="galleryArrow right" aria-label="Next photo" onclick="changeProductModalImage(1)" type="button">›</button><div id="productModalDots" class="productModalDots"></div></div><div class="productModalInfo"><span id="productModalCategory" class="categoryTag"></span><h2 id="productModalName"></h2><p id="productModalDescription"></p><div id="productModalVariantBox"></div><p id="productModalPrice" class="price"></p><p id="productModalStock" class="stockText"></p><div class="quantityRow modalQtyRow"><button class="qtyBtn" id="modalDecreaseQty" aria-label="Decrease quantity" type="button">−</button><div id="productModalQty" class="qtyDisplay">1</div><button class="qtyBtn" id="modalIncreaseQty" aria-label="Increase quantity" type="button">+</button></div><button id="productModalAddBtn" class="btn addBtn" type="button">Add to Cart</button></div></div>`;document.body.appendChild(m);document.getElementById("modalDecreaseQty").onclick=()=>decreaseProductQty(activeModalProductId);document.getElementById("modalIncreaseQty").onclick=()=>increaseProductQty(activeModalProductId);m.addEventListener("click",e=>{if(e.target.id==="productModalOverlay")closeProductModal()})}
function renderModalImage(p){const imgs=galleryImages(p),img=imgs[activeModalImageIndex]||imgs[0]||"assets/product-photo-pending.svg";document.getElementById("productModalImage").src=img;document.getElementById("productModalImage").alt=img==="assets/product-photo-pending.svg"?"Photo pending":p.name;document.getElementById("productModalDots").innerHTML=imgs.map((_,i)=>`<button class="${i===activeModalImageIndex?'active':''}" onclick="setProductModalImage(${i})" aria-label="View photo ${i+1}" type="button"></button>`).join("")}
let modalTrigger=null;window.openProductModal=id=>{modalTrigger=document.activeElement;const viewed=products.find(x=>String(x.id)===String(id));if(viewed)rememberViewed(viewed);ensureModal();activeModalProductId=id;activeModalImageIndex=0;refreshProductModal();document.getElementById("productModalOverlay").classList.add("show");document.querySelector(".productModalClose")?.focus()};window.closeProductModal=()=>{document.getElementById("productModalOverlay")?.classList.remove("show");activeModalProductId=null;modalTrigger?.focus?.()};window.changeProductModalImage=d=>{const p=products.find(x=>String(x.id)===String(activeModalProductId));if(!p)return;const imgs=galleryImages(p);activeModalImageIndex=(activeModalImageIndex+d+imgs.length)%imgs.length;renderModalImage(p)};window.setProductModalImage=i=>{const p=products.find(x=>String(x.id)===String(activeModalProductId));if(!p)return;activeModalImageIndex=i;renderModalImage(p)};window.refreshProductModal=()=>{const p=products.find(x=>String(x.id)===String(activeModalProductId));if(!p)return;const v=getSelectedVariant(p),q=getSelectedQuantity(p.id),a=shoppingAvailability(p,v),price=a.price,enquiry=["enquiry","preorder"].includes(a.kind),label=p.variantLabel||"Option";document.getElementById("productModalCategory").textContent=categoryLabel(catalogueCategory(p));document.getElementById("productModalName").textContent=v?`${p.name} - ${v.name}`:p.name;document.getElementById("productModalDescription").textContent=p.productNote||p.description||"Fresh, affordable and reliable groceries from Biserry Groceries.";document.getElementById("productModalPrice").textContent=price>1?formatNaira(price):"Price being confirmed";document.getElementById("productModalStock").textContent=a.label;document.getElementById("productModalQty").textContent=q;document.getElementById("productModalVariantBox").innerHTML=p.hasVariants&&availableVariants(p).length?`<div class="variantBox"><label>Select ${esc(label)}</label><select onchange="selectVariant(${arg(p.id)},this.value)">${availableVariants(p).map(x=>`<option value="${esc(x.id)}" ${v?.id===x.id?"selected":""}>${esc(x.name)} — ${Number(x.price)>1?formatNaira(Number(x.price)):"Price being confirmed"}</option>`).join("")}</select></div>`:(p.packSize?`<p class="productPackSize">Size: ${esc(p.packSize)}</p>`:"");const btn=document.getElementById("productModalAddBtn");btn.disabled=!enquiry&&!canRequestOrder(a);btn.textContent=a.kind==="unpriced"?"Price unavailable":enquiry?(readRequestList().some(r=>r.productId===String(p.id)&&r.variantId===String(v?.id||""))?"View my list":"Add to price list"):a.kind==="unavailable"?"Out of stock":`Add ${q} to cart`;btn.onclick=()=>{if(enquiry)requestAvailability(p.id);else{addToCart(p.id);refreshProductModal()}};renderModalImage(p)};

async function submitFarmersMarket(e){e.preventDefault();const data={customerName:document.getElementById("fmName").value.trim(),customerPhone:document.getElementById("fmPhone").value.trim(),deliveryAddress:document.getElementById("fmAddress").value.trim(),shoppingList:document.getElementById("fmList").value.trim(),budgetRange:document.getElementById("fmBudget").value.trim(),preferredDeliveryDate:document.getElementById("fmDate").value,notes:document.getElementById("fmNotes").value.trim(),status:"New",createdAt:serverTimestamp()};try{await addDoc(collection(db,"farmers_market_requests"),data);toast("Market list submitted");const msg=encodeURIComponent(`Farmers Market Request\nName: ${data.customerName}\nPhone: ${data.customerPhone}\nAddress: ${data.deliveryAddress}\nBudget: ${data.budgetRange}\nDate: ${data.preferredDeliveryDate}\nList: ${data.shoppingList}\nNotes: ${data.notes}`);const primary=`https://wa.me/${BUSINESS.whatsapp}?text=${msg}`,backup=`https://wa.me/${BUSINESS.backupWhatsapp}?text=${msg}`;const actions=document.getElementById("fmWhatsAppActions"),primaryLink=document.getElementById("fmPrimaryWhatsApp"),backupLink=document.getElementById("fmBackupWhatsApp");if(primaryLink)primaryLink.href=primary;if(backupLink)backupLink.href=backup;if(actions)actions.style.display="block";window.open(primary,"_blank","noopener");farmersMarketForm.reset()}catch(err){alert("Request failed: "+err.message)}}

document.querySelectorAll(".catalogueSourceBtn").forEach(btn=>btn.addEventListener("click",async ()=>{
  const next=btn.dataset.source;
  if(!Object.hasOwn(SECTION_LABELS,next)||next===currentSource)return;
  clearTimeout(searchTimer);activeSearchRequest++;sectionEpoch++;
  currentSource=next;currentCategory="all";remoteSearchResults=null;productLoading=false;catalogueLoadFailed=false;
  if(searchInput)searchInput.value="";
  const status=document.getElementById("catalogueSearchStatus");if(status)status.textContent="Search by name, brand or size.";
  const cached=sectionPages.get(next);
  productLoading=!cached;
  products=cached?.products||[];productCursor=cached?.productCursor||null;productCatalogueExhausted=cached?.productCatalogueExhausted||false;
  updateSourceUi();renderCategoryFilters();renderProducts();renderFeatured();updateLoadMoreButton();
  const url=new URL(location.href);url.searchParams.set("source",currentSource);url.searchParams.delete("category");url.searchParams.delete("q");
  history.replaceState({}, "", url);
  if(!cached){productLoading=false;await loadProducts();}
}));
categoryFilters?.addEventListener("click",event=>{
  const b=event.target.closest(".filter");
  if(!b||!categoryFilters.contains(b))return;
  currentCategory=b.dataset.category||"all";
  const url=new URL(location.href);url.searchParams.set("source",currentSource);if(currentCategory==="all")url.searchParams.delete("category");else url.searchParams.set("category",currentCategory);history.replaceState({},"",url);
  renderCategoryFilters();
  categoryFilters.querySelector(`[data-category="${CSS.escape(currentCategory)}"]`)?.focus({preventScroll:true});
  renderProducts();
});
searchInput?.addEventListener("input",()=>{
  const term=normalizeSearch(searchInput.value);
  clearTimeout(searchTimer);activeSearchRequest++;remoteSearchResults=null;
  const url=new URL(location.href);if(term)url.searchParams.set("q",searchInput.value.trim());else url.searchParams.delete("q");history.replaceState({},"",url);
  if(term.length<2){
    remoteSearchResults=null;
    const status=document.getElementById("catalogueSearchStatus");
    if(status)status.textContent=term?"Type at least 2 characters to search this collection.":"Search this collection.";
    renderProducts();
    return;
  }
  renderProducts();
  searchTimer=setTimeout(()=>searchFullCatalogue(term),250);
});document.getElementById("clearSearch")?.addEventListener("click",()=>{searchInput.value="";searchInput.dispatchEvent(new Event("input"));searchInput.focus()});clearCartBtn?.addEventListener("click",()=>{cart=[];saveCart();renderCart()});floatingCartBtn?.addEventListener("click",openMiniCart);bottomCartBtn?.addEventListener("click",openMiniCart);closeMiniCartBtn?.addEventListener("click",closeMiniCart);miniCartOverlay?.addEventListener("click",closeMiniCart);if(!document.body.dataset.customerPage){mobileMenuBtn?.addEventListener("click",()=>{mainNav?.classList.toggle("open");mobileMenuBtn.setAttribute("aria-expanded",String(mainNav?.classList.contains("open")))});mainNav?.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>{mainNav?.classList.remove("open");mobileMenuBtn?.setAttribute("aria-expanded","false")}));}farmersMarketForm?.addEventListener("submit",submitFarmersMarket);

export function getCartForCheckout(){return cart.map(safeCartItem)}export function getCartSubtotalForCheckout(){return subtotal()}export function getCartTotalForCheckout(){return subtotal()}export function clearCartAfterOrder(){cart=[];saveCart();renderCart()}
function ensureCustomerNavigation(){const mainNav=document.getElementById("mainNav");if(!mainNav)return;if(!mainNav.querySelector('a[href="dispatch.html"]')){const link=document.createElement("a");link.href="dispatch.html";link.textContent="Dispatch";mainNav.appendChild(link)}if(!mainNav.querySelector('a[href="account.html"]')){const link=document.createElement("a");link.href="account.html";link.textContent="Account";mainNav.appendChild(link)}}
ensureCustomerNavigation();
initHeroSlider();applyUrlCategory();updateSourceUi();if(productGrid||featuredGrid){try{immediateCatalogue=(await checkoutConfiguration()).immediate}catch{immediateCatalogue=true;}await loadProducts();if(searchInput&&normalizeSearch(searchInput.value).length>=2)searchFullCatalogue(searchInput.value)}renderCart();
