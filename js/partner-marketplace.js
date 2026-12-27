// Pure policy used by the public directory, admin desk and acceptance tests.
// Never store credentials here or in Firestore. Only an approved tracking code is public.
export const categories = ["Frozen food", "Fresh food", "Groceries", "Household", "Other"];
const required = (v, label, max = 120) => {
  const s = String(v ?? "").trim();
  if (!s || s.length > max || /[\u0000-\u001f\u007f]/.test(s)) throw new Error(label + " is required (max " + max + " characters).");
  return s;
};
export const slug = v => {
  const s = required(v, "Record ID", 64).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(s)) throw new Error("Use lowercase letters, numbers and hyphens for the record ID.");
  return s;
};
export function domain(v) {
  const s = required(v, "Partner domain", 200).toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) throw new Error("Enter one exact domain, e.g. store.example.com (no scheme, path, port or wildcard).");
  return s;
}
export function percentageBps(v) {
  const s = String(v ?? "").trim();
  if (!/^(?:0|[1-9][0-9]?|100)(?:\.\d{1,2})?$/.test(s)) throw new Error("Enter the agreed commission percentage, 0–100 with up to two decimals.");
  const n = Math.round(Number(s) * 100);
  if (n > 10000) throw new Error("Commission exceeds 100%.");
  return n;
}
function publicTrackingToken(v, label) {
  const s = required(v,label,80);
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new Error(label + " must contain only letters, digits, underscores or hyphens.");
  return s;
}
export function partnerProfile(raw) {
  const mode = raw.mode;
  if (!["referral","integrated"].includes(mode)) throw new Error("Choose a partnership type.");
  const tracking = raw.tracking || "none";
  if (!["none","query","manual"].includes(tracking)) throw new Error("Choose an attribution method.");
  const result = {
    name:required(raw.name,"Seller name"),
    domain:domain(raw.domain),
    mode, tracking,
    trackingParameter:tracking === "query" ? publicTrackingToken(raw.trackingParameter,"Referral query parameter") : "",
    trackingCode:tracking === "none" ? "" : publicTrackingToken(raw.trackingCode,"Approved public referral code"),
    commissionBps:raw.commission === "" || raw.commission == null ? null : percentageBps(raw.commission),
    agreementRef:String(raw.agreementRef ?? "").trim().slice(0,300),
    agreementConfirmed:raw.agreementConfirmed === true,
    attributionConfirmed:raw.attributionConfirmed === true,
    termsConfirmed:raw.termsConfirmed === true,
    integrationNote:String(raw.integrationNote ?? "").trim().slice(0,500),
    // Integrated checkout must never be enabled from this static website.
    integrationState:mode === "integrated" ? "pending-server-adapter" : "not-requested"
  };
  return result;
}
export function assertUnchangedCommercialTerms(previous,next) {
  if(previous.everPublished !== true) return;
  for(const field of ["domain","mode","tracking","trackingParameter","trackingCode","commissionBps","agreementRef"]){
    if(previous[field] !== next[field]) throw new Error("Previously published commercial terms are immutable. Pause this profile and create a separately reviewed agreement profile for revised terms.");
  }
}
export function canPublishPartner(p) {
  return p.mode === "referral" && p.agreementConfirmed === true && p.termsConfirmed === true &&
    p.attributionConfirmed === true && Boolean(p.agreementRef) &&
    Number.isInteger(p.commissionBps) && p.commissionBps >= 0 && p.commissionBps <= 10000 &&
    ["query","manual"].includes(p.tracking) && Boolean(p.trackingCode);
}
export function referralURL(p, path) {
  const host = domain(p.domain);
  const raw = required(path,"Product path",1000);
  // Product paths only. No unreviewed query params, fragments or protocol-relative URLs.
  if (!raw.startsWith("/") || raw.startsWith("//") || /[?#\\]/.test(raw)) throw new Error("Enter an exact product path beginning with /, without ? or #.");
  const url = new URL("https://" + host + raw);
  if (url.hostname !== host || url.host !== host || url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error("Product destination is outside the approved domain.");
  if (p.tracking === "query") url.searchParams.set(publicTrackingToken(p.trackingParameter,"Referral parameter"),publicTrackingToken(p.trackingCode,"Referral code"));
  return url.href;
}
export function isSafeOfferURL(url, host) {
  try {
    const u=new URL(url);
    return u.href === url && u.protocol === "https:" && u.hostname === domain(host) && u.host === u.hostname && !u.username && !u.password && !u.hash;
  } catch { return false; }
}
export function offerDraft(raw,p) {
  if (!categories.includes(raw.category)) throw new Error("Choose a valid department.");
  return {name:required(raw.name,"Product name"),category:raw.category,description:required(raw.description,"Customer description",300),
    path:required(raw.path,"Product path",1000), checkoutUrl:referralURL(p,raw.path), reviewed:raw.reviewed === true};
}
export function publicPartner(p,revision) {
  if (!canPublishPartner(p)) throw new Error("Referral publication requires the signed/confirmed agreement, verified attribution and customer fulfilment/refund terms.");
  return {active:true,name:p.name,domain:p.domain,revision:slug(revision),tracking:p.tracking,
    referralCode:p.tracking === "manual" ? p.trackingCode : ""};
}
export function publicOffer(o,p) {
  if (!canPublishPartner(p) || !o.reviewed) throw new Error("Approve the partner and confirm the product listing first.");
  return {name:o.name,category:o.category,description:o.description,checkoutUrl:referralURL(p,o.path)};
}
export function moneyKobo(v,label) {
  const s=String(v ?? "").trim();
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(s)) throw new Error("Enter " + label + " as a non-negative NGN amount (maximum 99,999,999.99).");
  return Math.round(Number(s)*100);
}
export function confirmedSale(raw,p) {
  if (!canPublishPartner(p) || p.everPublished !== true) throw new Error("A reviewed, previously enabled referral partnership is required before recording sales.");
  if (raw.verified !== true) throw new Error("Confirm the partner's completed order report; clicks alone are not payable.");
  const ref=required(raw.externalOrderRef,"Partner order reference",80);
  if (!/^[A-Za-z0-9_-]+$/.test(ref)) throw new Error("Use the partner's unique alphanumeric order reference (hyphens/underscores allowed).");
  const grossKobo=moneyKobo(raw.gross,"gross completed order value");
  const eligibleKobo=moneyKobo(raw.eligible,"agreed eligible sale value");
  if (grossKobo <= 0 || eligibleKobo > grossKobo) throw new Error("Eligible order value cannot exceed a positive gross order total.");
  const completedOn=required(raw.completedOn,"Completed date",10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(completedOn) || Number.isNaN(Date.parse(completedOn)) || new Date(completedOn).toISOString().slice(0,10) !== completedOn || completedOn > new Date().toISOString().slice(0,10)) throw new Error("Use the actual completed date, not a future date.");
  return {id:ref.toLowerCase(),externalOrderRef:ref,grossKobo,eligibleKobo,commissionBps:p.commissionBps,
    commissionKobo:Math.floor((eligibleKobo*p.commissionBps+5000)/10000), completedOn,
    reportRef:required(raw.reportRef,"Partner confirmation report reference",300),status:"earned",settlementRef:""};
}
export function nextSettlement(s,status,ref) {
  if (!((s.status==="earned" && ["settled","reversed"].includes(status)) || (s.status==="settled" && status==="reversed"))) throw new Error("This commission status change is invalid.");
  return {status,settlementRef:required(ref,"Settlement or reversal evidence reference",300)};
}
export const displayMoney = kobo => new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(kobo/100);
