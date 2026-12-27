import {protectAdminPage} from "./admin-auth.js";
import {db,collection,addDoc,getDocs,doc,updateDoc,serverTimestamp} from "./firebase-service.js";
protectAdminPage();
const byId=id=>document.getElementById(id);
const zoneForm=byId("zoneForm"),zoneName=byId("zoneName"),zoneFee=byId("zoneFee"),zoneCommission=byId("zoneCommission"),zoneRiderEarning=byId("zoneRiderEarning"),coldChain=byId("zoneColdChainAvailable"),zonesTable=byId("zonesTable");
let zones=[],editing=null;
const money=a=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(a||0);
const esc=v=>String(v??"").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const status=message=>{byId("zoneStatus").textContent=message;};
function calc(){
  const fee=Number(zoneFee.value||0),pct=Number(zoneCommission.value||0),biserryCommission=Math.round(fee*pct/100),riderEarning=fee-biserryCommission;
  zoneRiderEarning.value=money(riderEarning);
  return {fee,commissionPercent:pct,biserryCommission,riderEarning};
}
zoneFee.addEventListener("input",calc);zoneCommission.addEventListener("input",calc);
async function loadZones(){
  const snap=await getDocs(collection(db,"delivery_zones"));
  zones=snap.docs.map(ds=>({id:ds.id,...ds.data()}));
  zonesTable.innerHTML=zones.map(z=>`<tr><td>${esc(z.zone||z.zoneName||z.name)}</td><td>${money(Number(z.fee||0))}</td><td>${Number(z.commissionPercent||0)}% • ${money(Number(z.biserryCommission||0))}</td><td><strong>${money(Number(z.riderEarning||0))}</strong></td><td>${z.coldChainAvailable===true?"Confirmed":"Not confirmed"}</td><td>${z.isActive===true?"Active":"Inactive"}</td><td><button type="button" class="editBtn" data-edit="${esc(z.id)}">Edit</button> <button type="button" class="editBtn" data-toggle="${esc(z.id)}">${z.isActive===true?"Deactivate":"Activate"}</button></td></tr>`).join("");
}
function resetEditor(){editing=null;zoneForm.reset();zoneCommission.value=20;calc();byId("saveZoneBtn").textContent="Save Zone";byId("cancelZoneEdit").hidden=true;}
zonesTable.addEventListener("click",async e=>{
 const z=zones.find(item=>item.id===(e.target.dataset.edit||e.target.dataset.toggle));if(!z)return;
 if(e.target.dataset.edit){editing=z;zoneName.value=z.zone||z.zoneName||z.name||"";zoneFee.value=z.fee;zoneCommission.value=z.commissionPercent;calc();coldChain.checked=z.coldChainAvailable===true;byId("saveZoneBtn").textContent="Update Zone";byId("cancelZoneEdit").hidden=false;zoneName.focus();return;}
 if(!confirm(`${z.isActive===true?"Deactivate":"Activate"} this delivery zone? Existing order records will be preserved.`))return;
 try{await updateDoc(doc(db,"delivery_zones",z.id),{isActive:z.isActive!==true,updatedAt:serverTimestamp()});await loadZones();status("Delivery zone availability updated.");}catch(err){status(err.message);}
});
byId("cancelZoneEdit").addEventListener("click",resetEditor);
zoneForm.addEventListener("submit",async e=>{
 e.preventDefault();const x=calc(),zone=zoneName.value.trim();if(!zone||!Number.isFinite(x.fee)||x.fee<0||!Number.isFinite(x.commissionPercent)||x.commissionPercent<0||x.commissionPercent>100){status("Enter a valid zone, fee and commission.");return}
 if(coldChain.checked&&editing?.coldChainAvailable!==true&&!confirm("Confirm that safe temperature-controlled delivery is currently available in this zone."))return;
 byId("saveZoneBtn").disabled=true;
 try{const data={zone,...x,coldChainAvailable:coldChain.checked,updatedAt:serverTimestamp()};
   if(editing)await updateDoc(doc(db,"delivery_zones",editing.id),data);
   else await addDoc(collection(db,"delivery_zones"),{...data,isActive:true,createdAt:serverTimestamp()});
   resetEditor();await loadZones();status("Delivery zone saved.");
 }catch(err){status(err.message);}finally{byId("saveZoneBtn").disabled=false;}
});
calc();loadZones().catch(e=>status(e.message));
