import {productSection} from "./catalogue-sections.js";
export function splitOrderItems(items, catalogueById){
  const result={groceries:[],fresh:[],unresolved:[]};
  for(const item of items||[]){
    const current=catalogueById.get(String(item.productId||""));
    if(!current){result.unresolved.push(item);continue}
    // The product record, not a client-supplied field, controls routing.
    result[productSection(current)].push(item);
  }
  return result;
}
export function buildFreshHandoff(orderId,order,items,{includeDelivery=false}={}){
  if(!items.length)throw new Error("No fresh items to hand off.");
  if(order.orderStatus==="Cancelled")throw new Error("Cancelled order cannot be handed off.");
  const paid=order.paymentStatus==="Paid"&&order.deliveryReleaseStatus==="Authorized";
  if(includeDelivery&&(!paid||order.fulfillment!=="Delivery"))throw new Error("Delivery details are available only for verified, authorized delivery orders.");
  const rows=items.map(i=>"- "+String(i.name||"Product")+" × "+Number(i.quantity||0));
  return [
    "Biserry Groceries | "+(paid?"Fresh Food fulfilment":"Fresh Food availability request"),
    "Reference: "+orderId,
    ...rows,
    paid?"Please confirm availability, preparation and handover.":"Availability check only; do not fulfil until Biserry confirms.",
    ...(includeDelivery?["Delivery location: "+String(order.deliveryAddress||""),"Delivery contact: "+String(order.customerPhone||"")]:[]),
    "Reply to Biserry with confirmation."
  ].join("\n");
}
