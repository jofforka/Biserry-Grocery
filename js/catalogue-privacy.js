import { productSection } from "./catalogue-sections.js";

// Product documents are public when active. Firestore cannot hide individual fields.
export const PRIVATE_PRODUCT_FIELDS = Object.freeze([
  "supplier","supplierId","source","catalogueSource","traceposProductId","supplierPrice","wholesalePrice",
  "costPrice","estimatedCost","markupPct","referenceRetailPrice","priceSourceUrl","productSourceUrl",
  "imageSource","imageSourcePageUrl","imageSearchQuery","sourceRecency","enrichmentNotes","enrichmentError",
  "priceConfidence","imageConfidence","dataQuality","lastPriceCheck","section","notes"
]);
export const PRIVATE_VARIANT_FIELDS = Object.freeze(["costPrice","estimatedCost","markupPct","supplier","supplierId","source","supplierPrice","wholesalePrice","priceSourceUrl"]);
export function publicSku(sku) {
  // Legacy annual supplier catalogue identifiers become neutral Biserry references.
  return String(sku||"").replace(/^[a-z][a-z0-9]{3,}-(?=.+-20\d{2}(?:-|$))/i,"BIS-");
}
export function publicImage(url) {
  return typeof url==="string" ? url.replace(/^assets\/[a-z0-9-]+-products\/([a-z0-9-]+\.webp)$/i,"assets/fresh-food/$1") : url;
}
export function splitProduct(product) {
  const publicData={...product}, privateData={}, variantMetadata={};
  for(const key of PRIVATE_PRODUCT_FIELDS)if(Object.hasOwn(publicData,key)){privateData[key]=publicData[key];delete publicData[key];}
  if(typeof publicData.sku==="string"){
    const sku=publicSku(publicData.sku);
    if(sku!==publicData.sku){privateData.legacySku=publicData.sku;publicData.sku=sku;}
  }
  for(const field of ["imageUrl","image"])if(typeof publicData[field]==="string")publicData[field]=publicImage(publicData[field]);
  if(Array.isArray(publicData.galleryImages))publicData.galleryImages=publicData.galleryImages.map(publicImage);
  if(Array.isArray(publicData.variants)){
    publicData.variants=publicData.variants.map(v=>{
      const variant={...v}, metadata={};
      for(const key of PRIVATE_VARIANT_FIELDS)if(Object.hasOwn(variant,key)){metadata[key]=variant[key];delete variant[key];}
      if(typeof variant.sku==="string"){
        const sku=publicSku(variant.sku);
        if(sku!==variant.sku){metadata.legacySku=variant.sku;variant.sku=sku;}
      }
      if(typeof variant.imageUrl==="string")variant.imageUrl=publicImage(variant.imageUrl);
      if(Array.isArray(variant.galleryImages))variant.galleryImages=variant.galleryImages.map(publicImage);
      if(Object.keys(metadata).length)variantMetadata[String(v.id||v.sku||v.name)]=metadata;
      return variant;
    });
  }
  if(Object.keys(variantMetadata).length)privateData.variantMetadata=variantMetadata;
  // Preserve explicit operator choice; derive legacy records from category/food type, not supplier.
  publicData.storefrontSection=productSection(product);
  return {publicData,privateData};
}
