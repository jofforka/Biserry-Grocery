import { db, doc, getDoc, setDoc, serverTimestamp } from "./firebase-service.js";
import { BUSINESS } from "./firebase-config.js";
const params=new URLSearchParams(location.search),orderId=params.get("order")||(()=>{try{return JSON.parse(localStorage.getItem("biserryLastOrder")||"null")?.orderId||""}catch{return ""}})();
const bankBox=document.getElementById("paymentBankDetails"),title=document.getElementById("paymentOrderTitle"),pill=document.getElementById("paymentStatusPill"),form=document.getElementById("paymentProofForm"),submitted=document.getElementById("paymentSubmitted"),track=document.getElementById("paymentTrackLink"),receipt=document.getElementById("paymentReceipt"),receiptHelp=document.getElementById("receiptHelp");
const money=v=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(v||0));
const releaseCopy=document.getElementById("paymentReleaseCopy");
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
let tracking=null,config=null,expiryTimer=null;
const reservationExpired=o=>o?.reservationState==="Held"&&(!(o.reservationExpiresAt?.toMillis?.()??Date.parse(o.reservationExpiresAt))||Date.now()>=(o.reservationExpiresAt?.toMillis?.()??Date.parse(o.reservationExpiresAt)));
const orderWhatsApp=document.getElementById("paymentOrderWhatsApp"),deadline=document.getElementById("reservationDeadline");
function offerOrderWhatsApp(){
  if(!orderWhatsApp)return;
  let saved;try{saved=JSON.parse(localStorage.getItem("biserryLastOrder")||"null")}catch{}
  const own=saved?.orderId===orderId?saved:null;
  const lines=(own?.items||[]).map(i=>i.name+" × "+i.quantity+" — "+money(i.price*i.quantity));
  const message=["BISERRY ORDER", "Order ID: "+orderId, ...(own?["Customer: "+own.customerName,"Phone: "+own.customerPhone,"Fulfilment: "+own.fulfillment,...(own.deliveryAddress?["Address: "+own.deliveryAddress]:[]),...lines]:[]),"Total: "+money(tracking.total),"Payment will be verified by Biserry."].join("\n");
  orderWhatsApp.href="https://wa.me/"+BUSINESS.orderWhatsapp+"?text="+encodeURIComponent(message);orderWhatsApp.hidden=false;
}

