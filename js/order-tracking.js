import {watchOrderStatus} from "./order-status-watch.js";
import {BUSINESS} from "./firebase-config.js";
const form=document.getElementById("trackOrderForm"),input=document.getElementById("trackOrderId"),result=document.getElementById("trackOrderResult"),empty=document.getElementById("trackOrderEmpty");
const deliverySteps=["Pending","Confirmed","Preparing","Dispatcher Assigned","Picked Up","On the Way","Arrived","Delivered"];
const pickupSteps=["Pending","Confirmed","Preparing","Delivered"];
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const money=v=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(v||0));
function normalizeStatus(s="Pending"){const x=String(s).toLowerCase().trim(),a={new:"Pending",pending:"Pending",confirmed:"Confirmed",processing:"Preparing",preparing:"Preparing",assigned:"Dispatcher Assigned","dispatcher assigned":"Dispatcher Assigned",pickedup:"Picked Up","picked up":"Picked Up",transit:"On the Way","on the way":"On the Way",arrived:"Arrived",delivered:"Delivered",cancelled:"Cancelled",canceled:"Cancelled"};return a[x]||s}
let currentWatcher=null;
async function track(id){
  const clean=id.trim();currentWatcher?.close();currentWatcher=null;
  empty.style.display="block";result.style.display="none";
  if(!/^[A-Za-z0-9_-]{1,150}$/.test(clean)){empty.textContent="Enter a valid Biserry order ID.";return;}
  empty.textContent="Checking your order…";
  currentWatcher=watchOrderStatus(clean,{
  onWaiting(){empty.style.display="block";result.style.display="none";empty.textContent="Checking your order… If your connection is interrupted, try Track Order again.";},
  onUnavailable(message){empty.style.display="block";result.style.display="none";empty.textContent=message;},
  onUpdate(o){
    const status=normalizeStatus(o.orderStatus),pickup=o.fulfillment==="Pickup",steps=pickup?pickupSteps:deliverySteps,idx=steps.indexOf(status),paid=o.paymentStatus==="Paid",release=o.deliveryReleaseStatus==="Authorized",cancelled=status==="Cancelled";
    const timeline=cancelled?`<div class="emptyState">This order is cancelled. Contact Biserry if you need help.</div>`:`<div class="orderTimeline">${steps.map((s,i)=>`<div class="orderStep ${i<idx?'done':i===idx?'current':''}"><div class="orderStepDot">${i<idx?'✓':i+1}</div><div><h4>${s==="Delivered"&&pickup?"Collected":s}</h4><p>${i===idx?'Current stage':i<idx?'Completed':'Waiting'}</p></div></div>`).join("")}</div>`;
    const expiry=o.reservationExpiresAt?.toMillis?.()??Date.parse(o.reservationExpiresAt),expired=o.reservationState==="Held"&&(!expiry||Date.now()>=expiry);
    const paymentNote=cancelled?"":expired&&!paid&&o.paymentStatus!=="Awaiting Verification"?'<div class="emptyState"><strong>Reservation expired.</strong><br>Do not transfer. Contact Biserry if you have already paid.</div>':o.paymentReady===false?'<div class="emptyState"><strong>Awaiting stock & handover confirmation.</strong><br>Do not transfer yet. Payment unlocks here automatically after Biserry confirms availability and handover.</div>':!paid
      ?o.paymentStatus==="Awaiting Verification"?'<div class="emptyState"><strong>Transfer proof received.</strong><br>Biserry is verifying the transfer. No further transfer is needed while this is pending.</div>'
      :`<div class="emptyState"><strong>${o.paymentReady===true?"Ready to pay":"Payment details for earlier order"}.</strong><br>${o.paymentReady===true?"Your order is confirmed for payment.":"Confirm availability and handover with Biserry before paying."}<br><br><a class="btn" href="payment.html?order=${encodeURIComponent(clean)}">Pay by bank transfer</a></div>`
      :`<div class="emptyState"><strong>Payment confirmed ✓</strong><br>${release?(pickup?"Payment release is authorized. Wait for Biserry to confirm that your order is ready for collection.":"Payment release is authorized; availability and handover are still subject to order confirmation."):"Release is still locked. Please contact Biserry."}</div>`;
    result.innerHTML=`<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap;margin-top:24px"><div><span class="sectionLabel">Order ${esc(clean)}</span><h3 style="margin:5px 0">Biserry order</h3></div><span class="premiumStatusPill">${esc(pickup&&status==="Delivered"?"Collected":status)}</span></div><div class="trackMeta"><div><small>Total</small><strong>${money(o.total)}</strong></div><div><small>Payment</small><strong>${esc(o.paymentStatus||"Unpaid")}</strong></div><div><small>Release</small><strong>${release?'Authorized':'Locked'}</strong></div></div>${paymentNote}${o.coldChainRequired===true?'<div class="emptyState">Frozen items require Biserry-arranged temperature-controlled handover. Do not request an independent rider.</div>':""}${timeline}<div style="display:flex;gap:10px;flex-wrap:wrap">${o.fulfillment==="Delivery"?(!cancelled&&o.paymentReady!==false&&o.coldChainRequired!==true?`<a class="btn" href="dispatch.html?order=${encodeURIComponent(clean)}">View Dispatchers</a>`:""):""}<button type="button" class="btn outline" id="refreshStatus">Refresh status</button><button type="button" class="btn outline" id="copyStatusLink">Copy tracking link</button><a class="btn outline" href="account.html">My Biserry</a><a class="btn outline" href="https://wa.me/${BUSINESS.whatsapp}" target="_blank" rel="noopener noreferrer">Get Help</a></div><p id="trackingFeedback" class="formNote" role="status"></p>`;
    empty.style.display="none";result.style.display="block";
    result.querySelector("#refreshStatus").addEventListener("click",()=>currentWatcher?.refresh());
    result.querySelector("#copyStatusLink").addEventListener("click",async()=>{const url=new URL(location.href);url.search="";url.searchParams.set("order",clean);const feedback=document.getElementById("trackingFeedback");try{await navigator.clipboard.writeText(url.href);feedback.textContent="Tracking link copied."}catch{feedback.textContent="Copy this link: "+url.href}});
  }});
}
form?.addEventListener("submit",e=>{e.preventDefault();track(input.value)});
const id=new URLSearchParams(location.search).get("order");if(id){input.value=id;track(id)}

const lastQuick=document.getElementById("lastOrderQuickLink");if(lastQuick){try{const id=JSON.parse(localStorage.getItem("biserryLastOrder")||"null")?.orderId;if(typeof id==="string"&&/^[A-Za-z0-9_-]{1,150}$/.test(id)){lastQuick.href="track-order.html?order="+encodeURIComponent(id);lastQuick.hidden=false;}}catch{}}
