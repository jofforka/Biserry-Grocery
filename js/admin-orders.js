import { protectAdminPage } from "./admin-auth.js";
import { db,collection,getDocs,getDoc,doc,updateDoc,setDoc,query,orderBy,limit,serverTimestamp,runTransaction } from "./firebase-service.js";
import { splitOrderItems, buildFreshHandoff } from "./fulfilment-policy.js";
import {validateOrderReview} from "./checkout-policy.js";
import {settleReservedStock} from "./order-reservation-policy.js";
protectAdminPage();

const ordersTable=document.getElementById("ordersTable");
const ORDER_PAGE_SIZE=50;
const statuses=["Pending","Confirmed","Preparing","Dispatcher Assigned","Picked Up","On the Way","Arrived","Delivered","Cancelled"];
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
function money(a){return new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(Number(a||0))}
function customer(o){return {name:o.customerName||o.customer?.name||"",phone:o.customerPhone||o.customer?.phone||"",address:o.deliveryAddress||o.customer?.address||"",fulfillment:o.fulfillment||o.customer?.fulfillment||"",deliveryZone:o.deliveryZone||o.customer?.deliveryZone||""};}
function groupedItems(items=[]){
  const map=new Map();
  for(const raw of items){
    const item={...raw,quantity:Number(raw.quantity||0),price:Number(raw.price||0)};
    if(!item.productId||!Number.isFinite(item.quantity)||item.quantity<=0)throw new Error("This order contains an invalid product or quantity.");
    if(!map.has(item.productId))map.set(item.productId,[]);
    map.get(item.productId).push(item);
  }
  return map;
}

async function loadOrders(){
  ordersTable.innerHTML=`<tr><td colspan="7"><div class="emptyState">Loading latest ${ORDER_PAGE_SIZE} orders…</div></td></tr>`;
  const q=query(collection(db,"orders"),orderBy("createdAt","desc"),limit(ORDER_PAGE_SIZE));
  const snap=await getDocs(q);
  const rows=snap.docs.map(ds=>{
    const o=ds.data(),c=customer(o),orderId=ds.id;
    const paymentGate=o.paymentReady===false&&o.orderStatus==="Pending"&&o.paymentStatus==="Unpaid"
      ?`<br><button class="editBtn" onclick="acceptOrderForPayment('${orderId}')">Confirm availability & open payment</button>`
      :o.paymentReady===true?'<br><small>Availability and handover accepted for payment</small>':"";
    const items=(o.items||[]).map(i=>`${esc(i.name||"Product")} x ${Number(i.quantity||0)}`).join("<br>");
    const stockAction=o.stockRestored
      ?'<br><span class="statusBadge">Stock restored</span>'
      :o.stockDeducted
        ?'<br><span class="statusBadge">Stock deducted</span>'
        :o.paymentStatus==="Paid"&&o.orderStatus!=="Cancelled"
          ?`<br><button class="editBtn" onclick="confirmAndDeductStock('${orderId}')">Confirm & Deduct Stock</button>`
          :'<br><small>Awaiting verified payment before stock confirmation.</small>';
    return `<tr>
      <td><strong>${esc(orderId)}</strong><br><small>${esc(o.dispatchStatus||"")}</small></td>
      <td>${esc(c.name)}<br>${esc(c.phone)}</td>
      <td><strong>${money(o.total||0)}</strong></td>
      <td><strong>${esc(o.paymentStatus||"Unpaid")}</strong><br><small>Release: ${esc(o.deliveryReleaseStatus||"Locked")}</small>${paymentGate}<br><a class="editBtn" href="payments.html">Payments</a></td>
      <td><select onchange="updateOrderStatus('${orderId}',this.value)">${statuses.map(x=>`<option ${o.orderStatus===x?'selected':''}>${x}</option>`).join("")}</select>
        ${stockAction}
        <br><button class="editBtn" onclick="openFulfilment('${orderId}')">Fulfilment</button><br><button class="editBtn" onclick="printInvoice('${orderId}')">Invoice</button>
      </td>
      <td>${esc(c.fulfillment)}<br>${esc(c.address||c.deliveryZone)}${o.orderNote?`<details><summary>Timing &amp; instructions</summary><p style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(o.orderNote)}</p></details>`:""}</td>
      <td>${items}</td>
    </tr>`;
  });
  ordersTable.innerHTML=rows.join("")||'<tr><td colspan="7"><div class="emptyState">No orders yet.</div></td></tr>';
}

