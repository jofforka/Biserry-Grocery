import {protectAdminPage} from "./admin-auth.js";
import {db,collection,getDocs} from "./firebase-service.js";
import {activeCostRows,basketContribution} from "./profitability-policy.js";
const $=id=>document.getElementById(id),fmt=n=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:2}).format(n);
let rows=[];const basket=new Map();
const cells=(parent,values)=>{const tr=document.createElement("tr");for(const v of values){const td=document.createElement("td");td.textContent=v;tr.append(td);}parent.append(tr);return tr;};
function renderProducts(){
 const q=$("profitSearch").value.trim().toLowerCase(),target=$("profitRows");target.replaceChildren();
 for(const r of rows.filter(x=>x.name.toLowerCase().includes(q))){
  cells(target,[r.name,r.cost===null?"Not recorded":fmt(r.cost),r.price===null?"Not set":fmt(r.price),r.economics?fmt(r.economics.grossProfit):"—",r.economics?r.economics.grossMarginPct+"%":"—",r.economics?r.economics.actualMarkupPct+"%":"—"]);
 }
}
function renderBasket(){
 const target=$("basketRows");target.replaceChildren();$("basketSummary").hidden=true;
 for(const r of basket.values()){
  const tr=cells(target,[r.name,String(r.qty),fmt(r.qty*r.price),fmt(r.qty*r.cost)]),td=document.createElement("td"),btn=document.createElement("button");
  btn.type="button";btn.className="btn outline";btn.textContent="Remove";btn.addEventListener("click",()=>{basket.delete(r.id);renderBasket();});td.append(btn);tr.append(td);
 }
}
async function start(){
 if(!await protectAdminPage())return;
 try{
  const [publicDocs,privateDocs]=await Promise.all([getDocs(collection(db,"products")),getDocs(collection(db,"productOperations"))]);
  rows=activeCostRows(publicDocs.docs.map(d=>({id:d.id,...d.data()})),new Map(privateDocs.docs.map(d=>[d.id,d.data()])));
  const eligible=rows.filter(r=>r.economics);
  $("profitStatus").textContent=rows.length+" active product packs · "+eligible.length+" with recorded actual-cost fields · "+(rows.length-eligible.length)+" need cost or price review. A recorded cost is not proof of today's supplier quote.";
  for(const r of eligible){const o=document.createElement("option");o.value=r.id;o.textContent=r.name+" • "+fmt(r.price);$("basketProduct").append(o);}
  renderProducts();
 }catch(error){$("profitStatus").textContent="Could not read private pricing. "+error.message;}
}
$("profitSearch").addEventListener("input",renderProducts);
$("basketAdd").addEventListener("submit",e=>{e.preventDefault();const r=rows.find(x=>x.id===$("basketProduct").value&&x.economics),q=Number($("basketQuantity").value);if(!r||!Number.isInteger(q)||q<1)return;const total=q+(basket.get(r.id)?.qty||0);if(total>10000){$("basketMessage").textContent="Maximum 10,000 packs per selection.";return;}basket.set(r.id,{...r,qty:total});$("basketMessage").textContent="Pack added.";renderBasket();});
const fields=["deliveryCollected","deliveryCost","packaging","paymentFee","reserve","other"];
for(const id of fields)$(id).addEventListener("input",()=>{$("basketSummary").hidden=true;});
$("expenseForm").addEventListener("submit",e=>{e.preventDefault();const summary=$("basketSummary");summary.hidden=true;try{
 const result=basketContribution([...basket.values()],Object.fromEntries(fields.map(id=>[id,$(id).value])));
 const grid=document.createElement("div");grid.className="metricGrid";for(const [label,value] of [["Product gross profit",fmt(result.gross)],["Total collected",fmt(result.revenue)],["Variable costs",fmt(result.variable)],["Estimated contribution",fmt(result.contribution)],["Contribution margin",result.contributionMarginPct+"%"]]){const item=document.createElement("div"),title=document.createElement("small"),amount=document.createElement("strong");title.textContent=label;amount.textContent=value;item.append(title,amount);grid.append(item);}summary.replaceChildren(grid);summary.dataset.loss=String(result.contribution<0);summary.hidden=false;$("basketMessage").textContent=result.contribution<0?"This basket loses money on the supplied assumptions.":"Estimated contribution, before overheads and tax. Not realized profit.";
 }catch(error){$("basketMessage").textContent=error.message;}});
start();