const hold=(label,message)=>{pill.textContent=label;bankBox.textContent=message;form.classList.add("hidden");};
async function boot(){
  form.classList.add("hidden");
  if(!/^[A-Za-z0-9_-]{1,150}$/.test(orderId)){hold("Order ID required","Open this page from your Biserry order confirmation or Track Order.");return;}
  track.href=`track-order.html?order=${encodeURIComponent(orderId)}`;title.textContent=`Order ${orderId}`;
  const ts=await getDoc(doc(db,"orderTracking",orderId));
  if(ts.metadata?.fromCache||ts.metadata?.hasPendingWrites){hold("Unable to verify order","Check your connection and reopen payment. Do not transfer yet.");return;}
  if(!ts.exists()){hold("Order not found","Check your order ID.");return;}
  tracking=ts.data();
  if(tracking.orderStatus==="Cancelled"){hold("Order cancelled","Do not make payment. Contact Biserry if you need help.");return}
  if(reservationExpired(tracking)){hold("Reservation expired","Do not transfer. Contact Biserry if you already paid.");return;}
  if(tracking.paymentReady===false){hold("Awaiting confirmation","Biserry must confirm stock, your request and handover before opening payment. Do not transfer yet. Check Track Order for an update.");return}
  if(tracking.paymentStatus==="Paid"){hold("Payment confirmed ✓",tracking.deliveryReleaseStatus==="Authorized"?"Payment verified. Wait for order preparation and handover confirmation.":"Transfer verified; product release is still locked. Contact Biserry.");return}
  if(tracking.paymentStatus==="Awaiting Verification"){hold("Awaiting Verification","Transfer proof received. Wait for Biserry to verify it; do not make another payment.");return;}
  const cs=await getDoc(doc(db,"app_config","payment"));if(cs.metadata?.fromCache||cs.metadata?.hasPendingWrites){hold("Payment details unavailable","Check your connection before transferring.");return}config=cs.exists()?cs.data():{};
  if(!config.bankName||!config.accountName||!config.accountNumber){hold("Payment information unavailable","Contact Biserry for payment instructions. Do not transfer to an unverified account.");return}
  pill.textContent=tracking.paymentStatus||"Unpaid";
  if(releaseCopy)releaseCopy.innerHTML=tracking.fulfillment==="Pickup"?"<strong>Pickup release:</strong> Locked until payment is confirmed.":"<strong>Delivery release:</strong> Locked until payment is confirmed.";
  bankBox.innerHTML=`<div class="trackMeta"><div><small>Amount</small><strong>${money(tracking.total)}</strong></div><div><small>Bank</small><strong>${esc(config.bankName)}</strong></div><div><small>Account Name</small><strong>${esc(config.accountName)}</strong></div><div><small>Account Number</small><strong style="font-size:1.3rem">${esc(config.accountNumber)}</strong></div></div>`;
  if(!config.cloudinaryCloudName||!config.cloudinaryUploadPreset){receipt.required=false;receiptHelp.textContent="Receipt image upload is not configured yet. Provide a transfer reference for manual verification.";}else receipt.required=true;
  if(tracking.reservationState==="Held"){
    const expiresAt=tracking.reservationExpiresAt?.toMillis?.()??Date.parse(tracking.reservationExpiresAt);
    if(deadline){deadline.hidden=false;deadline.textContent="Your items are reserved until "+new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}).format(new Date(expiresAt))+" (WAT). Pay and submit your reference before then.";}
    offerOrderWhatsApp();
    expiryTimer=setTimeout(()=>{hold("Reservation expired","Do not transfer. If you already paid, contact Biserry with your reference.");if(deadline)deadline.hidden=true;if(orderWhatsApp)orderWhatsApp.hidden=true;},Math.max(0,expiresAt-Date.now()));
  }
  form.classList.remove("hidden");
}
async function uploadReceipt(file){if(!file)return "";if(!config?.cloudinaryCloudName||!config?.cloudinaryUploadPreset)throw new Error("Receipt image upload has not been configured by Biserry admin.");const fd=new FormData();fd.append("file",file);fd.append("upload_preset",config.cloudinaryUploadPreset);fd.append("folder","biserry-payment-receipts");const res=await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudinaryCloudName)}/image/upload`,{method:"POST",body:fd});if(!res.ok)throw new Error("Receipt upload failed.");const data=await res.json();return data.secure_url||"";}
form?.addEventListener("submit",async e=>{e.preventDefault();if(!tracking)return;const btn=document.getElementById("submitPaymentProof");btn.disabled=true;btn.textContent="Submitting…";try{const current=await getDoc(doc(db,"orderTracking",orderId));if(current.metadata?.fromCache||current.metadata?.hasPendingWrites||!current.exists()||reservationExpired(current.data())||current.data().paymentReady===false||current.data().orderStatus==="Cancelled"||["Awaiting Verification","Paid"].includes(current.data().paymentStatus))throw new Error("The payment status has changed. Refresh the page before retrying.");if(Number(current.data().total)!==Number(tracking.total))throw new Error("Order total changed. Do not transfer again; contact Biserry.");let receiptUrl="";if(receipt.files?.[0])receiptUrl=await uploadReceipt(receipt.files[0]);const paymentReference=document.getElementById("paymentReference").value.trim();if(!receiptUrl&&!paymentReference)throw new Error("Add a transaction reference or upload your payment receipt.");await setDoc(doc(db,"paymentProofs",orderId),{orderId,amount:Number(tracking.total||0),paymentReference,receiptUrl,status:"Awaiting Verification",submittedAt:serverTimestamp(),updatedAt:serverTimestamp()},{merge:true});await setDoc(doc(db,"orderTracking",orderId),{paymentStatus:"Awaiting Verification",deliveryReleaseStatus:"Locked",updatedAt:serverTimestamp()},{merge:true});pill.textContent="Awaiting Verification";form.classList.add("hidden");submitted.classList.remove("hidden");const number=BUSINESS.orderWhatsapp,backupNumber=BUSINESS.backupWhatsapp;const msg=`Hello Biserry, I have submitted payment for order ${orderId}. Amount: ${money(tracking.total)}.${paymentReference?` Reference: ${paymentReference}.`:""}${receiptUrl?` Receipt: ${receiptUrl}`:""}`;submitted.innerHTML=`<div class="emptyState"><strong>Payment proof received.</strong><br>Biserry will verify your transfer. Delivery release remains locked until approval.<br><br><a class="btn" target="_blank" rel="noopener" href="https://wa.me/${number}?text=${encodeURIComponent(msg)}">Notify Biserry on WhatsApp</a> <a class="btn outline" target="_blank" rel="noopener" href="https://wa.me/${backupNumber}?text=${encodeURIComponent(msg)}">Send Backup Copy</a> <a class="btn outline" href="track-order.html?order=${encodeURIComponent(orderId)}">Track Order</a></div>`;}catch(err){alert(err.message);btn.disabled=false;btn.textContent="I Have Made Payment";}});
boot().catch(e=>{console.warn(e);bankBox.textContent="Payment information is temporarily unavailable.";});