window.acceptOrderForPayment=async orderId=>{
  if(!confirm("Confirm you have physically checked and allocated every item, agreed delivery or pickup timing and temperature-controlled arrangements if applicable, and accepted the exact total with this customer. This opens payment; it does not automatically reserve inventory or confirm a transfer."))return;
  try{
    const orderRef=doc(db,"orders",orderId),trackingRef=doc(db,"orderTracking",orderId);
    await runTransaction(db,async tx=>{
      const snap=await tx.get(orderRef);if(!snap.exists())throw new Error("Order not found.");
      const order=snap.data();if(order.paymentReady!==false||order.orderStatus!=="Pending"||order.paymentStatus!=="Unpaid")throw new Error("This request is no longer eligible.");
      const paymentSnap=await tx.get(doc(db,"app_config","payment"));
      const payment=paymentSnap.exists()?paymentSnap.data():{};
      if(!payment.bankName||!payment.accountName||!payment.accountNumber)throw new Error("Confirm Biserry bank payment details before opening payment.");
      await validateOrderReview(order,{
        getProduct:async id=>{const s=await tx.get(doc(db,"products",id));return s.exists()?s.data():null},
        getZone:async id=>{if(!id)return null;const s=await tx.get(doc(db,"delivery_zones",id));return s.exists()?s.data():null}
      });
      tx.update(orderRef,{paymentReady:true,fulfilmentAcceptedAt:serverTimestamp(),updatedAt:serverTimestamp()});
      tx.set(trackingRef,{paymentReady:true,updatedAt:serverTimestamp()},{merge:true});
    });
    await loadOrders();alert("Payment is now open on the customer’s order page. Contact the customer using the agreed order channels.");
  }catch(err){alert("Availability confirmation blocked: "+err.message)}
};

