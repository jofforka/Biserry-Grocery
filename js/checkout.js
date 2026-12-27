import {auth,db,collection,getDocs,serverTimestamp,onAuthStateChanged,doc,getDoc,query,where,writeBatch} from "./firebase-service.js";
import {getCartForCheckout,getCartTotalForCheckout,clearCartAfterOrder} from "./store.js";
import {productSection} from "./catalogue-sections.js";
import {checkoutConfiguration,newBuyerToken,reserveOrder,mountCheckoutVerification} from "./immediate-checkout.js";
import {eligibleZone,formatOrderNote,getPreferences,localDateString,validateColdFulfilment,validateLine,verifiedLineName} from "./checkout-policy.js";

const byId=id=>document.getElementById(id);
const form=byId("checkoutForm"),customerName=byId("customerName"),customerPhone=byId("customerPhone"),fulfillment=byId("fulfillment"),deliveryZone=byId("deliveryZone"),deliveryAddress=byId("deliveryAddress"),orderNote=byId("orderNote"),submit=byId("placeOrderBtn"),errorBox=byId("checkoutError");
let immediateConfig=null,configurationReady=false,verificationToken="",resetVerification=null;
let signedInUser=null,zones=[],selectedZone=null,zoneLoaded=false,zoneError=false,cartVerified=false,requiresColdChain=false,submitting=false,verificationError="",checkingCart=false,lastCartKey="";
const money=a=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(a||0));
const setError=message=>{errorBox.textContent=message||"";errorBox.hidden=!message;};
const cartKey=cart=>JSON.stringify(cart.map(i=>[i.productId,i.variantId||"",Number(i.quantity),Number(i.price)]));
const pendingKey="biserryCheckoutPendingOrder";
function pendingOrder(){try{return JSON.parse(sessionStorage.getItem(pendingKey)||"null")}catch{return null}}
function persistPending(value){try{if(value)sessionStorage.setItem(pendingKey,JSON.stringify(value));else sessionStorage.removeItem(pendingKey)}catch{}}
function hydrateLocalCustomer(){try{const d=JSON.parse(localStorage.getItem("biserryCustomerDetails")||"null");if(!d)return;customerName.value=d.name||"";customerPhone.value=d.phone||"";deliveryAddress.value=d.address||"";byId("rememberCustomer").checked=true;}catch{}}
async function hydrateAccount(user){if(!user)return;try{const snap=await getDoc(doc(db,"customers",user.uid));if(!snap.exists())return;const d=snap.data();customerName.value=d.name||customerName.value||"";customerPhone.value=d.phone||customerPhone.value||"";deliveryAddress.value=d.defaultAddress||deliveryAddress.value||"";byId("checkoutAccountNote").textContent=`Signed in as ${user.email}. This order will appear in My Biserry.`;}catch(e){console.warn(e)}}
async function loadZones(){
  try{
    const snap=await getDocs(query(collection(db,"delivery_zones"),where("isActive","==",true)));
    zones=snap.docs.map(d=>({id:d.id,...d.data()})).filter(eligibleZone);
    const previous=deliveryZone.value;
    deliveryZone.replaceChildren(new Option(zones.length?"Select delivery region / zone":"No delivery zones confirmed",""));
    zones.sort((a,b)=>String(a.zone||a.zoneName||a.name||"").localeCompare(String(b.zone||b.zoneName||b.name||""))).forEach(z=>deliveryZone.append(new Option(`${z.zone||z.zoneName||z.name} — ${money(z.fee)}`,z.id)));
    if(zones.some(z=>z.id===previous))deliveryZone.value=previous;
  }catch(e){zoneError=true;deliveryZone.replaceChildren(new Option("Delivery zones unavailable",""));console.warn(e);}
  finally{zoneLoaded=true;recalc();}
}
function recalc(){
  const delivery=fulfillment.value==="Delivery";
  selectedZone=zones.find(z=>z.id===deliveryZone.value)||null;
  const productTotal=getCartTotalForCheckout(),fee=delivery?Number(selectedZone?.fee||0):0,total=productTotal+fee;
  byId("checkoutProductTotal").textContent=money(productTotal);
  byId("checkoutDeliveryFee").textContent=delivery&&!selectedZone?"Select zone":money(fee);
  byId("checkoutTotal").textContent=delivery&&!selectedZone?"To be confirmed":money(total);
  byId("deliveryZoneNote").textContent=zoneError?"Delivery prices are unavailable. Choose pickup or contact Biserry.":!zoneLoaded?"Checking delivery zones…":!zones.length?"No delivery zones confirmed. Choose pickup or contact Biserry.":"Select your area to see the current delivery charge.";
  const coldPanel=byId("coldChainPanel");coldPanel.hidden=!requiresColdChain;
  if(requiresColdChain)byId("coldChainNote").textContent=delivery
    ?selectedZone?.coldChainAvailable===true?"This zone is marked for temperature-controlled delivery. Biserry will confirm handover arrangements.":"Temperature-controlled delivery is not confirmed for this zone. Choose pickup or contact Biserry for arrangements."
    :"Arrange prompt pickup and suitable insulated transport after Biserry confirms readiness.";
  submit.disabled=!configurationReady||(immediateConfig?.immediate&&!verificationToken)||submitting||checkingCart||!cartVerified||!getCartForCheckout().length||(delivery&&(!zoneLoaded||!selectedZone||requiresColdChain&&selectedZone.coldChainAvailable!==true))||(requiresColdChain&&!byId("coldChainAck").checked);
  return{productTotal,fee,total};
}
function syncFulfillment(){
  const delivery=fulfillment.value==="Delivery";
  deliveryAddress.required=delivery;deliveryZone.required=delivery;byId("deliveryFields").hidden=!delivery;byId("pickupNote").hidden=delivery;
  byId("coldChainAck").checked=false;
  recalc();
}
function syncSchedule(){const scheduled=byId("timingMode").value==="scheduled";byId("scheduleFields").hidden=!scheduled;byId("requestedDate").required=scheduled;byId("requestedDate").min=localDateString();}
async function validateCart(cart){
  const verified=[],seen=new Map(),cache=new Map();
  for(const item of cart){
    const productId=String(item.productId||"");if(!productId)throw new Error("Remove the invalid product from your cart.");
    if(!cache.has(productId))cache.set(productId,await getDoc(doc(db,"products",productId)));
    const snap=cache.get(productId),product=snap.exists()?snap.data():null;
    const key=JSON.stringify([productId,item.variantId||""]),previousQuantity=seen.get(key)||0;
    let checked;
    try{checked=validateLine(product,item,previousQuantity,immediateConfig?.immediate?true:"request");}catch(error){throw new Error(`${product?.name||item.name||"Product"}: ${error.message}`);}
    seen.set(key,previousQuantity+checked.quantity);
    verified.push({...item,name:verifiedLineName(product,item),quantity:checked.quantity,price:checked.price,collection:productSection(product),coldChainRequired:checked.coldChainRequired});
  }
  return verified;
}
async function verifyVisibleCart(){
  if(checkingCart||submitting)return;
  const cart=getCartForCheckout(),key=cartKey(cart),mode=immediateConfig?.immediate===true;
  if(lastCartKey===key)return;lastCartKey=key;cartVerified=false;checkingCart=true;setError("");recalc();
  try{
    const verified=await validateCart(cart);
    requiresColdChain=verified.some(i=>i.coldChainRequired);cartVerified=verified.length>0;verificationError=cartVerified?"":"Your cart is empty. Visit the shop to add items.";
    if(verificationError)setError(verificationError);
  }catch(e){requiresColdChain=false;verificationError=e.message;setError(verificationError);}
  finally{checkingCart=false;recalc();if(cartKey(getCartForCheckout())!==key||mode!==(immediateConfig?.immediate===true)){lastCartKey="";verifyVisibleCart();}}
}
function orderTrackingFields(order){
  // No names, phones, addresses, preferences or notes in the public tracking document.
  const {orderStatus,paymentStatus,paymentReady,coldChainRequired,deliveryReleaseStatus,dispatchStatus,fulfillment,total,deliveryZoneId,deliveryZone,deliveryFee,commissionPercent,biserryCommission,riderEarning}=order;
  return {orderStatus,paymentStatus,paymentReady,coldChainRequired,deliveryReleaseStatus,dispatchStatus,fulfillment,total,deliveryZoneId,deliveryZone,deliveryFee,commissionPercent,biserryCommission,riderEarning,createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
}
function completeLocalOrder(order,orderId,key,destination="order-success.html"){
  try{
    if(byId("rememberCustomer").checked)localStorage.setItem("biserryCustomerDetails",JSON.stringify({name:order.customerName,phone:order.customerPhone,address:order.deliveryAddress}));
    else localStorage.removeItem("biserryCustomerDetails");
    const {createdAt,updatedAt,...local}=order;
    localStorage.setItem("biserryLastOrder",JSON.stringify({orderId,...local}));
  }catch{}
  persistPending(null);
  if(cartKey(getCartForCheckout())===key){try{clearCartAfterOrder()}catch{}}
  location.href=`${destination}?order=${encodeURIComponent(orderId)}`;
}
hydrateLocalCustomer();loadZones();syncFulfillment();syncSchedule();
async function prepareCheckout(){
 try{
   immediateConfig=await checkoutConfiguration();configurationReady=true;
   if(immediateConfig.immediate){
     const earlier=pendingOrder();
     if(earlier?.buyerToken&&earlier.cartKey===cartKey(getCartForCheckout())){
       const snap=await getDoc(doc(db,"orderTracking",earlier.orderId));
       if(!snap.metadata?.fromCache&&snap.exists()){
         persistPending(null);clearCartAfterOrder();
         location.href=`${snap.data().paymentReady===true?"payment.html":"track-order.html"}?order=${encodeURIComponent(earlier.orderId)}`;return;
       }
     }
     byId("checkoutPaymentBadge").textContent="Pay now";
     byId("checkoutPaymentTiming").textContent="Secure stock reservation";
     byId("checkoutBankDetails").textContent="Place your order to reserve your items and immediately see the bank account and exact amount.";
     byId("checkoutSubmitNote").textContent="Stock is reserved before payment. No transfer is taken automatically.";
     submit.textContent="Place order & pay";
     const element=byId("checkoutVerification");element.hidden=false;
     resetVerification=await mountCheckoutVerification(element,immediateConfig.siteKey,token=>{verificationToken=token;recalc()});
   }
   lastCartKey="";verifyVisibleCart();
 }catch(e){configurationReady=false;setError(e.message)}
 finally{recalc()}
}
prepareCheckout();
fulfillment.addEventListener("change",syncFulfillment);deliveryZone.addEventListener("change",()=>{byId("coldChainAck").checked=false;recalc()});
byId("timingMode").addEventListener("change",syncSchedule);byId("coldChainAck").addEventListener("change",recalc);
onAuthStateChanged(auth,user=>{signedInUser=user||null;if(user)hydrateAccount(user)});
new MutationObserver(()=>{verifyVisibleCart();recalc()}).observe(byId("checkoutPreview"),{childList:true,subtree:true});
form.addEventListener("submit",async event=>{
  event.preventDefault();if(submitting)return;
  const cart=getCartForCheckout(),key=cartKey(cart);if(!cart.length){setError("Your cart is empty.");return}
  if(fulfillment.value==="Delivery"&&!selectedZone){setError("Choose a delivery zone or pickup.");return}
  setError("");submitting=true;submit.textContent="Checking and saving…";recalc();
  try{
    const chosenFulfilment=fulfillment.value,chosenZone=chosenFulfilment==="Delivery"?selectedZone?.id:null,chosenFee=Number(selectedZone?.fee||0);
    const customer={customerName:customerName.value.trim(),customerPhone:customerPhone.value.trim(),deliveryAddress:chosenFulfilment==="Delivery"?deliveryAddress.value.trim():""};
    if(!customer.customerName||!customer.customerPhone||chosenFulfilment==="Delivery"&&!customer.deliveryAddress)throw new Error("Complete your contact and delivery details.");
    const preferences=getPreferences({mode:byId("timingMode").value,date:byId("requestedDate").value,window:byId("requestedWindow").value,substitutions:byId("substitutionPreference").value});
    const note=orderNote.value,coldAck=byId("coldChainAck").checked;
    const existing=pendingOrder();
    if(immediateConfig?.immediate){
      if(existing&&(!existing.buyerToken||existing.cartKey!==key))throw new Error("An earlier order attempt needs reconciliation. Track "+existing.orderId+" or contact Biserry before placing a different order.");
      const orderId=existing?.orderId||crypto.randomUUID(),buyerToken=existing?.buyerToken||newBuyerToken();
      persistPending({orderId,cartKey:key,buyerToken});
      try{
       const result=await reserveOrder(immediateConfig,{orderId,buyerToken,turnstileToken:verificationToken,items:cart.map(i=>({productId:i.productId,variantId:i.variantId||null,quantity:Number(i.quantity),price:Number(i.price)})),...customer,fulfillment:chosenFulfilment,deliveryZoneId:chosenZone,deliveryFee:chosenFulfilment==="Delivery"?chosenFee:0,note,preferences:{mode:preferences.timingMode,date:preferences.requestedDate,window:preferences.requestedWindow,substitutions:preferences.substitutionPreference},coldAck},signedInUser);
       if(!result.paymentReady){location.href="track-order.html?order="+encodeURIComponent(orderId);persistPending(null);return}
       completeLocalOrder({...customer,customerUid:signedInUser?.uid||null,fulfillment:chosenFulfilment,deliveryZone:chosenFulfilment==="Delivery"?selectedZone?.zone||selectedZone?.zoneName||selectedZone?.name||"":"",items:result.items,total:result.total,productTotal:result.productTotal,deliveryFee:result.deliveryFee,paymentReady:true,reservationExpiresAt:result.reservationExpiresAt,orderNote:formatOrderNote(note,preferences,requiresColdChain)},orderId,key,"payment.html");
       return;
      }catch(e){
        if([400,401,409,429].includes(e.status)){
          // Check whether the order was actually committed before allowing a fresh reference.
          try{const snap=await getDoc(doc(db,"orderTracking",orderId));
            if(!snap.metadata?.fromCache&&snap.exists()){persistPending(null);clearCartAfterOrder();location.href=`${snap.data().paymentReady===true?"payment.html":"track-order.html"}?order=${encodeURIComponent(orderId)}`;return;}
            if(!snap.metadata?.fromCache&&!snap.exists())persistPending(null);
          }catch{}
        }
        verificationToken="";resetVerification?.();throw e;
      }
    }
    if(existing){
      const prior=await getDoc(doc(db,"orderTracking",existing.orderId));
      if(prior.exists()){persistPending(null);if(existing.cartKey===key){try{clearCartAfterOrder()}catch{}}location.href=`order-success.html?order=${encodeURIComponent(existing.orderId)}`;return;}
      if(existing.cartKey!==key)throw new Error(`An earlier order attempt may need reconciliation. Return to the earlier basket or contact Biserry with reference ${existing.orderId} before submitting a different basket.`);
    }
    const verified=await validateCart(cart),cold=verified.some(i=>i.coldChainRequired);
    let zone=null;
    if(chosenZone){const snap=await getDoc(doc(db,"delivery_zones",chosenZone));const live=snap.exists()?{id:chosenZone,...snap.data()}:null;
      if(!eligibleZone(live)||live.fee!==chosenFee)throw new Error("Your delivery zone or fee has changed. Reload checkout and select it again.");
      zone=live;
    }
    validateColdFulfilment({requiresColdChain:cold,fulfillment:chosenFulfilment,zone,acknowledged:coldAck});
    const productTotal=verified.reduce((sum,item)=>sum+item.price*item.quantity,0),fee=Number(zone?.fee||0),total=productTotal+fee;
    const order={customerUid:signedInUser?.uid||null,customerEmail:signedInUser?.email||"",...customer,fulfillment:chosenFulfilment,
      deliveryZoneId:zone?.id||null,deliveryZone:zone?.zone||zone?.zoneName||zone?.name||"",deliveryFee:fee,
      commissionPercent:zone?.commissionPercent||0,biserryCommission:zone?.biserryCommission||0,riderEarning:zone?.riderEarning||0,
      paymentMethod:"Bank Transfer",orderNote:formatOrderNote(note,preferences,cold),fulfilmentPreferences:preferences,coldChainRequired:cold,
      items:verified,productTotal,total,orderStatus:"Pending",paymentStatus:"Unpaid",paymentReady:false,deliveryReleaseStatus:"Locked",
      dispatchStatus:chosenFulfilment==="Delivery"?"Not Requested":"Not Required",createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
    const orderRef=existing?doc(db,"orders",existing.orderId):doc(collection(db,"orders"));
    persistPending({orderId:orderRef.id,cartKey:key});
    const batch=writeBatch(db);batch.set(orderRef,order);batch.set(doc(db,"orderTracking",orderRef.id),orderTrackingFields(order));
    try{await batch.commit();}
    catch(err){
      // An ambiguous network outcome must not create a second order. Reuse this ID
      // on retry and only remove the pending marker on a definitive rejection.
      let saved=false;try{saved=(await getDoc(doc(db,"orderTracking",orderRef.id))).exists()}catch{}
      if(saved){completeLocalOrder(order,orderRef.id,key);return;}
      if(["permission-denied","invalid-argument","failed-precondition"].includes(err.code))persistPending(null);
      throw new Error(`Order not confirmed. ${pendingOrder()?`Retry this checkout to reconcile reference ${orderRef.id}; do not pay yet.`:"Refresh checkout to make sure you have the latest Biserry version, then review your cart and try again."}`);
    }
    completeLocalOrder(order,orderRef.id,key);
  }catch(error){setError(error.message);errorBox.scrollIntoView({block:"nearest"});}
  finally{submitting=false;submit.textContent=immediateConfig?.immediate?"Place order & pay":"Place order";recalc();}
});
