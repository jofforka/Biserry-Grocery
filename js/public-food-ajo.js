import {db,doc,getDoc} from "./firebase-service.js";
import {AJO_CONFIG,publicPlanIds,loadPlan,nairaKobo} from "./product-ajo-policy.js";
const status=document.getElementById("ajoPlanStatus"), grid=document.getElementById("ajoPlanGrid"), empty=document.getElementById("ajoPlanEmpty"),myAjo=document.getElementById("myAjoLink");
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const day=s=>new Intl.DateTimeFormat("en-NG",{dateStyle:"long",timeZone:"UTC"}).format(new Date(s+"T12:00:00Z"));
const labels={open:"Open to join",full:"Full · awaiting approvals",active:"Group started",expired:"Enrollment closed",paused:"Not accepting members"};
function card(plan){
 const n=el("article",undefined,"foodAjoCard");
 n.append(el("span",labels[plan.state],"foodAjoBadge"),el("h3",plan.name),el("p",plan.businessName),el("strong",nairaKobo(plan.regularTotalKobo),"foodAjoAmount"),el("p",plan.frequency+" contribution · fees included"),el("p",plan.remaining+" of "+plan.capacity+" places available","foodAjoPlaces"),el("p","First contribution: "+day(plan.firstDate)),el("p","Savings completion: "+day(plan.maturityDate)));
 const details=el("details"),sum=el("summary","What is inside this basket?"),list=el("ul");
 for(const item of plan.items)list.append(el("li",item.quantity+" "+item.name));details.append(sum,list,el("p","Target before fees: "+nairaKobo(plan.targetKobo)),el("p",plan.installmentCount+" contributions; final contribution "+nairaKobo(plan.finalTotalKobo)));n.append(details);
 if(plan.state==="open"){
  const btn=el("a","Join this plan on AjoOS →","btn");btn.href=plan.url;btn.rel="noreferrer";n.append(btn);
 }else{const btn=el("a","View plan on AjoOS","btn outline");btn.href=plan.url;btn.rel="noreferrer";n.append(btn)}
 return n;
}
let generation=0;
async function refresh(){
 const run=++generation;status.textContent="Checking available plans…";grid.replaceChildren();empty.hidden=true;if(myAjo)myAjo.hidden=true;
 try{const config=await getDoc(doc(db,"app_config",AJO_CONFIG)),ids=publicPlanIds(config.exists()?config.data().planIds:[]);const plans=(await Promise.all(ids.map(id=>loadPlan(id)))).filter(Boolean);if(run!==generation)return;
   grid.replaceChildren(...plans.map(card));empty.hidden=plans.length>0;if(myAjo)myAjo.hidden=plans.length===0;status.textContent=plans.length?plans.length+" food savings plan"+(plans.length===1?"":"s"):"No active savings packages available.";
 }catch{if(run!==generation)return;empty.hidden=false;status.textContent="Savings plans are temporarily unavailable. Please check again later."}
}
refresh();window.addEventListener("pageshow",e=>{if(e.persisted)refresh()});
