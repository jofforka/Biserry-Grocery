// Server-only Firestore REST adapter. Credentials come from Worker secrets.
const te=new TextEncoder();
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const encodedJSON=value=>b64url(te.encode(JSON.stringify(value)));
let cached;
async function accessToken(env){
 if(cached&&cached.exp>Date.now()+60_000&&cached.email===env.GOOGLE_SERVICE_ACCOUNT_EMAIL)return cached.token;
 const email=env.GOOGLE_SERVICE_ACCOUNT_EMAIL,keyText=env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
 if(!email||!keyText)throw Error("Checkout credentials are not configured.");
 const pem=keyText.replace(/\\n/g,"\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
 const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),s=>s.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const now=Math.floor(Date.now()/1000),aud="https://oauth2.googleapis.com/token";
 const body=encodedJSON({alg:"RS256",typ:"JWT"})+"."+encodedJSON({iss:email,scope:"https://www.googleapis.com/auth/datastore",aud,iat:now,exp:now+3600});
 const jwt=body+"."+b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,te.encode(body))));
 const r=await fetch(aud,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:jwt})});
 if(!r.ok)throw Error("Checkout database authentication unavailable.");
 const result=await r.json();if(!result.access_token)throw Error("Checkout database authentication unavailable.");
 cached={email,token:result.access_token,exp:Date.now()+Number(result.expires_in||3600)*1000};return cached.token;
}
export function encode(v){
 if(v===null)return{nullValue:null};
 if(v instanceof Date)return{timestampValue:v.toISOString()};
 if(typeof v==="boolean")return{booleanValue:v};
 if(typeof v==="string")return{stringValue:v};
 if(typeof v==="number"){if(!Number.isFinite(v))throw Error("Invalid number");return Number.isSafeInteger(v)?{integerValue:String(v)}:{doubleValue:v}}
 if(Array.isArray(v))return{arrayValue:{values:v.map(encode)}};
 if(v&&typeof v==="object")return{mapValue:{fields:fields(v)}};
 throw Error("Unsupported database value");
}
export const fields=v=>Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]));
export function decode(v){
 if("nullValue"in v)return null;if("timestampValue"in v)return new Date(v.timestampValue);
 if("booleanValue"in v)return v.booleanValue;if("stringValue"in v)return v.stringValue;
 if("integerValue"in v)return Number(v.integerValue);if("doubleValue"in v)return v.doubleValue;
 if("arrayValue"in v)return(v.arrayValue.values||[]).map(decode);
 if("mapValue"in v)return unpack(v.mapValue.fields||{});
 throw Error("Unsupported database value");
}
const unpack=v=>Object.fromEntries(Object.entries(v).map(([k,x])=>[k,decode(x)]));
export function createFirestore(env,emulator){
 const project=env.FIREBASE_PROJECT_ID;
 if(!project||!/^[-a-z0-9]+$/.test(project))throw Error("Invalid checkout project.");
 const db="projects/"+project+"/databases/(default)";
 // Dependency injection is accepted only for a loopback demo emulator, never from a Worker request.
 if(emulator&&(!/^demo-/.test(project)||!/^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+$/.test(emulator)))throw Error("Tests must target a loopback demo project.");
 const origin=(emulator||"https://firestore.googleapis.com")+"/v1/"+db+"/documents";
 const name=path=>db+"/documents/"+path;
 async function rpc(method,data){
  const r=await fetch(origin+":"+method,{method:"POST",headers:{Authorization:"Bearer "+(emulator?"owner":await accessToken(env)),"Content-Type":"application/json"},body:JSON.stringify(data)});
  const raw=await r.text();
  if(!r.ok){let code="";try{code=JSON.parse(raw).error?.status}catch{};const err=new Error("Checkout database operation failed.");err.code=code;err.status=r.status;throw err}
  if(!raw)return {};
  try{return JSON.parse(raw)}catch{return raw.split("\n").filter(Boolean).map(JSON.parse)}
 }
 const api={
  async get(paths,transaction){const res=await rpc("batchGet",{documents:paths.map(name),...(transaction?{transaction}:{})}); const out=new Map();
   for(const row of(Array.isArray(res)?res:[res])){const key=(row.found?.name||row.missing||"").replace(db+"/documents/","");if(row.found)out.set(key,unpack(row.found.fields||{}));else if(key)out.set(key,null)}
   if(paths.some(p=>!out.has(p)))throw Error("Database response incomplete");return out;
  },
  create(path,value){return{update:{name:name(path),fields:fields(value)},currentDocument:{exists:false}}},
  patch(path,value){return{update:{name:name(path),fields:fields(value)},updateMask:{fieldPaths:Object.keys(value)},currentDocument:{exists:true}}},
  remove(path){return{delete:name(path),currentDocument:{exists:true}}},
  async transaction(work){
   for(let i=0;i<4;i++){
    const {transaction}=await rpc("beginTransaction",{options:{readWrite:{}}});
    try{const result=await work(transaction);if(result.writes.length)await rpc("commit",{transaction,writes:result.writes});else await rpc("rollback",{transaction});return result.value}
    catch(err){try{await rpc("rollback",{transaction})}catch{}if(i<3&&(err.code==="ABORTED"||err.code==="ALREADY_EXISTS"||err.code==="FAILED_PRECONDITION"))continue;throw err}
   }
   throw Error("Please try again.");
  },
  async due(now){const rows=await rpc("runQuery",{structuredQuery:{from:[{collectionId:"checkoutReservations"}],where:{fieldFilter:{field:{fieldPath:"nextCheckAt"},op:"LESS_THAN_OR_EQUAL",value:encode(now)}},limit:10}});return (Array.isArray(rows)?rows:[rows]).filter(r=>r.document).map(r=>r.document.name.split("/").at(-1))}
 };return api;
}
