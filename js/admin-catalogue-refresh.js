import {applyCountSnapshot} from "./order-reservation-policy.js";
import {protectAdminPage} from "./admin-auth.js";
import {db,collection,getDocs,doc,runTransaction,serverTimestamp} from "./firebase-service.js";
import {productSection} from "./catalogue-sections.js";
import {parseSupplierList,planCatalogueRefresh,catalogueFingerprint,masterCandidates} from "./catalogue-refresh-policy.js";
import {formatCsv} from "./fresh-price-policy.js";

const $=id=>document.getElementById(id), section=$("refreshSection"),listType=$("refreshListType"),markup=$("refreshMarkup"),rounding=$("refreshRounding"),supplier=$("refreshSupplier"),snapshotDate=$("refreshSnapshotDate"),validUntil=$("refreshValidUntil"),file=$("refreshFile"),pasted=$("refreshPaste"),status=$("refreshStatus"),issues=$("refreshIssues"),table=$("refreshPreview"),retire=$("refreshRetire"),retireDetails=$("refreshRetireDetails"),complete=$("confirmCompleteList"),publish=$("publishRefresh"),preview=$("previewRefresh");
const money=v=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(v);
const template=["name","option","sku","variantSku","productId","variantId","category","wholesaleCost","quantity","available","markupPct","sellingPrice","createNew"];
let plan=null,sourceRows=null,options=null,busy=false,masterIndexPromise=null;
function loadMasterIndex(){if(!masterIndexPromise)masterIndexPromise=fetch("../assets/product-search-index.json?v=20261227").then(r=>{if(!r.ok)throw Error("Master catalogue unavailable");return r.json()}).then(d=>Array.isArray(d.products)?d.products:[]).catch(()=>{masterIndexPromise=null;return []});return masterIndexPromise;}
function reset(){
  plan=null;sourceRows=null;options=null;complete.checked=false;publish.disabled=true;
  issues.replaceChildren();table.replaceChildren();retire.replaceChildren();retireDetails.hidden=true;
}
function textItem(parent,text){const li=document.createElement("li");li.textContent=text;parent.append(li)}
function setStatus(s){status.textContent=s}
function sync(){publish.disabled=busy||!plan||plan.errors.length>0||!complete.checked;}
function downloadCsv(name,rows){
 const url=URL.createObjectURL(new Blob([formatCsv(rows)],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function readCatalogue(){
 const snap=await getDocs(collection(db,"products"));
 return snap.docs.map(d=>({id:d.id,...d.data()}));
}
function render(result){
 issues.replaceChildren();table.replaceChildren();retire.replaceChildren();retireDetails.hidden=true;
 for(const row of result.matched||[]){
  const tr=document.createElement("tr");
  for(const v of [row.name+(row.option?" • "+row.option:""),money(row.cost),(row.priorPrice===null?"New":money(row.priorPrice))+" → "+money(row.retail),row.grossProfit==null?"—":money(row.grossProfit)+" • "+row.grossMarginPct+"% margin",!row.available?"Retired":row.mode==="preorder"?"Pre-order · confirm first":row.quantity===null?"Enquiry; stock not confirmed":row.quantity+" packs",row.kind]){
   const td=document.createElement("td");td.textContent=v;tr.append(td);
  }
  table.append(tr);
 }
 if(result.errors.length){for(const err of result.errors)textItem(issues,err);setStatus("No changes applied. Correct "+result.errors.length+" issue(s) before publishing.");return;}
 for(const r of result.retire)textItem(retire,r.name);
 retireDetails.hidden=!result.retire.length;
 setStatus(result.activeBefore+" currently active → "+result.published+" products listed. "+result.retire.length+" existing active products will be deactivated. Unlisted variants will be inactive; "+result.newItems.length+" catalogue candidates or explicitly new products will be added.");
}
const changeInputs=[section,listType,markup,rounding,supplier,snapshotDate,validUntil,file,pasted];
for(const e of changeInputs)e.addEventListener("input",()=>{if(plan){reset();setStatus("List or pricing settings changed; review the new selection.")}});
complete.addEventListener("change",sync);
$("downloadRefreshTemplate").addEventListener("click",()=>downloadCsv("biserry-price-list-template.csv",[template]));
$("downloadCatalogueTemplate").addEventListener("click",async()=>{
 try{
  const all=await readCatalogue(),items=all.filter(p=>productSection(p)===section.value),refs=masterCandidates(await loadMasterIndex(),section.value,all);
  const rows=items.flatMap(p=>(p.hasVariants?(p.variants||[]):[null]).map(v=>[p.name,v?.name||p.packSize||"",p.sku||"",v?.sku||"",p.id,v?.id||"",p.category||"","","","","","",""]));
  const referenceRows=refs.map(m=>[m.n,"",m.k||"","","","",m.c,"","","","","",""]);
  downloadCsv("biserry-"+section.value+"-catalogue-template.csv",[template,...rows,...referenceRows]);
 }catch(e){setStatus(e.message)}
});
preview.addEventListener("click",async()=>{
 reset();busy=true;preview.disabled=true;setStatus("Checking complete list against the catalogue…");
 try{
  const content=file.files[0]?await file.files[0].text():pasted.value;
  sourceRows=parseSupplierList(content);
  if(listType.value!=="complete")throw new Error("Select a complete current supplier snapshot. Partial updates cannot retire unlisted stock; use Products or the Fresh & Frozen pricing desk.");
  if(!snapshotDate.value)throw new Error("Enter the date the supplier confirmed the stock list.");
  options={snapshotDate:snapshotDate.value,validUntil:validUntil.value,section:section.value,markupPct:markup.value,roundingStep:Number(rounding.value),supplier:supplier.value.trim(),masterIndex:await loadMasterIndex()};
  plan=planCatalogueRefresh(await readCatalogue(),sourceRows,options);
  render(plan);
 }catch(e){setStatus(e.message);plan=null;}
 finally{busy=false;preview.disabled=false;sync()}
});
publish.addEventListener("click",async()=>{
 if(!plan||plan.errors.length||!complete.checked||busy)return;
 if(!confirm("Replace "+(plan.section==="fresh"?"Fresh Food":"Groceries & Provisions")+" availability with this complete list? "+plan.published+" products will be active and "+plan.retire.length+" existing listings will be deactivated."))return;
 busy=true;preview.disabled=true;sync();changeInputs.forEach(e=>e.disabled=true);complete.disabled=true;setStatus("Rechecking prices and inventory before an atomic publish…");
 try{
   if(listType.value!=="complete")throw new Error("Complete list not confirmed.");
   const latest=planCatalogueRefresh(await readCatalogue(),sourceRows,options);
   if(latest.errors.length||JSON.stringify(latest)!==JSON.stringify(plan))throw new Error("The catalogue changed since preview. Review the latest list before publishing.");
   const refreshRef=doc(collection(db,"catalogueRefreshes"));
   const created=plan.newItems.map(n=>({item:n,ref:doc(collection(db,"products"))}));
   await runTransaction(db,async tx=>{
     const all=[...plan.updates,...plan.retire];
     const snaps=await Promise.all(all.map(r=>tx.get(doc(db,"products",r.id))));
     for(let i=0;i<all.length;i++){
       const r=all[i],snap=snaps[i];
       if(!snap.exists()||catalogueFingerprint(snap.data())!==r.fingerprint)throw new Error("A product changed while publishing. Nothing was committed; review again.");

     }
     const time=serverTimestamp();
     const currentById=new Map(all.map((r,i)=>[r.id,snaps[i].data()]));
     for(const u of plan.updates){
       const stockPatch=applyCountSnapshot(currentById.get(u.id),u.patch);
       tx.update(doc(db,"products",u.id),{...stockPatch,catalogueRevision:refreshRef.id,updatedAt:time});
       tx.set(doc(db,"productOperations",u.id),{...u.privateData,lastRefreshId:refreshRef.id,updatedAt:time},{merge:true});
     }
     for(const d of plan.retire)tx.update(doc(db,"products",d.id),{isActive:false,updatedAt:time});
     for(const {item,ref} of created){
       tx.set(ref,{...item.publicData,catalogueRevision:refreshRef.id,createdAt:time,updatedAt:time});
       tx.set(doc(db,"productOperations",ref.id),{...item.privateData,lastRefreshId:refreshRef.id,updatedAt:time});
     }
     tx.set(refreshRef,{section:plan.section,supplier:plan.supplier,markupPct:plan.markupPct,roundingStep:plan.roundingStep,snapshotDate:plan.snapshotDate,validUntil:plan.validUntil,activeBefore:plan.activeBefore,activeAfter:plan.published,retired:plan.retire.length,newProducts:created.length,createdAt:time});
   });
   const count=plan.published,retired=plan.retire.length;reset();file.value="";pasted.value="";
   setStatus("Published "+count+" confirmed listings and deactivated "+retired+" products. Other collection unchanged.");
 }catch(e){reset();setStatus("Refresh stopped: "+e.message);}
 finally{busy=false;preview.disabled=false;changeInputs.forEach(e=>e.disabled=false);complete.disabled=false;sync()}
});
if(!await protectAdminPage()){changeInputs.forEach(e=>e.disabled=true);preview.disabled=true;publish.disabled=true;}
