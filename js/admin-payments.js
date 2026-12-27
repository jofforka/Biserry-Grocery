import { protectAdminPage } from "./admin-auth.js";
import { db, collection, query, orderBy, limit, onSnapshot, doc, getDoc, setDoc, writeBatch, runTransaction, serverTimestamp } from "./firebase-service.js";
import { BUSINESS } from "./firebase-config.js";
import {validateOrderReview} from "./checkout-policy.js";
import {settleReservedStock} from "./order-reservation-policy.js";
protectAdminPage();

const table=document.getElementById("paymentsTable"),summary=document.getElementById("paymentQueueSummary"),settingsForm=document.getElementById("paymentSettingsForm"),alertsBtn=document.getElementById("enablePaymentAlerts");
const bankName=document.getElementById("bankName"),accountName=document.getElementById("accountName"),accountNumber=document.getElementById("accountNumber"),adminWhatsApp=document.getElementById("adminWhatsApp"),cloudinaryCloudName=document.getElementById("cloudinaryCloudName"),cloudinaryUploadPreset=document.getElementById("cloudinaryUploadPreset");
const money=v=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(v||0));
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const safeHttpsUrl=v=>{try{const u=new URL(String(v||""));return u.protocol==="https:"?u.href:""}catch{return""}};
let seenPending=new Set();

async function loadSettings(){
  const s=await getDoc(doc(db,"app_config","payment")),d=s.exists()?s.data():{};
  for(const [id,value] of [
    ["bankName",d.bankName||""],["accountName",d.accountName||""],["accountNumber",d.accountNumber||""],
    ["cloudinaryCloudName",d.cloudinaryCloudName||""],["cloudinaryUploadPreset",d.cloudinaryUploadPreset||""]
  ]){const el=document.getElementById(id);if(el)el.value=value;}
  if(adminWhatsApp)adminWhatsApp.value=BUSINESS.orderWhatsapp;
}

settingsForm?.addEventListener("submit",async e=>{
  e.preventDefault();
  await setDoc(doc(db,"app_config","payment"),{
    bankName:bankName.value.trim(),
    accountName:accountName.value.trim(),
    accountNumber:accountNumber.value.trim(),
    adminWhatsApp:BUSINESS.orderWhatsapp,
    backupWhatsApp:BUSINESS.backupWhatsapp,
    cloudinaryCloudName:cloudinaryCloudName.value.trim(),
    cloudinaryUploadPreset:cloudinaryUploadPreset.value.trim(),
    updatedAt:serverTimestamp()
  },{merge:true});
  alert("Payment settings saved.");
});

alertsBtn?.addEventListener("click",async()=>{
  if(!("Notification" in window))return alert("Browser notifications are not supported on this device.");
  const p=await Notification.requestPermission();
  alertsBtn.textContent=p==="granted"?"Browser Alerts Enabled":"Enable Browser Alerts";
});

async function validateOrderCommercials(order){
  if(order.paymentReady!==undefined){
    if(order.paymentReady!==true)throw new Error("Availability and handover must be accepted before verifying payment.");
    return validateOrderReview(order,{
      getProduct:async id=>{const snap=await getDoc(doc(db,"products",id));return snap.exists()?snap.data():null},
      getZone:async id=>{if(!id)return null;const snap=await getDoc(doc(db,"delivery_zones",id));return snap.exists()?snap.data():null}
    });
  }
  // Preserve validation of existing orders created before the new approval gate.
  let expected=0;
  const cache=new Map();
  for(const item of order.items||[]){
    const productId=String(item.productId||"").trim(),qty=Number(item.quantity||0);
    if(!productId||!Number.isFinite(qty)||qty<=0)throw new Error("Order contains an invalid product or quantity.");
    if(!cache.has(productId))cache.set(productId,await getDoc(doc(db,"products",productId)));
    const snap=cache.get(productId);
    if(!snap.exists())throw new Error("A product in this order no longer exists.");
    const p=snap.data();
    if(p.isActive!==true)throw new Error(`${p.name||"A product"} is no longer active.`);
    if(item.variantId){
      const v=(p.variants||[]).find(x=>String(x.id)===String(item.variantId)&&x.isActive!==false);
      if(!v)throw new Error(`${p.name||"A product"} option is no longer available.`);
      if(Number(v.price||0)!==Number(item.price||0))throw new Error(`${p.name||"A product"} price has changed.`);
      if(Number(v.stock||0)<qty)throw new Error(`Not enough stock for ${p.name||"a product"}.`);
      expected+=Number(v.price||0)*qty;
    }else{
      if(p.hasVariants)throw new Error(`${p.name||"A product"} now requires a size/option.`);
      if(Number(p.price||0)!==Number(item.price||0))throw new Error(`${p.name||"A product"} price has changed.`);
      if(Number(p.stock||0)<qty)throw new Error(`Not enough stock for ${p.name||"a product"}.`);
      expected+=Number(p.price||0)*qty;
    }
  }
  const storedProductTotal=Number(order.productTotal||0),deliveryFee=Number(order.deliveryFee||0),storedTotal=Number(order.total||0);
  if(expected!==storedProductTotal||expected+deliveryFee!==storedTotal)throw new Error("Order totals do not match the current catalogue.");
}

