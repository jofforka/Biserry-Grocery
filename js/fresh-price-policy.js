import {productSection} from "./catalogue-sections.js";
export const PRICE_HEADERS=["productId","variantId","name","option","supplierCost","sellingPrice","availableQuantity"];
export function parseCsv(text) {
  const rows=[];let row=[],field="",quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'&&text[i+1]==='"'){field+='"';i++;}
      else if(c==='"')quoted=false;
      else field+=c;
    }else if(c==='"'&&!field)quoted=true;
    else if(c===','){row.push(field);field="";}
    else if(c==='\n'){row.push(field.replace(/\r$/,""));rows.push(row);row=[];field="";}
    else field+=c;
  }
  if(quoted)throw new Error("Unclosed quoted field in CSV.");
  if(field||row.length){row.push(field.replace(/\r$/,""));rows.push(row)}
  if(!rows.length)throw new Error("Empty CSV.");
  const header=rows.shift().map((v,i)=>i===0?v.replace(/^\uFEFF/,"").trim():v.trim());
  if(!PRICE_HEADERS.every(v=>header.includes(v))||new Set(header).size!==header.length)throw new Error("Use the Fresh Food pricing template with all named columns.");
  return rows.filter(row=>row.some(v=>v.trim())).map((r,i)=>{
    if(r.length!==header.length)throw new Error("CSV row "+(i+2)+" has the wrong number of columns.");
    return Object.fromEntries(header.map((h,j)=>[h,r[j].trim()]));
  });
}
const numeric=(raw,label)=>{
  if(String(raw??"").trim()==="")return null;
  if(!/^\d+(?:\.\d{1,2})?$/.test(String(raw)))throw new Error(label+" must be a non-negative number (no currency symbols).");
  const n=Number(raw);if(!Number.isFinite(n)||n<0||n>1e9)throw new Error(label+" is outside the accepted range.");
  return n;
};
export function planFreshPriceRows(products,rows) {
  const byId=new Map(products.map(p=>[String(p.id),p])),seen=new Set(),changes=[];
  for(const row of rows){
    const key=row.productId+"\0"+row.variantId;
    if(seen.has(key))throw new Error("Duplicate product/variant row: "+row.name);
    seen.add(key);
    const p=byId.get(row.productId);
    if(!p||productSection(p)!=="fresh")throw new Error("Not a Fresh Food product: "+row.name);
    const v=p.hasVariants?(p.variants||[]).find(v=>String(v.id)===row.variantId&&v.isActive!==false):null;
    if(p.hasVariants&&!v||!p.hasVariants&&row.variantId)throw new Error("Invalid or inactive product option: "+row.name+" "+row.option);
    if(row.name!==p.name||(v&&row.option!==v.name))throw new Error("Product or option changed; download a new template: "+row.name);
    const supplierCost=numeric(row.supplierCost,"Supplier cost"),sellingPrice=numeric(row.sellingPrice,"Selling price"),availableQuantity=numeric(row.availableQuantity,"Quantity");
    if(sellingPrice!==null&&sellingPrice<=1)throw new Error("Selling price must be above ₦1: "+row.name);
    if(availableQuantity!==null&&!Number.isInteger(availableQuantity))throw new Error("Available quantity must be a whole number of the selected pack: "+row.name);
    if(supplierCost!==null&&sellingPrice!==null&&sellingPrice<supplierCost)throw new Error("Selling below supplier cost: "+row.name);
    if(supplierCost===null&&sellingPrice===null&&availableQuantity===null)continue;
    changes.push({productId:row.productId,variantId:row.variantId||null,name:p.name,option:v?.name||"",supplierCost,sellingPrice,availableQuantity,previousPrice:Number((v||p).price||0),previousQuantity:Number((v||p).stock||0)});
  }
  return changes;
}
export function applyFreshPricePlan(product,operations,changes){
  if(productSection(product)!=="fresh")throw new Error("Collection changed. Reopen the pricing desk.");
  const privateData={...operations}, update={};
  const variants=Array.isArray(product.variants)?product.variants.map(x=>({...x})):[],metadata={...(operations.variantMetadata||{})};
  let publicChanged=false;
  for(const c of changes){
    const current=product.hasVariants?variants.find(x=>String(x.id)===c.variantId&&x.isActive!==false):product;
    if(!current||product.name!==c.name||(c.variantId&&current.name!==c.option)||Number(current.price||0)!==c.previousPrice||Number(current.stock||0)!==c.previousQuantity)throw new Error("Price, stock or option changed. Reopen the pricing desk: "+c.name);
    const entry=c.variantId?{...(metadata[c.variantId]||{})}:privateData;
    const cost=c.supplierCost??entry.costPrice??entry.estimatedCost;
    const price=c.sellingPrice??Number(current.price||0);
    if(Number.isFinite(cost)&&cost>0&&price<cost&&c.sellingPrice!==null)throw new Error("Selling price is below recorded cost: "+c.name);
    if(c.supplierCost!==null){entry.costPrice=c.supplierCost;if(c.variantId)metadata[c.variantId]=entry;}
    if(c.sellingPrice!==null||c.availableQuantity!==null){
      const target=c.variantId?current:update;
      if(c.sellingPrice!==null)target.price=c.sellingPrice;
      if(c.availableQuantity!==null)target.stock=c.availableQuantity;
      publicChanged=true;
    }
  }
  privateData.variantMetadata=metadata;
  if(product.hasVariants&&publicChanged){
    update.variants=variants;
    update.stock=variants.filter(v=>v.isActive!==false).reduce((sum,v)=>sum+Number(v.stock||0),0);
    update.price=Number(variants.find(v=>v.isActive!==false)?.price||product.price||0);
  }
  return {publicData:update,privateData,publicChanged};
}
export function exportPricingRows(products) {
  return products.filter(p=>productSection(p)==="fresh").flatMap(p=>{
    const options=p.hasVariants?(p.variants||[]).filter(v=>v.isActive!==false):[null];
    return options.map(v=>[p.id,v?.id||"",p.name,v?.name||"","","",""]);
  });
}
export function formatCsv(rows){
  return rows.map(r=>r.map(v=>'"'+String(v??"").replaceAll('"','""')+'"').join(",")).join("\r\n");
}
