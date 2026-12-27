/** This on-device list is only an enquiry draft. It never submits a quote or reserves stock. */
export const REQUEST_KEY="biserryQuoteListV1", REQUEST_EVENT="biserry-list-changed";
const str=(v,n)=>String(v??"").trim().slice(0,n);
export function validRequestLine(input){
 const name=str(input?.name,120),unit=str(input?.unit,40)||"pack",quantity=Number(input?.quantity??1),productId=str(input?.productId,160),variantId=str(input?.variantId,160);
 if(!name||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000)return null;
 const id=productId?"p:"+productId+"::"+variantId:"n:"+name.toLowerCase()+"::"+unit.toLowerCase();
 return {id,name,unit,quantity,productId,variantId};
}
export function readRequestList(storage=localStorage){
 try{const data=JSON.parse(storage.getItem(REQUEST_KEY)||"[]");if(!Array.isArray(data))return [];const result=[];for(const r of data){const row=validRequestLine(r);if(row&&!result.some(x=>x.id===row.id))result.push(row);if(result.length===30)break;}return result;}catch{return []}
}
function persist(rows,storage){
 try{storage.setItem(REQUEST_KEY,JSON.stringify(rows));if(typeof window!=="undefined")window.dispatchEvent(new Event(REQUEST_EVENT));return true;}catch{return false}
}
export function addRequestLine(input,storage=localStorage){
 const row=validRequestLine(input);if(!row)return {ok:false,reason:"Enter a product and whole quantity."};
 const rows=readRequestList(storage),existing=rows.find(x=>x.id===row.id);
 if(existing)return {ok:true,already:true,rows};
 if(rows.length>=30)return {ok:false,reason:"Your list has 30 items. Ask for prices before adding more."};
 rows.push(row);return {ok:persist(rows,storage),already:false,rows};
}
export function changeRequestQuantity(id,qty,storage=localStorage){
 const n=Number(qty);if(!Number.isSafeInteger(n)||n<1||n>10000)return false;
 const rows=readRequestList(storage),row=rows.find(x=>x.id===id);if(!row)return false;row.quantity=n;return persist(rows,storage);
}
export function removeRequestLine(id,storage=localStorage){return persist(readRequestList(storage).filter(r=>r.id!==id),storage)}
export function markRequestsSent(sent,storage=localStorage){
 const items=Array.isArray(sent)?sent:[];
 const rows=readRequestList(storage).filter(row=>!items.some(i=>i.name===row.name&&i.unit===row.unit&&Number(i.quantity)===row.quantity));
 return persist(rows,storage);
}
