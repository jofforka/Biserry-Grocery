/** Customer-visible collections describe the food, never the supplier. */
export const SECTION_LABELS = Object.freeze({ groceries: "Groceries & Provisions", fresh: "Fresh Food" });
const FRESH_CATEGORIES = new Set(["fresh", "fresh produce", "produce", "meat", "fish", "seafood", "poultry", "frozen", "cold room", "cold-room", "fruit", "vegetables", "eggs"]);
export function productSection(product = {}) {
  if (product.storefrontSection === "fresh" || product.storefrontSection === "groceries") return product.storefrontSection;
  const category = String(product.category || "").toLowerCase().trim();
  if (FRESH_CATEGORIES.has(category)) return "fresh";
  // Existing legacy fish and seafood records sometimes sit in the seasoning category.
  const name = String(product.name || "").toLowerCase();
  if (/\b(?:periwinkles?|crayfish|catfish|stockfish|snails?|prawns?|shrimps?|fresh ugba)\b/.test(name)) return "fresh";
  return "groceries";
}
export function sectionFromUrl(params) {
  const source = params.get("source");
  if (source === "fresh" || source === "groceries") return source;
  // Keep old direct links functional without retaining the wholesale concept.
  const category = params.get("category");
  return category && FRESH_CATEGORIES.has(category.toLowerCase()) ? "fresh" : "groceries";
}
export function publicImageRef(url) {
  // Normalize old catalogue folders to the current customer-facing image namespace.
  return String(url||"assets/logo.png").replace(/^assets\/[a-z0-9-]+-products\/([a-z0-9-]+\.webp)$/i,"assets/fresh-food/$1");
}
export function safeCartItem(item) {
  const {cartId,productId,variantId,name,price,stock,imageUrl,quantity} = item;
  return {cartId,productId,variantId:variantId||null,name,price,stock,imageUrl:publicImageRef(imageUrl),quantity,collection:item.collection==="fresh"?"fresh":"groceries"};
}