async function applyStockTransaction(orderId,mode){
  const orderRef=doc(db,"orders",orderId),trackingRef=doc(db,"orderTracking",orderId);
  return runTransaction(db,async tx=>{
    const orderSnap=await tx.get(orderRef);
    if(!orderSnap.exists())throw new Error("Order not found.");
    const order=orderSnap.data();

    if(mode==="deduct"){
      if(order.stockDeducted&&!order.stockRestored)return;
      if(order.paymentStatus!=="Paid"||order.deliveryReleaseStatus!=="Authorized")throw new Error("Verify payment before confirming stock.");
      if(order.orderStatus==="Cancelled")throw new Error("Cancelled orders cannot deduct stock.");
    }else{
      if(!order.stockDeducted||order.stockRestored)return;
      if(order.orderStatus==="Delivered")throw new Error("Delivered orders cannot be cancelled and restocked.");
    }

    const groups=groupedItems(order.items||[]);
    const records=[];
    for(const [productId,items] of groups){
      const productRef=doc(db,"products",productId);
      const snap=await tx.get(productRef);
      if(!snap.exists())throw new Error(`A product in this order no longer exists (${productId}).`);
      records.push({productId,items,productRef,data:snap.data()});
    }

    let expectedProductTotal=0;
    const writes=[];
    const logs=[];

    for(const record of records){
      const p=record.data;
      if(mode==="deduct"&&p.isActive!==true)throw new Error(`${p.name||record.productId} is no longer active.`);
      let nextStock=Number(p.stock||0);
      let nextVariants=Array.isArray(p.variants)?p.variants.map(v=>({...v})):[];

      for(const item of record.items){
        const qty=Number(item.quantity||0);
        if(item.variantId){
          if(!p.hasVariants)throw new Error(`${item.name||p.name} no longer uses this size/variant.`);
          const idx=nextVariants.findIndex(v=>String(v.id)===String(item.variantId));
          if(idx<0||nextVariants[idx].isActive===false)throw new Error(`${item.name||p.name} size is no longer available.`);
          const variant=nextVariants[idx],currentStock=Number(variant.stock||0),currentPrice=Number(variant.price||0);
          if(mode==="deduct"){
            if(currentPrice!==Number(item.price))throw new Error(`${item.name||p.name} price changed. Review the order before confirming.`);
            if(currentStock<qty)throw new Error(`Not enough stock for ${item.name||p.name}.`);
            expectedProductTotal+=currentPrice*qty;
            nextVariants[idx]={...variant,stock:currentStock-qty};
          }else{
            nextVariants[idx]={...variant,stock:currentStock+qty};
          }
        }else{
          if(p.hasVariants)throw new Error(`${item.name||p.name} now requires a size/variant.`);
          const currentPrice=Number(p.price||0);
          if(mode==="deduct"){
            if(currentPrice!==Number(item.price))throw new Error(`${item.name||p.name} price changed. Review the order before confirming.`);
            if(nextStock<qty)throw new Error(`Not enough stock for ${item.name||p.name}.`);
            expectedProductTotal+=currentPrice*qty;
            nextStock-=qty;
          }else{
            nextStock+=qty;
          }
        }
        logs.push({item,productName:item.baseProductName||item.name||p.name||record.productId});
      }

      if(p.hasVariants)nextStock=nextVariants.reduce((s,v)=>s+Number(v.stock||0),0);
      writes.push({productRef:record.productRef,data:p.hasVariants?{variants:nextVariants,stock:nextStock,updatedAt:serverTimestamp()}:{stock:nextStock,updatedAt:serverTimestamp()}});
    }

    if(mode==="deduct"){
      const storedProductTotal=Number(order.productTotal||0),storedTotal=Number(order.total||0),deliveryFee=Number(order.deliveryFee||0);
      if(expectedProductTotal!==storedProductTotal||expectedProductTotal+deliveryFee!==storedTotal){
        throw new Error("Order totals do not match the current catalogue. Review the order before confirming.");
      }
    }

    for(const w of writes)tx.update(w.productRef,w.data);
    for(const log of logs){
      const logRef=doc(collection(db,"inventory_logs"));
      tx.set(logRef,{
        productId:log.item.productId,
        productName:log.productName,
        variantId:log.item.variantId||null,
        variantName:log.item.variantName||null,
        changeType:mode==="deduct"?"deducted":"restocked",
        quantity:Number(log.item.quantity||0),
        reason:`Order ${orderId}`,
        createdAt:serverTimestamp()
      });
    }

    if(mode==="deduct"){
      tx.update(orderRef,{orderStatus:"Confirmed",stockDeducted:true,stockRestored:false,stockConfirmedAt:serverTimestamp(),updatedAt:serverTimestamp()});
      tx.set(trackingRef,{orderStatus:"Confirmed",updatedAt:serverTimestamp()},{merge:true});
    }else{
      tx.update(orderRef,{orderStatus:"Cancelled",stockRestored:true,stockRestoredAt:serverTimestamp(),updatedAt:serverTimestamp()});
      tx.set(trackingRef,{orderStatus:"Cancelled",updatedAt:serverTimestamp()},{merge:true});
    }
  });
}

window.confirmAndDeductStock=async orderId=>{
  if(!confirm("Confirm this paid order and deduct stock?"))return;
  try{
    await applyStockTransaction(orderId,"deduct");
    await loadOrders();
  }catch(e){
    alert("Stock confirmation blocked: "+e.message);
    await loadOrders();
  }
};

