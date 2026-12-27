import {auth,authReady,onAuthStateChanged,db,collection,query,where,limit,startAfter,getDocs,doc,getDoc,runTransaction,serverTimestamp} from "./firebase-service.js";
import {liveOptions,referenceOptions,money,itemKey,toRefs,reconcileRefs,mergeCart,recipes,matchIngredient} from "./retention-policy.js";
const el=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,action,cls="retentionButton")=>{const b=node("button",text,cls);b.type="button";b.addEventListener("click",action);return b};
const key="biserryPlannerListsV1",cartKey="biserryCart";
const read=(key,fallback=[])=>{try{const d=JSON.parse(localStorage.getItem(key)||"null");return Array.isArray(d)?d:fallback}catch{return fallback}};
let options=[],references=[],refs=[],saved=[],account=null,recipe=recipes[0],ready=false,authKnown=false,ownerEpoch=0,busy=false;
const status=t=>el("plannerResult").textContent=t;
function setPermissions(){
  el("plannerAddCart").disabled=!ready||busy||!refs.length;
  el("savePlanner").disabled=!ready||!authKnown||busy||!refs.length;
}
function optionLookup(i){return options.find(o=>o.cartId===itemKey(i.productId,i.variantId))}
function add(o){
  if(!o)return;
  const id=itemKey(o.productId,o.variantId),before=refs.find(i=>itemKey(i.productId,i.variantId)===id);
  if(before){if(before.quantity>=o.stock){status("This pack has reached its currently listed stock.");return;}before.quantity++;}
  else refs.push(...toRefs([o]));
  status(o.name+" added to your plan.");
  renderBasket();
}
function renderProducts(){
  const wrap=el("plannerProducts");wrap.replaceChildren();
  if(!ready){wrap.append(node("p","The catalogue is temporarily unavailable. Please refresh to try again."));return}
  const tokens=el("plannerSearch").value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches=options.filter(i=>tokens.every(t=>i.name.toLowerCase().includes(t))),suggestions=references.filter(i=>tokens.every(t=>i.name.toLowerCase().includes(t)));
  for(const o of matches.slice(0,18)){
    const card=node("article",undefined,"plannerProduct"),img=node("img"),desc=node("div");
    img.src=o.imageUrl||"assets/logo.png";img.alt="";img.loading="lazy";img.addEventListener("error",()=>{if(!img.dataset.fallback){img.dataset.fallback="1";img.src="assets/logo.png"}});
    desc.append(node("strong",o.name),node("p",money(o.price)+" per listed pack"));
    card.append(img,desc,button("Add",()=>add(o)));wrap.append(card);
  }
  if(!matches.length)wrap.append(node("p",tokens.length?"No confirmed orderable matches. Request a quote for reference items below.":"There are no confirmed orderable listings to plan from yet. Reference items may be requested for quote."));
  for(const o of suggestions.slice(0,Math.max(0,18-matches.length))){
    const card=node("article",undefined,"plannerProduct"),img=node("img"),desc=node("div"),a=node("a","Get quote","retentionButton secondary");
    img.src=o.imageUrl||"assets/logo.png";img.alt="";img.loading="lazy";
    desc.append(node("strong",o.name),node("p",o.availabilityLabel+(o.price>1?" · Reference "+money(o.price):"")));
    a.href="farmers-market.html?item="+encodeURIComponent(o.name);card.append(img,desc,a);wrap.append(card);
  }
  if(matches.length+suggestions.length>18)wrap.append(node("p","Showing 18 matches. Search to narrow the list."));
}
function renderBasket(){
  const box=el("plannerBasket");box.replaceChildren();
  const v=reconcileRefs(refs,options);
  if(!refs.length)box.append(node("p","No items yet. Search or choose a meal."));
  for(const i of refs){
    const p=optionLookup(i),line=node("div",undefined,"basketLine"),desc=node("div"),input=node("input");
    desc.append(node("strong",p?.name||i.name),node("p",p?money(p.price)+" / pack"+(i.quantity>p.stock?" · Only "+p.stock+" currently listed":""):"Not currently orderable"));
    input.type="number";input.min="1";input.max=String(p?.stock||10000);input.step="1";input.value=String(i.quantity);input.setAttribute("aria-label","Quantity for "+(p?.name||i.name));
    input.addEventListener("change",()=>{const n=Number(input.value);if(Number.isSafeInteger(n)&&n>=1&&n<=Number(input.max)){i.quantity=n;renderBasket()}else {input.value=String(i.quantity);status("Enter a whole quantity within available stock.");}});
    const remove=button("×",()=>{refs=refs.filter(x=>x!==i);renderBasket()},"basketRemove");remove.setAttribute("aria-label","Remove "+(p?.name||i.name));
    line.append(desc,input,remove);box.append(line);
  }
  el("plannerTotal").textContent=money(v.total);
  const budget=Number(el("budget").value);
  el("budgetSummary").textContent=!(budget>0)?(refs.length?"Planned items: "+money(v.total):"Add products to calculate your basket."):budget>=v.total?money(budget-v.total)+" left before delivery charges":money(v.total-budget)+" over budget before delivery charges";
  el("plannerFreshness").textContent=!ready?"Price/stock check unavailable.":v.misses.length||v.adjusted.length?"Only presently orderable quantities are in the subtotal. Review unavailable items and shortages.":"Current listed prices and stock. Availability remains subject to checkout confirmation.";
  setPermissions();
}
function renderMeals(){
  const tabs=el("mealTabs");tabs.replaceChildren();
  for(const r of recipes){const b=button(r.title,()=>{recipe=r;renderMeals()},"mealTab");b.setAttribute("aria-pressed",String(recipe.id===r.id));tabs.append(b);}
  const box=el("mealIngredients");box.replaceChildren();
  for(const [label,terms] of recipe.ingredients){
    const section=node("div",undefined,"mealIngredient"),sel=node("select");
    const matches=ready?matchIngredient(options,terms):[];
    sel.setAttribute("aria-label","Choose "+label);const ph=node("option",matches.length?"Choose an available pack":"No current pack listed");ph.value="";sel.append(ph);
    for(const v of matches){const op=node("option",v.name+" · "+money(v.price));op.value=v.cartId;sel.append(op);}
    const b=button("Add ingredient",()=>{const p=options.find(x=>x.cartId===sel.value);if(p)add(p)});b.disabled=true;
    sel.addEventListener("change",()=>{b.disabled=!sel.value});
    section.append(node("strong",label),sel,b);box.append(section);
  }
}
async function getCatalogue(){
  const all=[];let cursor;
  // Cap at 600 listings to protect the free-tier read budget; the Shop retains its full search path.
  for(let pages=0;pages<4;pages++){
    const snap=await getDocs(query(collection(db,"products"),where("isActive","==",true),...(cursor?[startAfter(cursor)]:[]),limit(150)));
    all.push(...snap.docs.map(d=>({...d.data(),id:d.id})));
    if(snap.docs.length<150)break;
    cursor=snap.docs[snap.docs.length-1];
  }
  return all;
}
async function refreshSelected(){
  const ids=[...new Set(refs.map(x=>x.productId))];
  const result=await Promise.all(ids.map(async id=>{
    try{const snap=await getDoc(doc(db,"products",id));return snap.exists()?{...snap.data(),id}:null}
    catch(e){if(e?.code==="permission-denied")return null;throw e}
  }));
  options=options.filter(o=>!ids.includes(o.productId)).concat(liveOptions(result.filter(Boolean)));references=references.filter(o=>!ids.includes(o.productId)).concat(referenceOptions(result.filter(Boolean)));
  renderProducts();renderBasket();renderMeals();
}
el("plannerSearch").addEventListener("input",renderProducts);
el("budget").addEventListener("input",renderBasket);
el("plannerAddCart").addEventListener("click",async()=>{
  if(busy||!ready)return;
  busy=true;setPermissions();status("Rechecking prices and exact packs…");
  try {
    await refreshSelected();
    const existing=read(cartKey),result=reconcileRefs(refs,options,existing);
    if(!result.lines.length){status("No available quantity can be added. Your existing cart remains unchanged.");return;}
    localStorage.setItem(cartKey,JSON.stringify(mergeCart(existing,result.lines)));
    status("Added "+result.lines.length+" available product/pack lines. "+(result.misses.length||result.adjusted.length?"Some unavailable or excess quantities were not added. ":"")+"Existing cart preserved.");
    const a=node("a"," Review cart");a.href="cart.html";el("plannerResult").append(a);
  }catch{status("Could not verify current prices and stock. No items were added to your cart.");}
  finally{busy=false;setPermissions();}
});
function renderSaved(){
  const box=el("plannerSaved");box.replaceChildren();
  if(!saved.length)box.append(node("p","No lists saved yet."));
  saved.forEach((l,index)=>{
    const card=node("article",undefined,"savedCard"),heading=node("strong",String(l.name||"Shopping list"));
    const rows=Array.isArray(l.items)?l.items:[];
    card.append(heading,node("p",rows.length+" exact product/pack lines"+(Number(l.budget)>0?" · Budget "+money(l.budget):"")));
    const actions=node("div",undefined,"retentionActions");
    actions.append(button("Load into planner",()=>{if(refs.length&&!confirm("Replace this planner's current selections? Your shopping cart will not change."))return;refs=toRefs(rows);el("budget").value=Number(l.budget)>0?String(l.budget):"";el("listName").value=l.name||"";renderBasket();el("basket").scrollIntoView({block:"start"});status("Saved list loaded. Review today's listed availability and price.");}),button("Delete",async()=>{
      if(!confirm("Delete this saved list?"))return;
      try {await persistLists(list=>list.filter((x,i)=>l.id?x.id!==l.id:!(i===index&&x.name===l.name)));}catch{status("Could not delete your saved list. Try again.");}
    },"retentionButton secondary"));card.append(actions);box.append(card);
  });
}
async function loadSaved(user){
  const epoch=++ownerEpoch;account=user;authKnown=true;saved=[];renderSaved();setPermissions();
  if(!user){el("plannerScope").textContent="Guest lists stay only in this browser. Sign in to save lists to your account.";saved=read(key);renderSaved();return}
  el("plannerScope").textContent="Signed-in lists are private to your Biserry account (visible to store administrators for service support).";
  try{const snap=await getDoc(doc(db,"customers",user.uid));if(epoch!==ownerEpoch)return;const d=snap.exists()?snap.data():{};saved=Array.isArray(d.savedLists)?d.savedLists:[];renderSaved()}
  catch{if(epoch===ownerEpoch){el("plannerScope").textContent="Account lists could not be loaded. Try refreshing.";}}
}
async function persistLists(transform){
  const user=account,epoch=ownerEpoch;
  if(!user){const next=transform(read(key)).slice(-20);localStorage.setItem(key,JSON.stringify(next));saved=next;renderSaved();return;}
  const ref=doc(db,"customers",user.uid);
  const next=await runTransaction(db,async t=>{
    const snap=await t.get(ref);const data=snap.exists()?snap.data():{};const list=Array.isArray(data.savedLists)?data.savedLists:[];
    const updated=transform(list).slice(-20);t.set(ref,{savedLists:updated,updatedAt:serverTimestamp()},{merge:true});return updated;
  });
  if(epoch===ownerEpoch){saved=next;renderSaved();}
}
el("savePlanner").addEventListener("click",async()=>{
  if(busy||!refs.length||!authKnown)return;
  const name=el("listName").value.trim();if(!name){status("Enter a list name.");el("listName").focus();return}
  busy=true;setPermissions();
  try{const l={id:crypto.randomUUID(),name:name.slice(0,80),items:toRefs(refs).slice(0,100),budget:Math.max(0,Number(el("budget").value)||0),createdAt:new Date().toISOString()};await persistLists(list=>[...list,l]);status("Shopping list saved. It does not create an order or charge you.")}
  catch{status("The list could not be saved. Your current selections remain here.")}
  finally{busy=false;setPermissions();}
});
onAuthStateChanged(auth,u=>loadSaved(u));
(async()=>{try{const products=await getCatalogue();options=liveOptions(products);references=referenceOptions(products);ready=true}catch{status("Unable to load the catalogue. No cached prices will be sold.")}renderProducts();renderBasket();renderMeals();await authReady;})()
