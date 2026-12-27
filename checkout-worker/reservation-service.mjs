import {makeReservation,settleReservedStock,canExpire,CheckoutError} from "../js/order-reservation-policy.js";
const bad=(msg,status=400)=>{throw new CheckoutError(msg,status)};
const productPaths=input=>[...new Set(input.items.map(x=>"products/"+x.productId))];
const mapProducts=(data,paths)=>new Map(paths.map(p=>[p.split("/").at(-1),data.get(p)]));
const present=(orderId,order)=>({orderId,items:order.items,total:order.total,productTotal:order.productTotal,deliveryFee:order.deliveryFee,paymentReady:order.paymentReady===true&&order.reservationState==="Held"&&["Unpaid","Rejected"].includes(order.paymentStatus)&&order.reservationExpiresAt instanceof Date&&order.reservationExpiresAt.getTime()>Date.now(),orderStatus:order.orderStatus,reservationExpiresAt:order.reservationExpiresAt instanceof Date?order.reservationExpiresAt.toISOString():null});
export async function commitReservation({db,input,buyer,tokenHash,digest,bucket,now}){
 const ratePath="checkoutRateLimits/"+bucket,orderPath="orders/"+input.orderId,reservationPath="checkoutReservations/"+input.orderId,receiptPath="checkoutReceipts/"+input.orderId;
 const pp=productPaths(input),zonePath=input.deliveryZoneId?"delivery_zones/"+input.deliveryZoneId:null,bankPath="app_config/payment",modePath="app_config/checkout";
 return db.transaction(async tx=>{
  const data=await db.get([orderPath,receiptPath,reservationPath,bankPath,modePath,ratePath,...pp,...(zonePath?[zonePath]:[])],tx);
  const prev=data.get(receiptPath),order=data.get(orderPath);
  if(prev){if(prev.tokenHash!==tokenHash||prev.digest!==digest||!order)bad("Order reference cannot be reused.",409);return{writes:[],value:present(input.orderId,order)}}
  if(order||data.get(reservationPath))bad("Order reference cannot be reused.",409);
  if(data.get(modePath)?.mode!=="immediate-v1")bad("Immediate checkout is not open.",503);
  const rate=data.get(ratePath),count=rate?.count||0;if(count>=3)bad("Too many recent orders. Check your existing orders or contact Biserry.",429);
  const result=makeReservation({input,products:mapProducts(data,pp),zone:zonePath?data.get(zonePath):null,bank:data.get(bankPath),identity:buyer,now});
  const writes=[...result.writes].map(([id,patch])=>db.patch("products/"+id,{...patch,updatedAt:now}));
  writes.push(db.create(orderPath,result.order),db.create("orderTracking/"+input.orderId,result.tracking),
    db.create(reservationPath,{orderId:input.orderId,nextCheckAt:result.order.reservationExpiresAt,createdAt:now}),
    db.create(receiptPath,{tokenHash,digest,createdAt:now}),
    rate?db.patch(ratePath,{count:count+1}):db.create(ratePath,{count:1,expiresAt:new Date(now.getTime()+3600000)}));
  return {writes,value:present(input.orderId,result.order)};
 });
}
export async function expireOne(id,db,now){
 const reservation="checkoutReservations/"+id,orderPath="orders/"+id,proofPath="paymentProofs/"+id;
 return db.transaction(async tx=>{
  const first=await db.get([reservation,orderPath,proofPath],tx);
  const queue=first.get(reservation),order=first.get(orderPath),proof=first.get(proofPath);
  if(!queue||!order)return{writes:[],value:"missing"};
  if(order.reservationState!=="Held")return{writes:[db.remove(reservation)],value:"resolved"};
  if(!canExpire(order,proof,now))return{writes:[db.patch(reservation,{nextCheckAt:new Date(now.getTime()+3600000)})],value:"held"};
  const pp=productPaths(order),data=await db.get(pp,tx);const changes=settleReservedStock(order,mapProducts(data,pp),{restore:true});
  const updates=[...changes].map(([key,patch])=>db.patch("products/"+key,{...patch,updatedAt:now}));
  const patch={reservationState:"Expired",stockRestored:true,paymentReady:false,orderStatus:"Cancelled",updatedAt:now};
  updates.push(db.patch(orderPath,patch),db.patch("orderTracking/"+id,{reservationState:"Expired",paymentReady:false,orderStatus:"Cancelled",updatedAt:now}),db.remove(reservation));
  return{writes:updates,value:"expired"};
 });
}
export {present};