window.updateOrderStatus=async(id,val)=>{
  const orderRef=doc(db,"orders",id),snap=await getDoc(orderRef);
  if(!snap.exists())return alert("Order not found.");
  const order=snap.data(),current=order.orderStatus||"Pending";
  if(val===current)return;
  try{
    if(val==="Cancelled"){
      if(order.reservationState==="Held"){
        if(!confirm("Cancel this unpaid reserved order and return its stock?"))return;
        await runTransaction(db,async tx=>{
          const trackingRef=doc(db,"orderTracking",id),proofRef=doc(db,"paymentProofs",id),queueRef=doc(db,"checkoutReservations",id);
          const [live,proof,queue]=await Promise.all([tx.get(orderRef),tx.get(proofRef),tx.get(queueRef)]);
          const o=live.data(),p=proof.exists()?proof.data():null;
          if(o.reservationState!=="Held"||o.paymentStatus==="Paid"||p?.status==="Awaiting Verification"||p?.status==="Approved")throw new Error("Payment requires reconciliation before cancellation.");
          const ids=[...new Set(o.items.map(i=>i.productId))],snaps=await Promise.all(ids.map(x=>tx.get(doc(db,"products",x))));
          const patches=settleReservedStock(o,new Map(ids.map((x,i)=>[x,snaps[i].exists()?snaps[i].data():null])),{restore:true});
          for(const [x,patch] of patches)tx.update(doc(db,"products",x),{...patch,updatedAt:serverTimestamp()});
          tx.update(orderRef,{reservationState:"Cancelled",stockRestored:true,paymentReady:false,orderStatus:"Cancelled",updatedAt:serverTimestamp()});
          tx.set(trackingRef,{reservationState:"Cancelled",paymentReady:false,orderStatus:"Cancelled",updatedAt:serverTimestamp()},{merge:true});
          if(queue.exists())tx.delete(queueRef);
        });
        await loadOrders();return;
      }
      if(current==="Delivered")throw new Error("Delivered orders cannot be cancelled.");
      if(order.stockDeducted&&!order.stockRestored){
        if(!confirm("This order already reduced inventory. Cancel it and restore all stock now?")){await loadOrders();return;}
        await applyStockTransaction(id,"restock");
      }else{
        await updateDoc(orderRef,{orderStatus:"Cancelled",updatedAt:serverTimestamp()});
        await setDoc(doc(db,"orderTracking",id),{orderStatus:"Cancelled",updatedAt:serverTimestamp()},{merge:true});
      }
      await loadOrders();
      return;
    }

    if(val!=="Pending"){
      if(order.paymentStatus!=="Paid"||order.deliveryReleaseStatus!=="Authorized")throw new Error("Payment must be verified before this order can progress.");
      if(!order.stockDeducted||order.stockRestored)throw new Error("Use “Confirm & Deduct Stock” before progressing this order.");
    }

    await updateDoc(orderRef,{orderStatus:val,updatedAt:serverTimestamp()});
    await setDoc(doc(db,"orderTracking",id),{orderStatus:val,updatedAt:serverTimestamp()},{merge:true});
    await loadOrders();
  }catch(e){
    alert("Status change blocked: "+e.message);
    await loadOrders();
  }
};

window.printInvoice=async orderId=>{
  const snap=await getDoc(doc(db,"orders",orderId));
  if(!snap.exists())return;
  const o=snap.data(),c=customer(o);
  const rows=(o.items||[]).map(i=>`<div class="row"><span>${esc(i.name||"Product")} x ${Number(i.quantity||0)}</span><strong>${money(Number(i.price)*Number(i.quantity))}</strong></div>`).join("");
  const html=`<html><head><title>Invoice ${esc(orderId)}</title><style>body{font-family:Arial;padding:30px}h1{color:#0f4f2b}.box{border:1px solid #ddd;padding:20px;border-radius:14px}.row{display:flex;justify-content:space-between;border-bottom:1px solid #eee;padding:8px 0}.total{font-size:22px;font-weight:900;color:#0f4f2b}</style></head><body><h1>Biserry Groceries</h1><p><strong>Invoice:</strong> ${esc(orderId)}</p><p><strong>Customer:</strong> ${esc(c.name)}</p><p><strong>Phone:</strong> ${esc(c.phone)}</p><p><strong>Address:</strong> ${esc(c.address)}</p><div class="box">${rows}<div class="row total"><span>Total</span><strong>${money(o.total||0)}</strong></div></div><p>Thank you for shopping with Biserry Groceries.</p><script>window.print()<\/script></body></html>`;
  const w=window.open("","_blank");
  if(!w)return alert("Allow pop-ups to print this invoice.");
  w.document.write(html);
  w.document.close();
};

