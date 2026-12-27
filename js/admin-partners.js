import {protectAdminPage} from "./admin-auth.js";
import {db,collection,doc,getDocs,runTransaction,serverTimestamp} from "./firebase-service.js";
import {slug,partnerProfile,assertUnchangedCommercialTerms,canPublishPartner,offerDraft,publicPartner,publicOffer,confirmedSale,nextSettlement,displayMoney} from "./partner-marketplace.js";
const $=id=>document.getElementById(id), status=$("partnerStatus");
let accounts=[], selected=null, working=false;
const dataText=id=>$(id).value;
const checked=id=>$(id).checked;
const setValue=(id,value)=>$(id).value=value??"";
const setChecked=(id,value)=>$(id).checked=value===true;
const accountRef=id=>doc(db,"partnerAccounts",id);
const directoryRef=id=>doc(db,"partnerDirectory",id);
const offerRef=(id,oid)=>doc(db,"partnerAccounts",id,"offers",oid);
const publishedRef=(id,rev,oid)=>doc(db,"partnerDirectory",id,"revisions",rev,"offers",oid);
const saleRef=(id,sid)=>doc(db,"partnerAccounts",id,"sales",sid);
const saleKeyRef=(domain,sid)=>doc(db,"partnerSaleKeys",domain,"orders",sid);
const immutableInputIds=["sellerDomain","partnerMode","tracking","trackingParameter","trackingCode","commissionPercent","agreementRef"];
function notify(v){status.textContent=v}
function cell(tr,v){const td=document.createElement("td");td.textContent=String(v??"");tr.append(td);return td}
function button(parent,text,action){const b=document.createElement("button");b.type="button";b.className="btn outline small";b.textContent=text;b.addEventListener("click",action);parent.append(b);return b}
function resetOffer(){ $("offerForm").reset();$("offerId").disabled=false; }
function resetProfile(){ selected=null;for(const input of immutableInputIds)$(input).disabled=false;$("partnerForm").reset();$("partnerId").disabled=false;$("partnerDetails").hidden=true;$("approvePartner").disabled=true;$("disablePartner").disabled=true;$("profileHeading").textContent="New partner profile";resetOffer(); }
function profileFromForm(){
 return partnerProfile({name:dataText("sellerName"),domain:dataText("sellerDomain"),mode:dataText("partnerMode"),tracking:dataText("tracking"),trackingParameter:dataText("trackingParameter"),trackingCode:dataText("trackingCode"),commission:dataText("commissionPercent"),agreementRef:dataText("agreementRef"),integrationNote:dataText("integrationNote"),agreementConfirmed:checked("agreementConfirmed"),attributionConfirmed:checked("attributionConfirmed"),termsConfirmed:checked("termsConfirmed")});
}
async function run(action){
 if(working)return;
 working=true;
 try{await action()}catch(e){notify("Stopped: "+(e?.message||"Please retry."))}finally{working=false;}
}
async function reloadAccounts(){
 const snap=await getDocs(collection(db,"partnerAccounts"));
 accounts=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.name.localeCompare(b.name));
 const rows=$("partnerRows");rows.replaceChildren();
 for(const p of accounts){
  const tr=document.createElement("tr");cell(tr,p.name);cell(tr,p.domain);cell(tr,p.mode);cell(tr,p.state);
  button(cell(tr,""),"Manage",()=>run(async()=>{await select(p.id);notify(p.name+" profile loaded.")}));rows.append(tr);
 }
}
async function select(id){
 const p=accounts.find(x=>x.id===id);
 if(!p){resetProfile();return}
 selected=p;
 $("profileHeading").textContent="Manage "+p.name;
 setValue("partnerId",p.id);$("partnerId").disabled=true;setValue("sellerName",p.name);setValue("sellerDomain",p.domain);setValue("partnerMode",p.mode);setValue("tracking",p.tracking);setValue("trackingParameter",p.trackingParameter);setValue("trackingCode",p.trackingCode);setValue("commissionPercent",p.commissionBps==null?"":p.commissionBps/100);setValue("agreementRef",p.agreementRef);setValue("integrationNote",p.integrationNote);setChecked("agreementConfirmed",p.agreementConfirmed);setChecked("attributionConfirmed",p.attributionConfirmed);setChecked("termsConfirmed",p.termsConfirmed);
 for(const input of immutableInputIds)$(input).disabled=p.everPublished===true;
 $("approvePartner").disabled=p.state==="active" || !canPublishPartner(p);
 $("disablePartner").disabled=p.state!=="active";
 $("partnerDetails").hidden=false;
 $("offerContext").textContent=p.name+" · "+p.domain+" · "+p.state+" · "+(p.commissionBps==null?"Commission not agreed":(p.commissionBps/100)+"% agreed rate");
 resetOffer();$("saleForm").reset();
 await Promise.all([loadOffers(p),loadSales(p)]);
}
async function refresh(id,msg){await reloadAccounts();await select(id);notify(msg)}
$("newPartner").addEventListener("click",resetProfile);
$("resetOffer").addEventListener("click",resetOffer);
$("partnerForm").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
 const id=slug(dataText("partnerId")), p=profileFromForm(), wasSelected=selected?.id===id;
 if(wasSelected && selected.state==="active" && !confirm("Save these changes as a draft and unpublish this partner plus all offers?"))return;
 await runTransaction(db,async tx=>{
  const ref=accountRef(id), old=await tx.get(ref);
  if(old.exists() && !wasSelected) throw new Error("That partner ID already exists. Select Manage instead.");
  const previous=old.exists()?old.data():{};
  assertUnchangedCommercialTerms(previous,p);
  if(previous.state==="active" && selected?.state!=="active")throw new Error("Profile changed. Reload before editing.");
  tx.set(ref,{...p,state:"draft",revision:"",everPublished:previous.everPublished===true,updatedAt:serverTimestamp()});
  tx.delete(directoryRef(id));
 });
 await refresh(id,"Private draft saved. Public offers remain unavailable.");
})});
$("approvePartner").addEventListener("click",()=>run(async()=>{
 if(!selected || !confirm("Enable the saved referral profile? Only separately approved product listings will show publicly."))return;
 const id=selected.id,rev=crypto.randomUUID();
 await runTransaction(db,async tx=>{
  const ref=accountRef(id), snap=await tx.get(ref);
  if(!snap.exists() || snap.data().state==="active")throw new Error("Profile changed. Reload first.");
  const p=snap.data(), projection=publicPartner(p,rev);
  tx.update(ref,{state:"active",revision:rev,everPublished:true,updatedAt:serverTimestamp()});
  tx.set(directoryRef(id),projection);
 });
 await refresh(id,"Referral partner enabled. Review and publish offers individually.");
}));
$("disablePartner").addEventListener("click",()=>run(async()=>{
 if(!selected || !confirm("Pause the partner and hide every offer from customers? This retains all private records."))return;
 const id=selected.id;
 await runTransaction(db,async tx=>{
  const ref=accountRef(id), snap=await tx.get(ref);
  if(!snap.exists())throw new Error("Partner not found.");
  tx.update(ref,{state:"paused",revision:"",updatedAt:serverTimestamp()});
  tx.delete(directoryRef(id));
 });
 await refresh(id,"Partner paused; previous offers are no longer publicly readable.");
}));
async function loadOffers(p){
 const snap=await getDocs(collection(db,"partnerAccounts",p.id,"offers")), rows=$("offerRows");rows.replaceChildren();
 for(const d of snap.docs){
  const o=d.data(), live=p.state==="active"&&o.publishedRevision===p.revision;
  const tr=document.createElement("tr");cell(tr,o.name);cell(tr,o.category);cell(tr,live?"Published":"Private draft / paused");
  const actions=cell(tr,"");
  button(actions,"Edit",()=>{
   setValue("offerId",d.id);$("offerId").disabled=true;setValue("offerName",o.name);setValue("offerCategory",o.category);setValue("offerPath",o.path);setValue("offerDescription",o.description);setChecked("offerReviewed",o.reviewed);
   $("offerForm").scrollIntoView({behavior:"smooth",block:"start"});
  });
  if(p.state==="active"&&o.reviewed&&!live)button(actions,"Publish",()=>publishOffer(p.id,d.id));
  if(live)button(actions,"Pause",()=>pauseOffer(p.id,d.id));
  rows.append(tr);
 }
}
$("offerForm").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
 if(!selected)throw new Error("Select a saved partner profile.");
 const id=selected.id, oid=slug(dataText("offerId")), editing=$("offerId").disabled;
 await runTransaction(db,async tx=>{
  const [p,o]=await Promise.all([tx.get(accountRef(id)),tx.get(offerRef(id,oid))]);
  if(!p.exists())throw new Error("Partner not found.");
  if(o.exists()&&!editing)throw new Error("Offer ID already exists. Choose Edit first.");
  const account=p.data(), draft=offerDraft({name:dataText("offerName"),category:dataText("offerCategory"),path:dataText("offerPath"),description:dataText("offerDescription"),reviewed:checked("offerReviewed")},account);
  tx.set(offerRef(id,oid),{...draft,publishedRevision:"",updatedAt:serverTimestamp()});
  if(account.state==="active"&&account.revision)tx.delete(publishedRef(id,account.revision,oid));
 });
 await refresh(id,"Offer saved privately. Edits unpublish the offer until reviewed again.");
})});
function publishOffer(id,oid){run(async()=>{
 if(!confirm("Publish this reviewed offer on Biserry with external seller checkout?"))return;
 await runTransaction(db,async tx=>{
  const [p,o]=await Promise.all([tx.get(accountRef(id)),tx.get(offerRef(id,oid))]);
  if(!p.exists()||!o.exists()||p.data().state!=="active")throw new Error("Partner or offer is not approved for publication.");
  const account=p.data(), draft=o.data(), projection=publicOffer(draft,account);
  tx.update(offerRef(id,oid),{checkoutUrl:projection.checkoutUrl,publishedRevision:account.revision,updatedAt:serverTimestamp()});
  tx.set(publishedRef(id,account.revision,oid),projection);
 });
 await refresh(id,"Offer published. No order or payment was created.");
})}
function pauseOffer(id,oid){run(async()=>{
 if(!confirm("Pause this public offer?"))return;
 await runTransaction(db,async tx=>{
  const [p,o]=await Promise.all([tx.get(accountRef(id)),tx.get(offerRef(id,oid))]);
  if(!p.exists()||!o.exists())throw new Error("Record not found.");
  const account=p.data();
  tx.update(offerRef(id,oid),{publishedRevision:"",updatedAt:serverTimestamp()});
  if(account.revision)tx.delete(publishedRef(id,account.revision,oid));
 });
 await refresh(id,"Offer paused; private draft retained.");
})}
async function loadSales(p){
 const snap=await getDocs(collection(db,"partnerAccounts",p.id,"sales")), rows=$("saleRows"),summary=$("ledgerSummary");rows.replaceChildren();summary.replaceChildren();
 const sums={earned:0,settled:0,reversed:0};
 for(const d of snap.docs){
  const s=d.data();if(s.status in sums)sums[s.status]+=s.commissionKobo;
  const tr=document.createElement("tr");cell(tr,s.externalOrderRef);cell(tr,s.completedOn);cell(tr,displayMoney(s.eligibleKobo));cell(tr,s.commissionBps/100+"%");cell(tr,displayMoney(s.commissionKobo));cell(tr,s.status);
  const actions=cell(tr,"");
  if(s.status==="earned")button(actions,"Settle",()=>settlement(p.id,d.id,"settled"));
  if(s.status!=="reversed")button(actions,"Reverse",()=>settlement(p.id,d.id,"reversed"));
  rows.append(tr);
 }
 for(const [label,value] of [["Verified due",sums.earned],["Reconciled as received",sums.settled],["Reversed / excluded",sums.reversed]]){const n=document.createElement("strong");n.textContent=label+": "+displayMoney(value);summary.append(n)}
}
$("saleForm").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
 if(!selected)throw new Error("Select a partner.");
 const id=selected.id, form={externalOrderRef:dataText("externalOrderRef"),completedOn:dataText("completedOn"),gross:dataText("gross"),eligible:dataText("eligible"),reportRef:dataText("reportRef"),verified:checked("saleVerified")};
 const preview=confirmedSale(form,selected);
 if(!confirm("Record "+displayMoney(preview.commissionKobo)+" as earned (not yet paid) for verified order "+preview.externalOrderRef+"?"))return;
 await runTransaction(db,async tx=>{
  const p=await tx.get(accountRef(id));if(!p.exists())throw new Error("Partner not found.");
  const sale=confirmedSale(form,p.data());
  if(sale.commissionBps!==preview.commissionBps)throw new Error("Commission agreement changed. Review the current rate before retrying.");
  const {id:sid,...body}=sale, ref=saleRef(id,sid), key=saleKeyRef(p.data().domain,sid);
  const [prior,claimed]=await Promise.all([tx.get(ref),tx.get(key)]);
  if(prior.exists()||claimed.exists())throw new Error("That seller's external order reference is already recorded, possibly in a different agreement profile.");
  tx.set(key,{partnerId:id,createdAt:serverTimestamp()});
  tx.set(ref,{...body,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
 });
 await refresh(id,"Verified commission recorded. No payment was made.");
})});
function settlement(id,sid,next){run(async()=>{
 const ref=prompt(next==="settled"?"Enter actual settlement/receipt evidence reference.":"Enter confirmed return, cancellation or reversal evidence reference.");
 if(!ref)return;
 await runTransaction(db,async tx=>{
  const target=saleRef(id,sid), snap=await tx.get(target);if(!snap.exists())throw new Error("Sale record not found.");
  tx.update(target,{...nextSettlement(snap.data(),next,ref),updatedAt:serverTimestamp()});
 });
 await refresh(id,"Commission ledger updated. No funds moved.");
})}
if(await protectAdminPage()){
 $("partnerAdmin").hidden=false;try{await reloadAccounts();notify(accounts.length+" private partner profile(s). New partners remain drafts until authorized and reviewed.")}catch(e){notify("Partner desk cannot load. Check authorized Firestore rules and connection: "+e.message)}
}
