import { BUSINESS } from "./firebase-config.js";
import { watchOrderStatus } from "./order-status-watch.js";

const params=new URLSearchParams(location.search);
const reference=params.get("order")||"";
const orderId=/^[A-Za-z0-9_-]{1,150}$/.test(reference)?reference:"";
const payLink=document.getElementById("payOrderLink");
const dispatchLink=document.getElementById("dispatchOrderLink");
const trackLink=document.getElementById("trackOrderLink");
const orderText=document.getElementById("orderNumberText");
const primaryLink=document.getElementById("primaryOrderWhatsApp");
const backupLink=document.getElementById("backupOrderWhatsApp");
const releaseNote=document.getElementById("orderReleaseNote");
const preferencesNote=document.getElementById("orderPreferencesNote");
const copyButton=document.getElementById("copyTrackingLink");

function money(v){
  return new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(v||0));
}
function lastOrder(){
  try{return JSON.parse(localStorage.getItem("biserryLastOrder")||"null")}catch{return null}
}
function orderMessage(order){
  const items=(order?.items||[]).map((item,i)=>{
    const qty=Number(item.quantity||1),price=Number(item.price||0);
    return `${i+1}. ${item.name} x${qty} — ${money(price*qty)}`;
  }).join("\n");
  return [
    "NEW BISERRY ORDER",
    `Order ID: ${order?.orderId||orderId||"N/A"}`,
    `Customer: ${order?.customerName||"N/A"}`,
    `Phone: ${order?.customerPhone||"N/A"}`,
    `Fulfillment: ${order?.fulfillment||"N/A"}`,
    order?.deliveryZone?`Delivery Zone: ${order.deliveryZone}`:"",
    order?.deliveryAddress?`Address: ${order.deliveryAddress}`:"",
    "",
    "ITEMS",
    items||"Order items unavailable on this device.",
    "",
    `Products: ${money(order?.productTotal||0)}`,
    `Delivery: ${money(order?.deliveryFee||0)}`,
    `TOTAL: ${money(order?.total||0)}`,
    order?.orderNote?`Note: ${order.orderNote}`:"",
    "",
    "Please confirm receipt and begin order preparation."
  ].filter(Boolean).join("\n");
}

if(orderId){
  payLink.href="payment.html?order="+encodeURIComponent(orderId);
  trackLink.href="track-order.html?order="+encodeURIComponent(orderId);
  dispatchLink.href="dispatch.html?order="+encodeURIComponent(orderId);
  orderText.textContent="Order ID: "+orderId+" — save this ID.";
}

const savedOrder=lastOrder();
const order=savedOrder?.orderId===orderId?savedOrder:null;
payLink.style.display="none";
dispatchLink.style.display="none";
const heading=document.getElementById("orderSuccessHeading");
const badge=document.getElementById("orderNextStatus");
const refresh=document.getElementById("orderCheckAgain");
const statusMessage=(label,copy,canPay=false)=>{
  badge.textContent=label;
  releaseNote.textContent=copy;
  payLink.style.display=canPay?"":"none";
  trackLink.classList.toggle("outline",canPay);
  payLink.classList.toggle("outline",!canPay);
};
if(!orderId){
  heading.textContent="Order reference required";
  orderText.textContent="Open this page from checkout or enter your reference on Track Order.";
  copyButton.style.display="none";refresh.hidden=true;
  statusMessage("Reference required","Track your order to view the latest status.");
}else{
  heading.textContent=order?"Order placed":"Your order";
  if(order?.orderNote){preferencesNote.textContent=order.orderNote;preferencesNote.hidden=false}
  const watcher=watchOrderStatus(orderId,{
    onWaiting(){statusMessage("Checking status","Checking your order. Do not transfer yet. You can check status again if needed.");},
    onUnavailable(message){statusMessage("Check status",message);},
    onUpdate(current){
      if(current.orderStatus==="Cancelled"){statusMessage("Order cancelled","Do not transfer. Contact Biserry if you need help.");return}
      if(current.paymentStatus==="Paid"){statusMessage("Payment verified","Wait for Biserry to confirm preparation and handover.");return}
      if(current.paymentStatus==="Awaiting Verification"){statusMessage("Checking transfer","We received your proof. Please do not pay again.");return}
      if(current.paymentReady===true){
        const expires=current.reservationExpiresAt?.toMillis?.()??Date.parse(current.reservationExpiresAt);
        if(current.reservationState==="Held"&&(!expires||Date.now()>=expires)){statusMessage("Reservation expired","Do not transfer. Contact Biserry if you already paid.");return;}
        statusMessage("Ready to pay","Your order is confirmed for payment. Pay "+money(current.total)+" by bank transfer using the payment details below.",true);return;
      }
      if(current.paymentReady===false){
        statusMessage("Confirming your order",current.coldChainRequired?
          "Biserry is arranging frozen-food handover. Payment details unlock here once stock and handover are confirmed.":
          "Payment details unlock here once Biserry confirms stock and delivery or pickup. Do not transfer yet.");return;
      }
      statusMessage("Check your order","Open your tracking page to confirm the status of this earlier order before paying.");
    }
  });
  refresh.addEventListener("click",()=>watcher.refresh());
}
copyButton.addEventListener("click",async()=>{
  try{await navigator.clipboard.writeText(new URL(trackLink.href,location.href).href);document.getElementById("copyStatus").textContent="Tracking link copied.";}catch{document.getElementById("copyStatus").textContent="Open Track This Order and copy the address from your browser.";}
});
const message=encodeURIComponent(order?orderMessage(order):`Hello Biserry, please help with order reference ${orderId||"not supplied"}.`);
primaryLink.href=`https://wa.me/${BUSINESS.orderWhatsapp}?text=${message}`;
backupLink.href=`https://wa.me/${BUSINESS.backupWhatsapp}?text=${message}`;