async function reviewReservedPayment(orderId,approved,reason,verifiedReference){
  const orderRef=doc(db,"orders",orderId),proofRef=doc(db,"paymentProofs",orderId),trackingRef=doc(db,"orderTracking",orderId),dispatchRef=doc(db,"dispatchRequests",orderId),queueRef=doc(db,"checkoutReservations",orderId);
  const reference=String(verifiedReference||"").trim().toUpperCase();
  if(approved&&(!reference||reference.length>150))throw new Error("Enter the bank-confirmed transaction reference to avoid duplicate approval.");
  const digest=approved?Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(reference)))).map(v=>v.toString(16).padStart(2,"0")).join(""):"";
  return runTransaction(db,async tx=>{
    const [o,p,dispatch,queue]=await Promise.all([tx.get(orderRef),tx.get(proofRef),tx.get(dispatchRef),tx.get(queueRef)]);
    if(!o.exists()||!p.exists())throw new Error("Order or proof missing.");
    const order=o.data(),proof=p.data();
    if(order.reservationState!=="Held"||order.orderStatus==="Cancelled"||order.paymentStatus==="Paid"||proof.status!=="Awaiting Verification")throw new Error("The reservation or payment is no longer eligible.");
    if(Number(proof.amount)!==Number(order.total))throw new Error("Transfer amount does not match the locked order total.");
    const expiry=order.reservationExpiresAt?.toDate?.()||order.reservationExpiresAt,submitted=proof.submittedAt?.toDate?.()||proof.submittedAt;
    if(approved&&(!(expiry instanceof Date)||!(submitted instanceof Date)||submitted>expiry))throw new Error("Payment proof arrived after the reservation expired. Reconcile manually; do not release.");
    let patches=null,referenceRef=null;
    if(approved){
      referenceRef=doc(db,"paymentReconciliations",digest);
      const used=await tx.get(referenceRef);if(used.exists())throw new Error("This verified bank reference was already used.");
      const ids=[...new Set(order.items.map(i=>i.productId))];
      const snaps=await Promise.all(ids.map(id=>tx.get(doc(db,"products",id))));
      patches=settleReservedStock(order,new Map(ids.map((id,i)=>[id,snaps[i].exists()?snaps[i].data():null])),{restore:false});
    }
    const now=serverTimestamp(),paymentStatus=approved?"Paid":"Rejected",deliveryReleaseStatus=approved?"Authorized":"Locked";
    if(approved){
      for(const [id,patch] of patches)tx.update(doc(db,"products",id),{...patch,updatedAt:now});
      tx.set(referenceRef,{orderId,confirmedAt:now});
      if(queue.exists())tx.delete(queueRef);
    }
    tx.update(proofRef,{status:approved?"Approved":"Rejected",...(approved?{}:{rejectionReason:reason}),reviewedAt:now,updatedAt:now});
    const patch={paymentStatus,deliveryReleaseStatus,paymentConfirmedAt:approved?now:null,updatedAt:now,...(approved?{reservationState:"Consumed",orderStatus:"Confirmed"}:{})};
    tx.update(orderRef,patch);
    tx.set(trackingRef,{paymentStatus,deliveryReleaseStatus,updatedAt:now,...(approved?{reservationState:"Consumed",orderStatus:"Confirmed"}:{})},{merge:true});
    if(dispatch.exists())tx.update(dispatchRef,{paymentStatus,deliveryReleaseStatus,updatedAt:now});
    return order;
  });
}

