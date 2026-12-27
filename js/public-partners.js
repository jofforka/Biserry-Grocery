import {db,collection,query,where,getDocs,limit} from "./firebase-service.js";
import {isSafeOfferURL} from "./partner-marketplace.js";
const container=document.getElementById("marketplaceOffers"), status=document.getElementById("marketplaceStatus");
function el(tag,text,cls){const n=document.createElement(tag);n.textContent=text??"";if(cls)n.className=cls;return n;}
async function load(){
  const directory=await getDocs(query(collection(db,"partnerDirectory"),where("active","==",true),limit(50)));
  let count=0;
  for(const p of directory.docs){
    const seller=p.data();
    const offers=await getDocs(query(collection(db,"partnerDirectory",p.id,"revisions",seller.revision,"offers"),limit(150)));
    const valid=offers.docs.map(x=>x.data()).filter(x=>isSafeOfferURL(x.checkoutUrl,seller.domain));
    if(!valid.length)continue;
    const group=el("section","","partner-seller");group.append(el("h3",seller.name),el("p","Independent seller · "+seller.domain));
    const cards=el("div","","partner-grid");
    for(const offer of valid){
      const card=el("article","","partner-card");card.append(el("span",offer.category,"partner-category"),el("h4",offer.name),el("p",offer.description),el("p","Confirm price and availability with seller.","partner-price"));
      if(seller.tracking==="manual") card.append(el("p","Use referral code at seller checkout: "+seller.referralCode,"partner-code"));
      const a=el("a","View on seller website ↗","partner-action");a.href=offer.checkoutUrl;a.rel="noopener noreferrer sponsored";a.target="_blank";card.append(a);
      cards.append(card);count++;
    }
    group.append(cards);container.append(group);
  }
  status.textContent=count?count+" approved marketplace offer"+(count===1?"":"s")+".":"No partner products are published yet. Shop Biserry's own catalogue in the meantime.";
}
load().catch(()=>{container.replaceChildren();status.textContent="Marketplace offers are temporarily unavailable. Your Biserry shop is still open.";});
