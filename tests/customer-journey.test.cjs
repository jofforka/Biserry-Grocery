const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const policy=import("../js/journey-policy.js"),list=import("../js/list-requests.js"),root=path.resolve(__dirname,".."),origin="https://biserrygrocery.com";
test("each inside page has one visible labelled back control and consistent five shopping routes",()=>{
 for(const page of ["shop.html","shopping-planner.html","farmers-market.html","cart.html","checkout.html","track-order.html","order-success.html","payment.html","account.html","partners.html","shopping-help.html","dispatch.html","dispatch-track.html","offline.html","food-savings.html"]){
  const s=fs.readFileSync(path.join(root,page),"utf8");
  assert.equal((s.match(/id="customerBack"/g)||[]).length,1,page);
  assert.equal((s.match(/class="customerBottomNav"/g)||[]).length,1,page);
  assert.match(s,/css\/customer-journey\.css/);assert.match(s,/js\/customer-shell\.js/);
  for(const t of ["Home","Shop","My list","Cart","Orders"])assert.match(s,new RegExp("<span>"+t+"</span>"));
 }
});
test("back destinations preserve shop filters, never follow off-site or completed-order history",async()=>{
 const {safeRoute,backRoute}=await policy;
 assert.equal(safeRoute("https://evil.test/shop.html",origin),"");
 assert.equal(safeRoute(origin+"/shop.html?source=fresh&category=meat&q=chicken&next=https://evil.test",origin),"shop.html?source=fresh&category=meat&q=chicken");
 assert.equal(backRoute({url:origin+"/cart.html",origin,referrer:origin+"/shop.html?source=fresh&category=meat&q=chicken"}).href,"shop.html?source=fresh&category=meat&q=chicken");
 assert.equal(backRoute({url:origin+"/shopping-planner.html#requests",origin,lastShop:"shopping-planner.html#basket",lastBrowse:"shop.html?source=fresh&q=chicken"}).href,"shop.html?source=fresh&q=chicken");
 assert.equal(backRoute({url:origin+"/order-success.html?order=abc123",origin,referrer:origin+"/checkout.html"}).href,"track-order.html?order=abc123");
 assert.equal(backRoute({url:origin+"/payment.html?order=abc123",origin,referrer:"https://evil.test/pay"}).href,"track-order.html?order=abc123");
 assert.equal(backRoute({url:origin+"/farmers-market.html",origin,referrer:origin+"/shopping-planner.html#meals"}).href,"shopping-planner.html#meals");
});
test("one exact enquiry list handles distinct sizes and strips no data into a paid cart",async()=>{
 const {addRequestLine,readRequestList,changeRequestQuantity,markRequestsSent,REQUEST_KEY}=await list;
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 const a={productId:"chicken",variantId:"one",name:"Chicken",unit:"1 kg",quantity:1};
 const b={...a,variantId:"two",unit:"2 kg",quantity:1};
 assert.equal(addRequestLine(a,storage).ok,true);assert.equal(addRequestLine(a,storage).already,true);
 assert.equal(addRequestLine(b,storage).ok,true);const rows=readRequestList(storage);assert.equal(rows.length,2);
 assert.equal(changeRequestQuantity(rows[0].id,3,storage),true);
 assert.equal(changeRequestQuantity(rows[0].id,-1,storage),false);
 markRequestsSent([{name:"Chicken",unit:"1 kg",quantity:3}],storage);
 assert.equal(readRequestList(storage).length,1);assert.equal(readRequestList(storage)[0].unit,"2 kg");
 assert.equal(data.has("biserryCart"),false);assert.ok(data.has(REQUEST_KEY));
});