async function reviewPayment(orderId,approved,reason=""){
  const proofRef=doc(db,"paymentProofs",orderId),orderRef=doc(db,"orders",orderId),trackingRef=doc(db,"orderTracking",orderId),dispatchRef=doc(db,"dispatchRequests",orderId);
  const [proofSnap,orderSnap,dispatchSnap]=await Promise.all([getDoc(proofRef),getDoc(orderRef),getDoc(dispatchRef)]);
  if(!proofSnap.exists())throw new Error("Payment proof not found.");
  if(!orderSnap.exists())throw new Error("Order not found.");
  const proof=proofSnap.data(),order=orderSnap.data();
  if(order.reservationState){const bankRef=approved?prompt("Enter the unique reference from Biserry’s actual receiving-bank transaction (not merely a customer screenshot):",""):null;if(approved&&!bankRef)return Promise.reject(new Error("Bank verification reference required."));return reviewReservedPayment(orderId,approved,reason,bankRef);}
  if(proof.status!=="Awaiting Verification")throw new Error("This payment proof has already been reviewed.");
  if(Number(proof.amount||0)!==Number(order.total||0))throw new Error("Payment amount does not match the order total.");
  if(approved&&order.orderStatus==="Cancelled")throw new Error("Cancelled orders cannot be approved for release.");
  if(approved)await validateOrderCommercials(order);

  const batch=writeBatch(db),now=serverTimestamp();
  const paymentStatus=approved?"Paid":"Rejected",deliveryReleaseStatus=approved?"Authorized":"Locked";
  batch.update(proofRef,{
    status:approved?"Approved":"Rejected",
    ...(approved?{}:{rejectionReason:reason}),
    reviewedAt:now,updatedAt:now
  });
  batch.update(orderRef,{
    paymentStatus,deliveryReleaseStatus,
    paymentConfirmedAt:approved?now:null,
    updatedAt:now
  });
  batch.set(trackingRef,{paymentStatus,deliveryReleaseStatus,updatedAt:now},{merge:true});
  if(dispatchSnap.exists())batch.update(dispatchRef,{paymentStatus,deliveryReleaseStatus,updatedAt:now});
  await batch.commit();
  return order;
}

window.approvePayment=async orderId=>{
  if(!confirm("Confirm that this bank transfer has been received? This will authorize release of the order."))return;
  try{
    const order=await reviewPayment(orderId,true);
    alert(order.fulfillment==="Pickup"
      ?"Payment approved. The pickup order is now authorized for release."
      :"Payment approved. Delivery release is now authorized.");
  }catch(e){alert("Approval failed: "+e.message)}
};

window.rejectPayment=async orderId=>{
  const reason=prompt("Reason for rejection (optional):","")||"";
  try{
    await reviewPayment(orderId,false,reason);
    alert("Payment proof rejected. The order remains locked and the customer can submit a corrected proof.");
  }catch(e){alert("Rejection failed: "+e.message)}
};

function render(rows){
  const pending=rows.filter(x=>x.status==="Awaiting Verification");
  summary.textContent=`${pending.length} awaiting verification • ${rows.length} recent submissions`;
  table.innerHTML=rows.length?rows.map(p=>{
    const receipt=safeHttpsUrl(p.receiptUrl);
    return `<tr><td><strong>${esc(p.orderId)}</strong><br><small>${esc(p.submittedAt?.toDate?.()?.toLocaleString?.()||"")}</small></td><td><strong>${money(p.amount)}</strong></td><td>${esc(p.paymentReference||"Not supplied")}</td><td>${receipt?`<a class="editBtn" target="_blank" rel="noopener noreferrer" href="${esc(receipt)}">View Receipt</a>`:(p.receiptUrl?"Unsafe/invalid URL":"No image")}</td><td><span class="statusBadge">${esc(p.status||"")}</span>${p.rejectionReason?`<br><small>${esc(p.rejectionReason)}</small>`:""}</td><td>${p.status==="Awaiting Verification"?`<button class="editBtn" onclick="approvePayment('${p.orderId}')">Approve</button> <button class="deleteBtn" onclick="rejectPayment('${p.orderId}')">Reject</button>`:"Reviewed"}</td></tr>`;
  }).join(""):`<tr><td colspan="6"><div class="emptyState">No payment submissions yet.</div></td></tr>`;
  if("Notification" in window && Notification.permission==="granted"){
    for(const p of pending){
      if(!seenPending.has(p.orderId)){
        new Notification("New Biserry payment",{body:`${p.orderId} • ${money(p.amount)} awaiting verification`,icon:"../assets/logo.png"});
        seenPending.add(p.orderId);
      }
    }
  }else pending.forEach(p=>seenPending.add(p.orderId));
}

loadSettings().catch(console.warn);
const q=query(collection(db,"paymentProofs"),orderBy("submittedAt","desc"),limit(50));
onSnapshot(q,s=>render(s.docs.map(d=>({id:d.id,...d.data()}))),e=>{table.innerHTML=`<tr><td colspan="6">${esc(e.message)}</td></tr>`});
