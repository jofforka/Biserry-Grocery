import {db,doc,getDoc} from "./firebase-service.js";
export const CHECKOUT_WORKER="https://biserry-checkout.jayofforka.workers.dev";
export async function checkoutConfiguration(){
 const s=await getDoc(doc(db,"app_config","checkout"));
 if(s.metadata?.fromCache||s.metadata?.hasPendingWrites)throw new Error("Checkout settings cannot be verified. Check your connection.");
 const d=s.exists()?s.data():{};
 if(d.mode!=="immediate-v1")return{immediate:false};
 if(d.apiUrl!==CHECKOUT_WORKER||typeof d.turnstileSiteKey!=="string"||!d.turnstileSiteKey.trim())throw new Error("Checkout has not been configured.");
 return{immediate:true,apiUrl:d.apiUrl,siteKey:d.turnstileSiteKey};
}
export function newBuyerToken(){
 const bytes=crypto.getRandomValues(new Uint8Array(32));return Array.from(bytes).map(v=>v.toString(16).padStart(2,"0")).join("");
}
export async function reserveOrder(config,data,user){
 const token=user?await user.getIdToken():null;
 const response=await fetch(config.apiUrl+"/v1/reserve",{method:"POST",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(data)});
 const result=await response.json();
 if(!response.ok){const e=new Error(result.error||"Order could not be confirmed.");e.status=response.status;throw e}
 if(result.orderId!==data.orderId||!Array.isArray(result.items)||!Number.isFinite(result.total))throw new Error("Order confirmation could not be verified. Retry this same checkout.");
 return result;
}
export function mountCheckoutVerification(element,siteKey,onChange){
 return new Promise((resolve,reject)=>{
  const render=()=>{try{const widget=window.turnstile.render(element,{sitekey:siteKey,action:"checkout",callback:onChange,"expired-callback":()=>onChange(""),"error-callback":()=>onChange("")});resolve(()=>window.turnstile.reset(widget));}catch{reject(new Error("Checkout security verification could not load."));}};
  if(window.turnstile){render();return}
  const script=document.createElement("script");script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";script.async=true;script.onload=render;script.onerror=()=>reject(new Error("Checkout security verification could not load."));document.head.append(script);
 });
}
