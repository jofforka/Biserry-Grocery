import {productSection} from "./catalogue-sections.js";
import {publicSku} from "./catalogue-privacy.js";

const clean=s=>String(s??"").trim();
const norm=s=>clean(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g," ").trim();
const header=s=>norm(s).replaceAll(" ","");
const aliases={
  productId:["productid","biserryproductid"],variantId:["variantid","optionid"],
  name:["name","productname","product","item","itemname","description"],
  sku:["sku","productsku","itemcode","barcode","code"],
  variantSku:["variantsku","optioncode","optionsku"],
  option:["option","variant","variantname","size","pack","packsize","unit"],
  category:["category","department"],brand:["brand","manufacturer"],
  cost:["cost","costprice","wholesaleprice","wholesalecost","supplierprice","suppliercost","purchaseprice","wholesale","unitcost","price","amount"],
  quantity:["quantity","availablequantity","qty","stock","availableqty","units"],
  available:["available","availability","instock"],
  markup:["markup","markuppct","profitpercentage","profitpercent"],
  sellingPrice:["sellingprice","retailprice","publicprice"],
  createNew:["createnew","newproduct"]
};
function parseTable(text){
  if(typeof text!=="string"||!text.trim())throw new Error("The price list is empty.");
  if(text.length>2_000_000)throw new Error("The price list is too large. Use a smaller verified list.");
  const delimiter=text.split(/\r?\n/)[0].includes("\t")?"\t":",";
  const rows=[];let row=[],field="",quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}
    else if(c==='"'&&!field)quoted=true;
    else if(c===delimiter){row.push(field);field="";}
    else if(c==="\n"){row.push(field.replace(/\r$/,""));rows.push(row);row=[];field="";}
    else field+=c;
  }
  if(quoted)throw new Error("The list contains an unclosed quote.");
  if(field||row.length){row.push(field.replace(/\r$/,""));rows.push(row);}
  return rows.filter(r=>r.some(v=>clean(v)));
}
export function parseSupplierList(text){
  const table=parseTable(text),labels=table.shift().map(header);
  if(labels.some(v=>["marginpct","margin","grossmargin","grossmarginpct","marginpercentage","grossmarginpercentage"].includes(v)))throw new Error("Margin is not markup. Rename the column to markupPct only if it is a percentage added to wholesale cost. Otherwise enter an approved sellingPrice.");
  if(new Set(labels).size!==labels.length)throw new Error("Duplicate header in price sheet.");
  const map={};
  for(const [key,options] of Object.entries(aliases)){
    const matches=labels.map((label,i)=>options.includes(label)?i:-1).filter(i=>i>=0);
    if(matches.length>1)throw new Error("Use one column for "+key+".");
    if(matches.length)map[key]=matches[0];
  }
  if(map.name===undefined||map.cost===undefined)throw new Error("Include product name and wholesale unit cost columns.");
  return table.map((r,i)=>{
    if(r.length!==labels.length)throw new Error("Row "+(i+2)+" has the wrong number of columns.");
    return {...Object.fromEntries(Object.keys(aliases).map(k=>[k,map[k]===undefined?"":clean(r[map[k]]??"")])),rowNumber:i+2};
  });
}
function number(value,label,{optional=false,max=1e9,integer=false}={}){
 const txt=clean(value);
 if(!txt&&optional)return null;
 const normalized=txt.replace(/^₦\s*/,"").replace(/,/g,"");
 if(!/^\d+(?:\.\d{1,2})?$/.test(normalized))throw new Error(label+" must be a non-negative number.");
 const n=Number(normalized);
 if(!Number.isFinite(n)||n>max||integer&&!Number.isInteger(n))throw new Error(label+" is out of range.");
 return n;
}
export function calculateRetail(cost,percent,step=1){
 if(!Number.isFinite(cost)||cost<=0||!Number.isFinite(percent)||percent<0||percent>300||![1,5,10,50,100].includes(step))throw new Error("Invalid wholesale cost, markup or rounding.");
 return Math.ceil((cost*(1+percent/100)-1e-8)/step)*step;
}
const activeVariant=v=>v.isActive!==false;
export function unitEconomics(cost,retail){
 const c=Number(cost),r=Number(retail);
 if(!Number.isFinite(c)||c<=0||!Number.isFinite(r)||r<=0)return null;
 return {grossProfit:Math.round((r-c)*100)/100,grossMarginPct:Math.round((r-c)/r*10000)/100,actualMarkupPct:Math.round((r-c)/c*10000)/100};
}
const priceStock=p=>({name:p.name,sku:p.sku||"",category:p.category||"",storefrontSection:productSection(p),price:Number(p.price||0),stock:Number(p.stock||0),reservedStock:Number(p.reservedStock||0),isActive:p.isActive===true,hasVariants:!!p.hasVariants,availabilityMode:p.availabilityMode||"",stockSnapshotDate:p.stockSnapshotDate||"",stockValidUntil:p.stockValidUntil||"",variants:(p.variants||[]).map(v=>({id:String(v.id),name:v.name,sku:v.sku||"",price:Number(v.price||0),stock:Number(v.stock||0),reservedStock:Number(v.reservedStock||0),isActive:activeVariant(v),availabilityMode:v.availabilityMode||""}))});
export function catalogueFingerprint(p){return JSON.stringify(priceStock(p));}
const bySku=(p,s)=>s&&publicSku(p.sku).toLowerCase()===publicSku(s).toLowerCase();
function matchRow(row,products,section){
 const inside=products.filter(p=>productSection(p)===section);
 let candidates=inside;
 if(row.productId)candidates=inside.filter(p=>String(p.id)===row.productId);
 else if(row.sku){const exact=inside.filter(p=>bySku(p,row.sku));candidates=exact.length?exact:inside.filter(p=>norm(p.name)===norm(row.name));}
 else if(row.variantSku){const exact=inside.filter(p=>(p.variants||[]).some(v=>bySku(v,row.variantSku)));candidates=exact.length?exact:inside.filter(p=>norm(p.name)===norm(row.name));}
 else candidates=inside.filter(p=>norm(p.name)===norm(row.name));
 // Exact name is a second verification signal whenever a stable identifier is provided.
 if(candidates.length&&row.name)candidates=candidates.filter(p=>norm(p.name)===norm(row.name));
 if(candidates.length!==1)return {error:candidates.length?"Multiple matching products":"No exact product match"};
 const p=candidates[0];let variant=null;
 if(p.hasVariants){
   if(row.variantId)variant=(p.variants||[]).find(v=>String(v.id)===row.variantId);
   else if(row.variantSku){const matches=(p.variants||[]).filter(v=>bySku(v,row.variantSku));if(matches.length===1)variant=matches[0];else if(!matches.length&&row.option){const byName=(p.variants||[]).filter(v=>norm(v.name)===norm(row.option));if(byName.length===1)variant=byName[0];}}
   else if(row.option){const matches=(p.variants||[]).filter(v=>norm(v.name)===norm(row.option));if(matches.length===1)variant=matches[0];}
   if(!variant||row.option&&norm(variant.name)!==norm(row.option))return {error:"No exact size or variant match"};
 }else{
   if(row.variantId||row.variantSku)return {error:"Product does not have that variant"};
   if(row.option&&p.packSize&&norm(row.option)!==norm(p.packSize))return {error:"Pack size does not match"};
 }
 return {product:p,variant};
}
const categories=["grains","oil","spices","fresh","drinks","household","meat","fish","seafood","frozen","produce","poultry"];
function availabilityMode(row,quantity){
  const state=norm(row.available);
  if(["preorder","pre order","pre order only","enquiry","inquiry","confirm availability"].includes(state)){
    if(quantity!==null)throw new Error("Leave quantity blank for preorder or enquiry; this is not confirmed physical stock.");
    return ["preorder","pre order","pre order only"].includes(state)?"preorder":"enquiry";
  }
  if(["no","false","out of stock","unavailable","0"].includes(state)){
    if(quantity!==null&&quantity>0)throw new Error("Unavailable status conflicts with a positive confirmed quantity.");
    return "unavailable";
  }
  if(state&&!["yes","true","available","in stock","1","confirmed"].includes(state))throw new Error("Unrecognized availability state.");
  if(quantity===0){if(state==="confirmed")throw new Error("Confirmed availability conflicts with zero stock.");return "unavailable";}
  if(state==="confirmed"&&quantity===null)throw new Error("Confirmed stock requires a physical pack quantity.");
  return quantity===null?"enquiry":"confirmed";
}
export function masterCandidates(masterIndex,section,products=[]){
 const names=new Set(products.map(p=>norm(p.name))),codes=new Set(products.map(p=>publicSku(p.sku).toLowerCase()).filter(Boolean));
 return (Array.isArray(masterIndex)?masterIndex:[]).filter(m=>m?.n&&categories.includes(norm(m.c))&&productSection({name:m.n,category:m.c})===section&&!names.has(norm(m.n))&&(!m.k||!codes.has(publicSku(m.k).toLowerCase())));
}
const lagosToday=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat("en",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(p=>[p.type,p.value]));return parts.year+"-"+parts.month+"-"+parts.day;};
const isoDay=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export function planCatalogueRefresh(products,rows,{section,markupPct,roundingStep=1,supplier="",masterIndex=[],snapshotDate="",validUntil="",today=lagosToday()}){
 if(snapshotDate&&(!isoDay(snapshotDate)||snapshotDate>today))throw new Error("Stock snapshot must be a valid date not later than today.");
 if(validUntil&&(!snapshotDate||!isoDay(validUntil)||validUntil<today||validUntil<snapshotDate))throw new Error("Validity must cover today and be on or after the stock snapshot date.");
 const freshness=snapshotDate?{stockSnapshotDate:snapshotDate,stockValidUntil:validUntil||""}:{};
 if(!["groceries","fresh"].includes(section))throw new Error("Choose the collection to refresh.");
 if(clean(markupPct)==="")throw new Error("Enter your approved markup percentage (0 is allowed).");
 const baseMarkup=number(markupPct,"Markup",{max:300}),step=Number(roundingStep);
 if(![1,5,10,50,100].includes(step))throw new Error("Choose a valid rounding increment.");
 if(!rows.length)throw new Error("A complete list must contain at least one product.");
 const errors=[],matched=[],groups=new Map(),newItems=[],seen=new Set();
 const referenceCandidates=masterCandidates(masterIndex,section,products);
 for(const row of rows){
  try{
    if(!row.name)throw new Error("Missing name.");
    const cost=number(row.cost,"Wholesale unit cost");
    if(cost<=0)throw new Error("Wholesale cost must be greater than zero.");
    const markup=row.markup===""?baseMarkup:number(row.markup,"Markup",{max:300});
    const retail=row.sellingPrice!==""?number(row.sellingPrice,"Retail override"):calculateRetail(cost,markup,step);
    if(retail<=1||retail<cost)throw new Error("Retail must be greater than ₦1 and cannot be below cost.");
    const quantity=number(row.quantity,"Confirmed quantity",{optional:true,integer:true,max:1e7});
    const mode=availabilityMode(row,quantity),available=mode!=="unavailable";
    const explicitCategory=norm(row.category);
    if(explicitCategory==="frozen"&&section!=="fresh")throw new Error("Frozen food must belong to Fresh & Frozen.");
    const matchedRow=matchRow(row,products,section);
    if(matchedRow.error){
      // A unique existing reference-catalogue match can be created without guessing.
      const exactRefs=referenceCandidates.filter(m=>norm(m.n)===norm(row.name)&&(!row.option||norm(m.n).replaceAll(" ","").includes(norm(row.option).replaceAll(" ",""))));
      const skuRefs=row.sku?exactRefs.filter(m=>publicSku(m.k).toLowerCase()===publicSku(row.sku).toLowerCase()):[];
      const chosen=skuRefs.length===1?skuRefs[0]:exactRefs.length===1?exactRefs[0]:null;
      const reference=matchedRow.error==="No exact product match"&&!row.productId&&!row.variantId&&!row.variantSku?chosen:null;
      if(!reference&&(norm(row.createNew)!=="yes"||matchedRow.error!=="No exact product match"||row.productId||row.variantId||row.variantSku))throw new Error(matchedRow.error+"; use the exact catalogue ID/name or mark a genuinely new item.");
      if(products.some(p=>norm(p.name)===norm(row.name)||row.sku&&bySku(p,row.sku)))throw new Error("A similar named/SKU product already exists; review its collection.");
      const cat=explicitCategory==="frozen"?"frozen":reference?norm(reference.c):explicitCategory;
      if(!categories.includes(cat))throw new Error("Choose an approved category for the new product.");
      const key="new:"+norm(row.name)+":"+norm(row.option);
      if(seen.has(key))throw new Error("Duplicate new item.");
      seen.add(key);
      const generatedSku="BIS-"+(section==="fresh"?"FR":"GR")+"-"+norm(row.name+" "+row.option).replaceAll(" ","-").toUpperCase().slice(0,80);
      const data={name:reference?.n||row.name,category:cat,brand:row.brand||"",packSize:row.option||"",sku:reference?.k?publicSku(reference.k):generatedSku,storefrontSection:section,hasVariants:false,productType:"single",optionType:"",variantLabel:"",variants:[],price:retail,stock:quantity??0,isActive:available,availabilityMode:mode,...freshness,imageUrl:"assets/logo.png",isFeatured:false,lowStockThreshold:5};
      newItems.push({publicData:data,privateData:{supplier,costPrice:cost,markupPct:markup,...(row.sku?{supplierItemCode:row.sku}:{})},description:data.name,cost,retail,quantity,available,mode});
      matched.push({name:data.name,option:row.option,priorPrice:null,retail,cost,quantity,available,mode,...unitEconomics(cost,retail),kind:reference?"Master catalogue match":"New product"});
      continue;
    }
    const {product:p,variant:v}=matchedRow,key=p.id+"\0"+(v?.id||"");
    if(seen.has(key))throw new Error("Duplicate product or variant row.");
    seen.add(key);
    if(!groups.has(p.id))groups.set(p.id,{product:p,rows:[]});
    groups.get(p.id).rows.push({variantId:v?String(v.id):null,cost,markup,retail,quantity,available,mode,explicitCategory,supplierItemCode:row.variantSku||row.sku||""});
    matched.push({name:p.name,option:v?.name||p.packSize||"",priorPrice:Number((v||p).price||0),retail,cost,quantity,available,mode,...unitEconomics(cost,retail),kind:"Matched"});
  }catch(error){errors.push("Row "+row.rowNumber+" ("+row.name+"): "+error.message);}
 }
 if(errors.length)return {errors,matched,section};
 const updates=[],retire=[];
 for(const p of products.filter(p=>productSection(p)===section)){
  const group=groups.get(p.id);
  if(!group){if(p.isActive===true)retire.push({id:p.id,fingerprint:catalogueFingerprint(p),name:p.name});continue;}
  const rowsByVariant=new Map(group.rows.map(r=>[r.variantId,r]));
  let patch={},privateData={supplier};
  if(p.hasVariants){
    const variantMetadata={};
    const variants=(p.variants||[]).map(v=>{
      const row=rowsByVariant.get(String(v.id));
      if(!row)return {...v,isActive:false};
      variantMetadata[String(v.id)]={costPrice:row.cost,markupPct:row.markup,...(row.supplierItemCode?{supplierItemCode:row.supplierItemCode}:{})};
      return {...v,price:row.retail,stock:row.quantity??0,isActive:row.available,availabilityMode:row.mode};
    });
    const active=variants.filter(activeVariant);
    patch={variants,isActive:active.length>0,price:Number(active[0]?.price??p.price??0),stock:active.reduce((s,v)=>s+Number(v.stock||0),0),availabilityMode:active.some(v=>v.availabilityMode==="confirmed")?"confirmed":active.some(v=>v.availabilityMode==="preorder")?"preorder":active.length?"enquiry":"unavailable"};
    privateData.variantMetadata=variantMetadata;
  }else{
    const row=group.rows[0];
    patch={price:row.retail,stock:row.quantity??0,isActive:row.available,availabilityMode:row.mode};
    privateData={...privateData,costPrice:row.cost,markupPct:row.markup,...(row.supplierItemCode?{supplierItemCode:row.supplierItemCode}:{})};
  }
  const categoriesInList=new Set(group.rows.map(r=>r.explicitCategory).filter(Boolean));
  if(categoriesInList.has("frozen")&&categoriesInList.size>1)return {errors:["Conflicting frozen classification for "+p.name+"; use one category for every selected option."],matched,section};
  updates.push({id:p.id,fingerprint:catalogueFingerprint(p),patch:{...patch,...freshness,...(categoriesInList.has("frozen")?{category:"frozen"}:{}),storefrontSection:section},privateData});
 }
 const published=updates.filter(u=>u.patch.isActive).length+newItems.filter(n=>n.publicData.isActive).length;
 if(!published)return {errors:["No available products in the new list. A complete refresh cannot silently empty a collection."],matched,section};
 const writes=updates.length*2+retire.length+newItems.length*2+1;
 if(writes>450)return {errors:["This list requires "+writes+" writes. It exceeds the safe atomic refresh limit; use a reviewed larger-catalogue import."],matched,section};
 return {errors:[],section,updates,retire,newItems,matched,published,writes,markupPct:baseMarkup,roundingStep:step,supplier,snapshotDate,validUntil,activeBefore:products.filter(p=>productSection(p)===section&&p.isActive===true).length};
}
