// Product Ajo is an external membership, never a Biserry checkout or savings wallet.
export const AJO_ORIGIN="https://ajoos-production.jayofforka.workers.dev";
export const AJO_CONFIG="biserry_product_ajo_v1";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function planId(raw){
 try{const u=new URL(String(raw).trim());if(u.origin!==AJO_ORIGIN||u.username||u.password||u.search||u.hash)return "";const id=u.pathname.match(/^\/p\/([0-9a-f-]+)$/)?.[1];return uuid.test(id||"")?id:""}catch{return ""}
}
export const invitation=id=>uuid.test(id||"")?AJO_ORIGIN+"/p/"+id:"";
export function publicPlanIds(raw){return [...new Set((Array.isArray(raw)?raw:[]).filter(id=>typeof id==="string"&&uuid.test(id)))].slice(0,12)}
const pos=n=>Number.isSafeInteger(n)&&n>0;
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function validatePlan(p,id){
 if(!p||p.version!==1||p.planId!==id||p.commercialReady!==true||p.category!=="food"||typeof p.name!=="string"||!p.name.trim()||p.name.length>70||typeof p.businessName!=="string"||!p.businessName.trim()||p.businessName.length>120||!["open","full","active","expired","paused"].includes(p.state)||!pos(p.capacity)||p.capacity<2||p.capacity>200||!Number.isInteger(p.remaining)||p.remaining<0||p.remaining>p.capacity||!["daily","weekly","monthly"].includes(p.frequency)||!pos(p.targetKobo)||!pos(p.regularTotalKobo)||!pos(p.finalTotalKobo)||!pos(p.installmentCount)||!date(p.firstDate)||!date(p.maturityDate)||p.firstDate>p.maturityDate||!Array.isArray(p.items)||!p.items.length||p.items.length>50)return null;
 if(p.state==="open"&&p.remaining===0)return null;
 if(["full","active"].includes(p.state)&&p.remaining!==0)return null;
 // All-in contribution amount, not the product principal or a delivery fee.
 const allInTotalKobo=(p.installmentCount-1)*p.regularTotalKobo+p.finalTotalKobo;
 if(!pos(allInTotalKobo)||allInTotalKobo<p.targetKobo)return null;
 if(!p.items.every(x=>x&&typeof x.name==="string"&&x.name.trim()&&x.name.length<=120&&typeof x.quantity==="string"&&x.quantity.length<=80))return null;
 return {planId:id,name:p.name,businessName:p.businessName,state:p.state,remaining:p.remaining,capacity:p.capacity,frequency:p.frequency,targetKobo:p.targetKobo,allInTotalKobo,regularTotalKobo:p.regularTotalKobo,finalTotalKobo:p.finalTotalKobo,installmentCount:p.installmentCount,firstDate:p.firstDate,maturityDate:p.maturityDate,items:p.items.map(x=>({name:x.name,quantity:x.quantity})),url:invitation(id)};
}
export async function loadPlan(id,transport=fetch){
 if(!invitation(id))return null;
 try{const r=await transport(AJO_ORIGIN+"/api/biserry/product-plan/"+id,{method:"GET",credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});return r.ok?validatePlan(await r.json(),id):null}catch{return null}
}
export const nairaKobo=k=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:k%100?2:0}).format(k/100);
