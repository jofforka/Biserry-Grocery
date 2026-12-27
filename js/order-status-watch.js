import {db,doc,onSnapshot} from "./firebase-service.js";

/** Watch a single public status document only while this page is visible.
 * Never unlock a payment action from local persistence or a pending write.
 */
export function watchOrderStatus(id,{onUpdate,onWaiting,onUnavailable}){
  let unsubscribe=null,version=0,closed=false;
  const stop=()=>{version++;if(unsubscribe){unsubscribe();unsubscribe=null}};
  const start=()=>{
    stop();
    if(closed||document.visibilityState==="hidden")return;
    const token=version;
    onWaiting?.();
    unsubscribe=onSnapshot(doc(db,"orderTracking",id),{includeMetadataChanges:true},snapshot=>{
      if(closed||token!==version)return;
      if(snapshot.metadata?.fromCache||snapshot.metadata?.hasPendingWrites){onWaiting?.();return}
      if(!snapshot.exists()){onUnavailable?.("Order not found. Check your reference.");return}
      onUpdate(snapshot.data());
    },()=>{
      if(!closed&&token===version)onUnavailable?.("Live order status is temporarily unavailable. Check again before paying.");
    });
  };
  const visibility=()=>{if(document.visibilityState==="hidden")stop();else start()};
  const pagehide=()=>stop();
  const pageshow=e=>{if(e.persisted)start()};
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("pagehide",pagehide);
  window.addEventListener("pageshow",pageshow);
  start();
  return {refresh:start,close(){closed=true;stop();document.removeEventListener("visibilitychange",visibility);window.removeEventListener("pagehide",pagehide);window.removeEventListener("pageshow",pageshow)}};
}
