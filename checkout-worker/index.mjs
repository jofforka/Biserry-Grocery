import {createFirestore} from "./firestore.mjs";
import {normalizeRequest,CheckoutError} from "../js/order-reservation-policy.js";
import {commitReservation,expireOne,present} from "./reservation-service.mjs";
const te=new TextEncoder();
const origins=new Set(["https://biserrygrocery.com","https://www.biserrygrocery.com"]);
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",te.encode(v)))).map(n=>n.toString(16).padStart(2,"0")).join("");
const json=(value,status,origin)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",...(origins.has(origin)?{"Access-Control-Allow-Origin":origin}:{})}});
const bad=(msg,status=400)=>{throw new CheckoutError(msg,status)};
const configured=env=>Boolean(env.GOOGLE_SERVICE_ACCOUNT_EMAIL&&env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY&&env.FIREBASE_PROJECT_ID&&env.FIREBASE_WEB_API_KEY&&env.TURNSTILE_SECRET&&env.BUYER_RATE_PEPPER);
async function identity(token,env){
 if(!token)return{};
 const r=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+encodeURIComponent(env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({idToken:token})});
 if(!r.ok)bad("Your sign-in expired. Please sign in again.",401);
 const user=(await r.json()).users?.[0];if(!user?.localId||user.disabled)bad("Your account cannot make an order.",401);
 return {uid:user.localId,email:user.email||""};
}
async function turnstile(token,ip,env){
 if(typeof token!=="string"||!token||token.length>2048)bad("Please complete the checkout security check.",400);
 const fd=new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token,remoteip:ip});
 const r=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:fd});
 if(!r.ok)bad("Checkout verification is unavailable. Try again.",503);
 const v=await r.json();
 if(!v.success||!["biserrygrocery.com","www.biserrygrocery.com"].includes(v.hostname)||v.action!=="checkout")bad("Checkout verification expired. Try again.",400);
}
async function reserve(request,env){
 if(!configured(env))bad("Immediate checkout is not configured.",503);
 const raw=await request.text();if(raw.length>40000)bad("Basket request is too large.",413);
 let body;try{body=JSON.parse(raw)}catch{bad("Invalid checkout.",400)}
 const input=normalizeRequest(body),ip=request.headers.get("CF-Connecting-IP");if(!ip)bad("Checkout security check unavailable.",503);
 const authHeader=request.headers.get("Authorization")||"",token=authHeader.startsWith("Bearer ")?authHeader.slice(7):"";
 const buyer=await identity(token,env),tokenHash=await hash(input.buyerToken),digest=await hash(JSON.stringify({...input,buyerToken:undefined,uid:buyer.uid||null}));
 const now=new Date(),bucket=await hash(env.BUYER_RATE_PEPPER+":"+ip+":"+Math.floor(now.getTime()/(30*60*1000)));
 const ratePath="checkoutRateLimits/"+bucket,orderPath="orders/"+input.orderId,reservationPath="checkoutReservations/"+input.orderId,receiptPath="checkoutReceipts/"+input.orderId;
 const db=createFirestore(env),already=await db.get([receiptPath,orderPath]);
 if(already.get(receiptPath)){const rr=already.get(receiptPath),order=already.get(orderPath);if(rr.tokenHash!==tokenHash||rr.digest!==digest||!order)bad("Order reference cannot be reused.",409);return present(input.orderId,order)}
 // The anti-abuse proof is consumed only for a new reservation, not retry of an existing order.
 await turnstile(body.turnstileToken,ip,env);
 return commitReservation({db,input,buyer,tokenHash,digest,bucket,now});
}

export default {
 async fetch(request,env){
  const origin=request.headers.get("Origin")||"",url=new URL(request.url);
  if(url.pathname==="/health"&&request.method==="GET")return json({service:"biserry-checkout",version:1,configured:configured(env)},configured(env)?200:503,origin);
  if(!origins.has(origin))return json({error:"Origin not allowed."},403,origin);
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"Content-Type,Authorization","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin"}});
  if(url.pathname!=="/v1/reserve"||request.method!=="POST")return json({error:"Not found."},404,origin);
  try{return json(await reserve(request,env),200,origin)}
  catch(e){return json({error:e instanceof CheckoutError?e.message:"Checkout could not be completed. Review your basket or retry the same order; do not transfer until confirmed."},e instanceof CheckoutError?e.status:503,origin)}
 },
 async scheduled(event,env){if(!configured(env))return;const db=createFirestore(env),now=new Date();for(const id of await db.due(now)){try{await expireOne(id,db,now)}catch{console.warn("Biserry reservation reconciliation needs attention.")}}}
};
