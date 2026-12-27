import { BUSINESS } from "./firebase-config.js";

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
if(order?.fulfillment==="Pickup"){
  dispatchLink.style.display="none";
  if(releaseNote)releaseNote.innerHTML="<strong>Bank transfer only.</strong><br>Your pickup order will be released after Biserry verifies your transfer.";
}
if(!orderId){
  document.getElementById("orderSuccessHeading").textContent="Order reference required";
  orderText.textContent="Open this page from checkout or enter your reference on Track Order.";
  payLink.style.display="none";dispatchLink.style.display="none";copyButton.style.display="none";
}else if(!order){
  document.getElementById("orderSuccessHeading").textContent="Open your order details";
  releaseNote.textContent="Use Track This Order to verify the reference and current payment status. Personal details from another order on this device are not reused.";
  payLink.style.display="none";dispatchLink.style.display="none";
}else if(order.orderNote){
  preferencesNote.textContent=order.orderNote;preferencesNote.hidden=false;
}
if(order?.paymentReady===false){
  releaseNote.textContent="Your order request is saved. Biserry will confirm physical stock and handover first. Check Track This Order; payment instructions stay locked until then.";payLink.style.display="none";dispatchLink.style.display="none";
}
if(order?.coldChainRequired){
  releaseNote.textContent="Your request includes frozen food. Biserry must confirm stock and temperature-controlled handover before enabling payment. Check the tracking status. Do not arrange an independent rider for frozen items.";
  dispatchLink.style.display="none";
}
copyButton.addEventListener("click",async()=>{
  try{await navigator.clipboard.writeText(new URL(trackLink.href,location.href).href);document.getElementById("copyStatus").textContent="Tracking link copied.";}catch{document.getElementById("copyStatus").textContent="Open Track This Order and copy the address from your browser.";}
});
const message=encodeURIComponent(order?orderMessage(order):`Hello Biserry, please help with order reference ${orderId||"not supplied"}.`);
primaryLink.href=`https://wa.me/${BUSINESS.orderWhatsapp}?text=${message}`;
backupLink.href=`https://wa.me/${BUSINESS.backupWhatsapp}?text=${message}`;
