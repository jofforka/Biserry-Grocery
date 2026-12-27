import {protectAdminPage} from "./admin-auth.js";
import {db,collection,query,where,getDocs,doc,runTransaction,serverTimestamp} from "./firebase-service.js";
import {parseCsv,planFreshPriceRows,applyFreshPricePlan,exportPricingRows,formatCsv,PRICE_HEADERS} from "./fresh-price-policy.js";
const $=id=>document.getElementById(id), status=$("pricingStatus"), preview=$("pricingPreview"), file=$("pricingFile"), download=$("downloadPricing"), inspect=$("previewPricing"), apply=$("applyPricing");
let products=[], plan=[];
const money=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(n);
function message(s){status.textContent=s}
function clear(){plan=[];preview.replaceChildren();apply.disabled=true}
async function load(){
  const snap=await getDocs(query(collection(db,"products"),where("storefrontSection","==","fresh")));
  products=snap.docs.map(d=>({id:d.id,...d.data()}));
  message(products.length+" fresh products available for pricing review. Download a fresh template before each update.");
  download.disabled=false;inspect.disabled=false;
}
download.addEventListener("click",()=>{
  const blob=new Blob([formatCsv([PRICE_HEADERS,...exportPricingRows(products)])],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="biserry-fresh-price-update.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
file.addEventListener("change",clear);
inspect.addEventListener("click",async()=>{
  clear();
  try{
    if(!file.files[0])throw new Error("Choose the edited CSV first.");
    plan=planFreshPriceRows(products,parseCsv(await file.files[0].text()));
    for(const change of plan){
      const tr=document.createElement("tr");
      for(const text of [change.name+(change.option?" • "+change.option:""),change.supplierCost===null?"Unchanged":money(change.supplierCost),money(change.previousPrice)+" → "+(change.sellingPrice===null?"Unchanged":money(change.sellingPrice)),change.previousQuantity+" → "+(change.availableQuantity===null?"Unchanged":change.availableQuantity)]){
        const td=document.createElement("td");td.textContent=text;tr.append(td);
      }
      preview.append(tr);
    }
    message(plan.length?plan.length+" option/price rows ready for approval.":"No changes requested.");
    apply.disabled=!plan.length;
  }catch(e){message(e.message)}
});
apply.addEventListener("click",async()=>{
  if(!plan.length||!confirm("Apply "+plan.length+" reviewed pricing rows? No product will be newly published."))return;
  apply.disabled=true;inspect.disabled=true;download.disabled=true;file.disabled=true;
  let done=0;
  try{
    const groups=new Map();
    for(const c of plan){if(!groups.has(c.productId))groups.set(c.productId,[]);groups.get(c.productId).push(c)}
    for(const [id,changes] of groups){
      await runTransaction(db,async tx=>{
        const ref=doc(db,"products",id),privateRef=doc(db,"productOperations",id);
        const [p,ops]=await Promise.all([tx.get(ref),tx.get(privateRef)]);
        if(!p.exists())throw new Error("Product no longer exists.");
        if(Number(p.data().reservedStock||0)>0)throw new Error("This product has active reservations; wait for settlement before replacing its price/stock snapshot.");
        const result=applyFreshPricePlan(p.data(),ops.exists()?ops.data():{},changes);
        if(result.publicChanged)tx.update(ref,{...result.publicData,updatedAt:serverTimestamp()});
        tx.set(privateRef,{...result.privateData,lastPriceListUpdate:serverTimestamp(),updatedAt:serverTimestamp()},{merge:true});
      });
      done+=changes.length;
    }
    clear();file.value="";await load();message(done+" reviewed rows saved. Retail and availability are updated; costs remain private.");
  }catch(e){clear();await load().catch(()=>{});message("Stopped after "+done+" rows; download a new sheet before retrying. "+e.message)}
  finally{inspect.disabled=false;download.disabled=false;file.disabled=false;}
});
if(await protectAdminPage())await load().catch(e=>message("Pricing desk could not load: "+e.message));
