import {productSection} from "./catalogue-sections.js";
import {unitEconomics} from "./catalogue-refresh-policy.js";
const round=n=>Math.round(n*100)/100;
const moneyNumber=(v,label)=>{if(String(v??"").trim()==="")throw Error("Enter "+label+" (zero if not applicable).");const n=Number(v);if(!Number.isFinite(n)||n<0||n>1e9)throw Error("Invalid "+label+".");return n;};
export function activeCostRows(products,operations){
 return products.filter(p=>p.isActive===true).flatMap(p=>{
  const op=operations.get(String(p.id))||{};
  const choices=p.hasVariants?(p.variants||[]).filter(v=>v.isActive!==false):[null];
  return choices.map(v=>{
   const meta=v?op.variantMetadata?.[String(v.id)]||{}:op;
   const cost=Number(meta.costPrice);
   const price=Number((v||p).price);
   const economics=unitEconomics(cost,price);
   return {id:String(p.id)+"::"+(v?.id||""),name:p.name+(v?" · "+v.name:p.packSize?" · "+p.packSize:""),section:productSection(p),price:Number.isFinite(price)&&price>0?price:null,cost:economics?cost:null,economics,availabilityMode:(v||p).availabilityMode||"legacy",stockSnapshotDate:p.stockSnapshotDate||"",stockValidUntil:p.stockValidUntil||""};
  });
 }).sort((a,b)=>a.name.localeCompare(b.name));
}
export function basketContribution(rows,expenses){
 if(!Array.isArray(rows)||!rows.length)throw Error("Add at least one pack to the basket.");
 const ids=new Set();let retail=0,cost=0;
 for(const row of rows){
  if(ids.has(row.id))throw Error("Combine repeated pack selections.");ids.add(row.id);
  if(!Number.isInteger(row.qty)||row.qty<1||row.qty>10000)throw Error("Pack quantity must be a whole number between 1 and 10,000.");
  if(row.cost===null||row.price===null||!(row.cost>0)||!(row.price>0))throw Error("Enter verified pack costs and prices before estimating contribution.");
  retail+=row.price*row.qty;cost+=row.cost*row.qty;
 }
 const deliveryCollected=moneyNumber(expenses.deliveryCollected,"customer delivery charge"),deliveryCost=moneyNumber(expenses.deliveryCost,"actual delivery cost"),packaging=moneyNumber(expenses.packaging,"packing and cold-chain cost"),paymentFee=moneyNumber(expenses.paymentFee,"payment fees"),reserve=moneyNumber(expenses.reserve,"spoilage/refund reserve"),other=moneyNumber(expenses.other,"other variable costs");
 const gross=round(retail-cost),revenue=round(retail+deliveryCollected),variable=round(cost+deliveryCost+packaging+paymentFee+reserve+other),contribution=round(revenue-variable);
 return {retail:round(retail),cost:round(cost),gross,revenue,variable,contribution,contributionMarginPct:revenue>0?round(contribution/revenue*100):null};
}
