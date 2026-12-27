import {protectAdminPage} from "./admin-auth.js";
import {db,doc,getDoc,setDoc,serverTimestamp} from "./firebase-service.js";
import {AJO_CONFIG,planId,publicPlanIds,invitation,loadPlan} from "./product-ajo-policy.js";
const $=id=>document.getElementById(id),ref=doc(db,"app_config",AJO_CONFIG);
let busy=false;
async function run(fn){if(busy)return;busy=true;try{await fn()}catch(e){$("ajoAdminStatus").textContent=e.message||"Unable to complete the action."}finally{busy=false}}
if(await protectAdminPage()){try{const s=await getDoc(ref);$("ajoLinks").value=publicPlanIds(s.exists()?s.data().planIds:[]).map(invitation).join("\n");$("ajoAdmin").hidden=false;$("ajoAdminStatus").textContent="Ready. No plan changes have been made."}catch{$("ajoAdminStatus").textContent="Could not read plan settings."}}
$("ajoForm").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
 const lines=$("ajoLinks").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),ids=lines.map(planId);
 if(!lines.length||lines.length>12||ids.some(id=>!id)||new Set(ids).size!==ids.length||!$("ajoConfirmed").checked)throw Error("Enter 1–12 unique exact Product Ajo invitation links and confirm your review.");
 const records=await Promise.all(ids.map(id=>loadPlan(id)));
 if(records.some(p=>!p||p.state!=="open"))throw Error("At least one plan is unavailable, closed, not commercial, or not a verified capped food plan. Nothing was published.");
 // Public document deliberately contains IDs only. No customer, account or private supplier data.
 await setDoc(ref,{version:1,planIds:ids,updatedAt:serverTimestamp()});
 $("ajoAdminStatus").textContent="Verified links published. Customers join on AjoOS; no payment was created.";
})});
$("ajoPause").addEventListener("click",()=>run(async()=>{if(!confirm("Hide all food savings cards? Existing members remain in AjoOS."))return;await setDoc(ref,{version:1,planIds:[],updatedAt:serverTimestamp()});$("ajoLinks").value="";$("ajoConfirmed").checked=false;$("ajoAdminStatus").textContent="Savings cards hidden. Existing AjoOS plans unchanged."}));
