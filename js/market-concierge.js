import {readRequestList,markRequestsSent} from "./list-requests.js";
import {auth,authReady,onAuthStateChanged,db,collection,query,where,limit,getDocs,doc,getDoc,addDoc,updateDoc,serverTimestamp} from "./firebase-service.js";
import {BUSINESS} from "./firebase-config.js";
import {validateConciergeLines,money,quoteIsOpen} from "./retention-policy.js";
const el=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,action,cls="retentionButton")=>{const n=node("button",text,cls);n.type="button";n.addEventListener("click",action);return n};
let account=null,epoch=0,busy=false;
const type=new URLSearchParams(location.search).get("type");
if(["bulk","business"].includes(type))el("requestKind").value=type;
function requestKind(){const kind=el("requestKind").value;el("recurringFields").hidden=kind==="market";if(kind==="market"){el("fmFrequency").value="One-time";el("fmOrganisation").value="";}}
requestKind();el("requestKind").addEventListener("change",requestKind);
function applyFulfillment(){const delivery=el("fmFulfillment").value==="Delivery";el("marketAddress").hidden=!delivery;el("fmAddress").required=delivery;if(!delivery)el("fmAddress").value="";}
el("fmFulfillment").addEventListener("change",applyFulfillment);
function row(data={}){
  const box=el("requestLines");if(box.children.length>=30)return;
  const line=node("div",undefined,"conciergeLine"),labels=[["Item","text",120,"lineName",data.name||""],["Qty","number",0,"lineQty",data.quantity||1],["Unit","text",40,"lineUnit",data.unit||""]];
  for(const [label,type,maxLength,cls,value] of labels){
    const wrap=node("div",undefined,cls),l=node("label",label),input=node("input");input.type=type;input.required=true;input.value=value;input.setAttribute("aria-label",label+" for requested item");if(maxLength)input.maxLength=maxLength;else{input.min="1";input.max="10000";input.step="1"};l.append(input);wrap.append(l);line.append(wrap);
  }
  const remove=button("×",()=>{line.remove();if(!box.children.length)row()});remove.setAttribute("aria-label","Remove requested item");
  line.append(remove);box.append(line);
}
const requestParams=new URLSearchParams(location.search),requestedItem=requestParams.get("item"),fromList=requestParams.get("from")==="list";
const draftRows=fromList?readRequestList():[];
if(draftRows.length)draftRows.forEach(row);else row(requestedItem?{name:requestedItem.slice(0,120)}:{});el("addRequestLine").addEventListener("click",()=>row());
const getLines=()=>validateConciergeLines([...el("requestLines").children].map(line=>({name:line.querySelector(".lineName input").value,quantity:line.querySelector(".lineQty input").value,unit:line.querySelector(".lineUnit input").value})));
function signedInPrompt(){
  el("conciergeAccount").textContent=account?"Signed-in request: you'll be able to review your own quotes here.":"Guest request: keep your reference and confirm your quote directly with Biserry. Sign in first for online quote review.";
}
el("marketRequest").addEventListener("submit",async e=>{
  e.preventDefault();if(busy)return;busy=true;el("requestSubmit").disabled=true;el("fmResult").textContent="Saving your request…";el("fmWhatsAppActions").hidden=true;
  try{
    await authReady;
    if(!el("fmConsent").checked)throw new Error("Acknowledge the request details before sending.");
    const items=getLines(),name=el("fmName").value.trim(),phone=el("fmPhone").value.trim(),fulfillment=el("fmFulfillment").value,address=fulfillment==="Delivery"?el("fmAddress").value.trim():"Pickup";
    if(name.length<2||phone.replace(/\D/g,"").length<7||!address)throw new Error("Enter a valid name, phone number and delivery address (or select pickup).");
    const data={customerName:name,customerPhone:phone,deliveryAddress:address,shoppingList:items.map(i=>i.quantity+" "+i.unit+" — "+i.name).join("\n"),budgetRange:el("fmBudget").value.trim(),preferredDeliveryDate:el("fmDate").value,notes:el("fmNotes").value.trim(),status:"New",createdAt:serverTimestamp(),customerUid:auth.currentUser?.uid||null,requestKind:el("requestKind").value,requestLines:items,fulfillment,frequency:el("fmFrequency").value,organisation:el("fmOrganisation").value.trim(),version:2};
    const ref=await addDoc(collection(db,"farmers_market_requests"),data);
    el("fmResult").textContent="Request saved. Reference: "+ref.id+". No payment has been taken.";
    if(fromList)markRequestsSent(items);
    try{sessionStorage.setItem("biserryLastQuoteReference",ref.id)}catch{};const lastQuote=el("guestQuoteReference");if(lastQuote){lastQuote.hidden=false;lastQuote.textContent="Your last request reference: "+ref.id+". Keep this reference to ask Biserry for an update.";}
    const next=document.createElement("a");next.href="farmers-market.html#my-quotes";next.className="retentionButton secondary";next.textContent="View my price requests";el("fmResult").append(document.createElement("br"),next);
    const msg=encodeURIComponent("Hello Biserry, I submitted a market quote request. Reference: "+ref.id);
    el("fmPrimaryWhatsApp").href="https://wa.me/"+BUSINESS.whatsapp+"?text="+msg;
    el("fmWhatsAppActions").hidden=false;el("marketRequest").reset();el("requestLines").replaceChildren();row();requestKind();applyFulfillment();
    if(account)loadQuotes();
  }catch(e){el("fmResult").textContent=e?.message?.includes("permission")?"Could not submit the request. Please try again or contact Biserry.":e?.message||"Could not submit; please try again.";}
  finally{busy=false;el("requestSubmit").disabled=false;}
});
function renderQuotes(rows,user){
  const box=el("myQuotes");box.replaceChildren();
  if(!rows.length){box.append(node("p","No signed-in market requests yet."));return;}
  for(const r of rows){
    const card=node("article",undefined,"quoteCard");
    card.append(node("strong","Request "+r.id),node("p",String(r.status||"New")+" · "+String(r.requestKind||"Market")));
    if(r.quoteId&&Array.isArray(r.quoteLines)){
      const lines=node("ul");
      for(const i of r.quoteLines)lines.append(node("li",i.quantity+" "+i.unit+" × "+i.name+" — "+money(i.lineTotal)));
      card.append(lines,node("p","Items: "+money(r.quoteSubtotal)+" · Delivery: "+money(r.quoteDeliveryFee)),node("strong","Quoted total: "+money(r.quoteTotal)));
      if(r.quoteNote)card.append(node("p",r.quoteNote));
      const expiry=r.quoteExpiresAt?.toDate?.()??new Date(r.quoteExpiresAt?.seconds*1000||r.quoteExpiresAt);
      if(!Number.isNaN(expiry.getTime()))card.append(node("p","Quote valid until "+expiry.toLocaleString("en-NG",{timeZone:"Africa/Lagos",dateStyle:"medium",timeStyle:"short"})+" (Lagos time)."));
      card.append(node("p","Quote response: "+String(r.quoteResponse||"Pending")));
      if(quoteIsOpen(r)){
        const actions=node("div",undefined,"retentionActions"),result=node("p");
        for(const [label,answer] of [["Accept quote","Accepted"],["Decline","Declined"]]){
          const b=button(label,async()=>{
            if(auth.currentUser?.uid!==user.uid)return;
            if(!confirm(answer==="Accepted"?"Accept this exact quote? No payment will be taken. Biserry will confirm fulfilment and payment separately.":"Decline this quote?"))return;
            actions.querySelectorAll("button").forEach(b=>b.disabled=true);
            try{
              const snap=await getDoc(doc(db,"farmers_market_requests",r.id));
              if(!snap.exists()||snap.data().quoteId!==r.quoteId||!quoteIsOpen(snap.data()))throw new Error("Quote changed or expired.");
              await updateDoc(doc(db,"farmers_market_requests",r.id),{quoteResponse:answer,quoteRespondedAt:serverTimestamp(),respondedQuoteId:r.quoteId});
              result.textContent="Response recorded.";await loadQuotes();
            }catch{result.textContent="Response was not recorded. Refresh to check the current quote.";actions.querySelectorAll("button").forEach(b=>b.disabled=false);}
          },answer==="Declined"?"retentionButton secondary":"retentionButton");actions.append(b);
        }card.append(actions,result);
      }else if(r.quoteResponse==="Pending"&&r.status==="Quoted")card.append(node("p","This quote has expired. Contact Biserry for a new quote."));
    }else card.append(node("p","Biserry will review your item list and prepare a quote."));
    if(r.orderRef){card.append(node("p","Linked order: "+String(r.orderRef)));}
    box.append(card);
  }
}
async function loadQuotes(){
  const user=account,turn=++epoch,box=el("myQuotes");box.replaceChildren();
  if(!user){const a=node("a","Sign in to My Biserry","retentionButton secondary");a.href="account.html";box.append(node("p","Guest quotes are confirmed directly with Biserry using your reference."),a);return}
  box.append(node("p","Loading your private requests…"));
  try{
    const snap=await getDocs(query(collection(db,"farmers_market_requests"),where("customerUid","==",user.uid),where("version","==",2),limit(50)));
    if(turn!==epoch||auth.currentUser?.uid!==user.uid)return;
    renderQuotes(snap.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)),user);
  }catch{if(turn===epoch){box.replaceChildren(node("p","Could not load private quotes. Try again or contact Biserry with your request reference."));}}
}
el("refreshQuotes").addEventListener("click",loadQuotes);
onAuthStateChanged(auth,u=>{account=u;signedInPrompt();loadQuotes()});

const receipt=el("guestQuoteReference");if(receipt){try{const ref=sessionStorage.getItem("biserryLastQuoteReference");if(ref&&/^[A-Za-z0-9_-]{1,128}$/.test(ref)){receipt.hidden=false;receipt.textContent="Your last request reference: "+ref+". Keep this reference and ask Biserry for an update, or sign in for your own account requests."}}catch{}}

function quoteMode(){
 const mode=location.hash==="#my-quotes"?"my-quotes":"request";
 for(const n of document.querySelectorAll("[data-quote-panel]"))n.hidden=n.dataset.quotePanel!==mode;
 for(const a of document.querySelectorAll("[data-quote-mode]")){const active=a.dataset.quoteMode===mode;a.classList.toggle("current",active);if(active)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");}
}
quoteMode();window.addEventListener("hashchange",quoteMode);