const dialog=document.getElementById("fulfilmentDialog"),handoff=document.getElementById("freshHandoffText"),notice=document.getElementById("fulfilmentNotice"),includeDetails=document.getElementById("includeDeliveryDetails"),statusSelect=document.getElementById("freshHandoffStatus"),saveHandoff=document.getElementById("saveFreshHandoff"),copyHandoff=document.getElementById("copyFreshHandoff");
let openedFulfilment=null;
function showLines(id,items){
 const list=document.getElementById(id);list.replaceChildren();
 for(const item of items){const li=document.createElement("li");li.textContent=String(item.name||"Product")+" × "+Number(item.quantity||0);list.append(li)}
 if(!items.length){const li=document.createElement("li");li.textContent="No items in this collection.";list.append(li)}
}
function refreshHandoff(){
 if(!openedFulfilment)return;
 const {id,order,groups}=openedFulfilment;
 try{handoff.value=buildFreshHandoff(id,order,groups.fresh,{includeDelivery:includeDetails.checked});copyHandoff.disabled=false;}
 catch(e){handoff.value="";copyHandoff.disabled=true;notice.textContent=e.message}
}
window.openFulfilment=async id=>{
 try{
   const orderRef=doc(db,"orders",id),snap=await getDoc(orderRef);
   if(!snap.exists())throw new Error("Order not found.");
   const order=snap.data(),byId=new Map();
   const ids=[...new Set((order.items||[]).map(i=>String(i.productId||"")).filter(Boolean))];
   await Promise.all(ids.map(async productId=>{const p=await getDoc(doc(db,"products",productId));if(p.exists())byId.set(productId,p.data())}));
   const groups=splitOrderItems(order.items,byId),privateRef=doc(db,"freshFulfilments",id),ops=await getDoc(privateRef);
   openedFulfilment={id,order,groups,orderRef,privateRef};includeDetails.checked=false;
   document.getElementById("fulfilmentOrderRef").textContent="Order "+id;
   showLines("groceryOrderLines",groups.groceries);showLines("freshOrderLines",groups.fresh);
   const permitted=order.paymentStatus==="Paid"&&order.deliveryReleaseStatus==="Authorized"&&order.orderStatus!=="Cancelled";
   document.getElementById("deliveryDetailsOpt").hidden=!permitted||order.fulfillment!=="Delivery"||!groups.fresh.length;
   statusSelect.value=ops.exists()?ops.data().status||"Not sent":"Not sent";
   statusSelect.querySelectorAll("option").forEach((o,i)=>o.disabled=!permitted&&i>1);
   saveHandoff.disabled=!groups.fresh.length||groups.unresolved.length>0||order.orderStatus==="Cancelled";
   notice.textContent=groups.unresolved.length?"One or more old order items could not be identified; review before handing off.":permitted?"Payment authorized. Confirm exact products and delivery with Biserry.":"Request availability only. Do not release before payment verification.";
   refreshHandoff();if(groups.unresolved.length)copyHandoff.disabled=true;dialog.showModal();
 }catch(e){alert("Could not open fulfilment: "+e.message)}
};
includeDetails?.addEventListener("change",refreshHandoff);
copyHandoff?.addEventListener("click",async()=>{
 if(!openedFulfilment||openedFulfilment.groups.unresolved.length)return;
 try{await navigator.clipboard.writeText(handoff.value);notice.textContent="Copied. Review the message and send it privately yourself."}
 catch{handoff.focus();handoff.select();notice.textContent="Select and copy the prepared message."}
});
saveHandoff?.addEventListener("click",async()=>{
 if(!openedFulfilment)return;
 const current=openedFulfilment,next=statusSelect.value;
 try{
   await runTransaction(db,async tx=>{
     const s=await tx.get(current.orderRef);if(!s.exists()||s.data().orderStatus==="Cancelled")throw new Error("Order no longer available.");
     const o=s.data();if(!["Not sent","Availability requested"].includes(next)&&(o.paymentStatus!=="Paid"||o.deliveryReleaseStatus!=="Authorized"))throw new Error("Payment must be verified before fulfilment.");
     tx.set(current.privateRef,{status:next,updatedAt:serverTimestamp()},{merge:true});
   });
   notice.textContent="Private handoff status saved. Customer order status is unchanged.";
 }catch(e){notice.textContent=e.message}
});
loadOrders().catch(e=>alert(e.message));
