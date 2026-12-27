import { protectAdminPage } from "./admin-auth.js";
import { db, collection, getDocs, getDoc, doc, runTransaction, query, orderBy, serverTimestamp } from "./firebase-service.js";
import {quotePrice,money,quoteIsOpen} from "./retention-policy.js";
const el=id=>document.getElementById(id);
const table=el("farmersRequestsTable"),esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
let rows=[],selected=null,busy=false;
const status=text=>el("deskStatus").textContent=text;
function normalizePhone(phone){let p=String(phone||"").replace(/\D/g,"");if(/^0\d{10}$/.test(p))p="234"+p.slice(1);return /^\d{10,16}$/.test(p)?p:"";}
function renderList(){
  table.replaceChildren();
  if(!rows.length){table.innerHTML='<tr><td colspan="6">No requests yet.</td></tr>';return}
  rows.forEach(r=>{
    const tr=node("tr");
    for(const t of [String(r.customerName||"")+"\n"+String(r.customerPhone||""),String(r.requestKind||"market")+"\n"+String(r.organisation||"")+"\n"+String(r.frequency||""),String(r.shoppingList||""),String(r.budgetRange||"")+"\n"+String(r.preferredDeliveryDate||""),String(r.status||"New")+(r.quoteResponse?" · "+r.quoteResponse:"")]){
      const td=node("td",t);td.style.whiteSpace="pre-line";tr.append(td);
    }
    const td=node("td"),b=node("button","Open request","btn small");b.type="button";b.addEventListener("click",()=>openDesk(r.id));td.append(b);tr.append(td);table.append(tr);
  })
}
async function loadRequests(){
  try { const snap=await getDocs(query(collection(db,"farmers_market_requests"),orderBy("createdAt","desc")));rows=snap.docs.map(d=>({...d.data(),id:d.id}));renderList();}
  catch(error){table.innerHTML='<tr><td colspan="6">Could not load private requests: '+esc(error.message)+'</td></tr>';}
}
function addRow(data={}){
  const box=el("quoteRows");if(box.children.length>=30)return;
  const line=node("div",undefined,"quoteAdminRow");line.style.cssText="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin:6px 0";
  for(const [label,cls,type,value] of [["Item","quoteName","text",data.name||""],["Qty","quoteQty","number",data.quantity||1],["Unit","quoteUnit","text",data.unit||""],["Price per unit (₦)","quotePrice","number",data.unitPrice||""]]){
    const wrap=node("label",label),input=node("input");wrap.style.flex=cls==="quoteName"?"2 1 130px":"1 1 90px";input.className=cls;input.type=type;input.required=true;input.value=value;
    if(type==="number"){input.step="1";input.min="1";input.max=cls==="quoteQty"?"10000":"10000000"}else input.maxLength=cls==="quoteName"?120:40;
    wrap.append(input);line.append(wrap);
  }
  const b=node("button","Remove","retentionButton secondary");b.type="button";b.addEventListener("click",()=>{line.remove();el("confirmQuoteDetails").checked=false;});line.append(b);box.append(line);
}
function collect(){
  return quotePrice([...el("quoteRows").children].map(r=>({name:r.querySelector(".quoteName").value,quantity:r.querySelector(".quoteQty").value,unit:r.querySelector(".quoteUnit").value,unitPrice:r.querySelector(".quotePrice").value})),el("quoteDelivery").value);
}
function review(){
  try{const q=collect();el("quoteReview").textContent=q.lines.map(i=>i.quantity+" "+i.unit+" × "+i.name+": "+money(i.lineTotal)).join("\n")+"\nItems: "+money(q.subtotal)+" · Delivery: "+money(q.deliveryFee)+"\nTotal: "+money(q.total);return q}
  catch(e){el("quoteReview").textContent=e.message;return null}
}
function quoteShare(r){
  const valid=Boolean(r.quoteId && Array.isArray(r.quoteLines));
  el("quoteShare").hidden=!valid;if(!valid)return;
  const expiry=r.quoteExpiresAt?.toDate?.()??new Date(r.quoteExpiresAt?.seconds*1000||r.quoteExpiresAt);
  const msg="Biserry quote for request "+r.id+"\nQuote "+r.quoteId+"\n"+r.quoteLines.map(i=>i.quantity+" "+i.unit+" × "+i.name+": "+money(i.lineTotal)).join("\n")+"\nDelivery: "+money(r.quoteDeliveryFee)+"\nTotal: "+money(r.quoteTotal)+"\n"+(!Number.isNaN(expiry.getTime())?"Valid until "+expiry.toLocaleString("en-NG",{timeZone:"Africa/Lagos"})+" Lagos time\n":"")+(r.quoteNote||"")+"\n"+(r.version===2&&r.customerUid?"Review and accept or decline in your account: https://biserrygrocery.com/farmers-market.html#my-quotes":"Reply with the quote ID to accept or decline.")+"\nAcceptance is not payment confirmation.";
  el("quoteMessage").value=msg;const phone=normalizePhone(r.customerPhone),a=el("quoteWhatsApp");a.hidden=!phone||!quoteIsOpen(r);if(phone&&quoteIsOpen(r))a.href="https://wa.me/"+phone+"?text="+encodeURIComponent(msg);else a.removeAttribute("href");
}
async function openDesk(id){
  const snap=await getDoc(doc(db,"farmers_market_requests",id));if(!snap.exists())return;
  selected={...snap.data(),id};const r=selected;el("quoteDesk").hidden=false;
  el("quoteDeskTitle").textContent="Request "+id;el("requestSummary").textContent=[r.customerName,r.customerPhone,r.deliveryAddress,r.fulfillment,r.requestKind,r.frequency,r.organisation,r.preferredDeliveryDate,r.budgetRange,r.notes,r.shoppingList].filter(Boolean).join(" · ");
  el("existingQuote").textContent=r.quoteId?"Current quote "+r.quoteId+" — "+money(r.quoteTotal)+" — "+r.status+" / "+r.quoteResponse:"No quote prepared";
  el("quoteRows").replaceChildren();
  const initial=Array.isArray(r.quoteLines)&&r.quoteLines.length?r.quoteLines:Array.isArray(r.requestLines)?r.requestLines:[];
  if(initial.length)initial.forEach(addRow);else addRow();
  el("quoteDelivery").value=r.quoteDeliveryFee??"";el("quoteNote").value=r.quoteNote||"";el("quoteExpiry").value="24";el("quoteReview").textContent="";
  el("confirmQuoteDetails").checked=false;el("confirmHandoff").checked=false;el("quoteHandoff").value=r.orderRef||"";
  const closed=["Confirmed","Delivered","Cancelled"].includes(r.status)||r.quoteResponse==="Accepted";
  el("quoteForm").hidden=closed;const guest=!(r.version===2&&r.customerUid)&&quoteIsOpen(r);
  el("guestAccepted").hidden=!guest;el("guestDeclined").hidden=!guest;
  el("nextRequestStatus").value=closed?(r.status==="Confirmed"?"Delivered":"Cancelled"):"Sourcing";
  quoteShare(r);status("");el("quoteDesk").scrollIntoView({block:"start"});
}
el("quoteRows").addEventListener("input",()=>{el("confirmQuoteDetails").checked=false;el("quoteReview").textContent=""});
for(const key of ["quoteDelivery","quoteNote","quoteExpiry"])el(key).addEventListener("input",()=>{el("confirmQuoteDetails").checked=false;el("quoteReview").textContent=""});
el("addQuoteRow").addEventListener("click",()=>{addRow();el("confirmQuoteDetails").checked=false});
el("previewQuote").addEventListener("click",review);
el("quoteForm").addEventListener("submit",async e=>{
  e.preventDefault();if(!selected||busy)return;const q=review();if(!q||!el("confirmQuoteDetails").checked){status("Review and confirm the quote details first.");return}
  busy=true;el("publishQuote").disabled=true;
  const selectedId=selected.id;
  try{
    const hours=Number(el("quoteExpiry").value);if(!Number.isSafeInteger(hours)||hours<1||hours>168)throw new Error("Choose a quote validity of 1–168 hours.");
    const note=el("quoteNote").value.trim();if(!note)throw new Error("Enter quote terms, substitutions or omissions, or state that no items were changed.");
    const ref=doc(db,"farmers_market_requests",selectedId),expected=selected.quoteId||null;
    const quoteId=crypto.randomUUID();
    await runTransaction(db,async tr=>{
      const snap=await tr.get(ref);if(!snap.exists())throw new Error("The request was removed.");
      const r=snap.data();if((r.quoteId||null)!==expected||r.quoteResponse==="Accepted"||["Confirmed","Delivered","Cancelled"].includes(r.status))throw new Error("This request has changed or closed; refresh first.");
      tr.update(ref,{status:"Quoted",quoteId,quoteLines:q.lines,quoteSubtotal:q.subtotal,quoteDeliveryFee:q.deliveryFee,quoteTotal:q.total,quoteNote:note,quoteResponse:"Pending",respondedQuoteId:null,quoteRespondedAt:null,quoteExpiresAt:new Date(Date.now()+hours*3600000),quoteCreatedAt:serverTimestamp(),updatedAt:serverTimestamp()});
    });
    await loadRequests();await openDesk(selectedId);status("Quote saved. No message or payment was sent automatically.");
  }catch(e){status(e.message||"Could not save quote.")}finally{busy=false;el("publishQuote").disabled=false;}
});
async function recordGuest(answer){
  if(!selected||busy||(selected.version===2&&selected.customerUid)||!quoteIsOpen(selected))return;
  if(!confirm("Record this guest's actual "+answer.toLowerCase()+" response for quote "+selected.quoteId+"? Only continue if verified directly with the customer."))return;
  busy=true;const id=selected.id,quoteId=selected.quoteId;
  try{
    const ref=doc(db,"farmers_market_requests",id);
    await runTransaction(db,async tr=>{const snap=await tr.get(ref),r=snap.data();if(!snap.exists()||(r.version===2&&r.customerUid)||r.quoteId!==quoteId||!quoteIsOpen(r))throw new Error("Quote changed or expired.");
      tr.update(ref,{quoteResponse:answer,quoteRespondedAt:serverTimestamp(),respondedQuoteId:quoteId,responseRecordedBy:"merchant-direct",updatedAt:serverTimestamp()})});
    await loadRequests();await openDesk(id);status("Verified guest response recorded.");
  }catch(e){status(e.message||"Could not record response.")}finally{busy=false;}
}
el("guestAccepted").addEventListener("click",()=>recordGuest("Accepted"));el("guestDeclined").addEventListener("click",()=>recordGuest("Declined"));
el("saveRequestStatus").addEventListener("click",async()=>{
  if(!selected||busy)return;
  const next=el("nextRequestStatus").value,id=selected.id,handoff=el("quoteHandoff").value.trim(),verified=el("confirmHandoff").checked;
  if(["Confirmed","Delivered"].includes(next)&&!verified){status("Verify the customer's actual acceptance or delivery before updating.");return}
  busy=true;
  try {
    const ref=doc(db,"farmers_market_requests",id);
    await runTransaction(db,async tr=>{
      const snap=await tr.get(ref);if(!snap.exists())throw new Error("Request no longer exists.");
      const r=snap.data();if(r.status==="Delivered"||r.status==="Cancelled")throw new Error("Closed request status cannot be changed here.");
      if(next==="Confirmed"&&(r.status!=="Quoted"||r.quoteResponse!=="Accepted"||r.respondedQuoteId!==r.quoteId||!handoff))throw new Error("An exact accepted quote and verified handoff/order reference are required.");
      if(next==="Delivered"&&(r.status!=="Confirmed"||!r.orderRef||!verified))throw new Error("Verify a confirmed and fulfilled request first.");
      if(next==="Sourcing"&&(r.quoteResponse==="Accepted"||r.status==="Confirmed"))throw new Error("Accepted requests cannot return to sourcing.");
      if(next==="Cancelled"&&!confirm("Cancel this request? Manually handle any payment/reconciliation separately."))throw new Error("No change made.");
      const update={status:next,updatedAt:serverTimestamp()};
      if(next==="Confirmed")update.orderRef=handoff;
      tr.update(ref,update);
    });
    await loadRequests();await openDesk(id);status("Request status updated. Payment records are unchanged.");
  }catch(e){status(e.message||"Could not update status.")}finally{busy=false;}
});
if(await protectAdminPage())await loadRequests();
