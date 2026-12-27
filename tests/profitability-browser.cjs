const {chromium}=require(process.env.PLAYWRIGHT_PATH||"playwright");
const http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const firebase=String.raw`
export const auth={currentUser:null},authReady=Promise.resolve(),db={};
export const collection=(_,name)=>name;
export const getDocs=async name=>({docs:name==="products"?[
{id:"biscuit",data:()=>({name:"Biscuit pack",price:550,isActive:true,stock:3})},
{id:"fish",data:()=>({name:"Frozen fish",price:2000,category:"frozen",isActive:true,stock:5})},
{id:"unknown",data:()=>({name:"Unknown ingredient",price:500,isActive:true,stock:5})}
]:name==="productOperations"?[
{id:"biscuit",data:()=>({costPrice:500})},{id:"fish",data:()=>({costPrice:1500})},{id:"unknown",data:()=>({estimatedCost:250})}
]:[]});
`;
(async()=>{const server=http.createServer((req,res)=>{const f=path.join(root,new URL(req.url,"http://localhost").pathname);try{res.setHeader("Content-Type",f.endsWith(".js")?"application/javascript":f.endsWith(".css")?"text/css":f.endsWith(".html")?"text/html":"application/octet-stream");res.end(fs.readFileSync(f));}catch{res.statusCode=404;res.end("not found")}});await new Promise(r=>server.listen(0,"127.0.0.1",r));
const launch={headless:true};if(process.env.CHROMIUM_EXECUTABLE)launch.executablePath=process.env.CHROMIUM_EXECUTABLE;
const browser=await chromium.launch(launch);try{
const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
await page.route("**/js/admin-auth.js*",r=>r.fulfill({contentType:"application/javascript",body:"export const protectAdminPage=async()=>true;"}));
await page.route("**/js/firebase-service.js",r=>r.fulfill({contentType:"application/javascript",body:firebase}));
await page.goto("http://127.0.0.1:"+server.address().port+"/admin/profitability.html");
await page.getByText("3 active product packs").waitFor();assert.match(await page.locator("#profitRows").innerText(),/Unknown ingredient[\s\S]*Not recorded/);assert.equal(await page.locator("#basketProduct option").count(),3);
await page.locator("#basketProduct").selectOption("biscuit::");await page.locator("#basketQuantity").fill("2");await page.getByRole("button",{name:"Add pack"}).click();
await page.locator("#basketProduct").selectOption("fish::");await page.locator("#basketQuantity").fill("1");await page.getByRole("button",{name:"Add pack"}).click();
for(const [id,value] of Object.entries({deliveryCollected:500,deliveryCost:650,packaging:150,paymentFee:25,reserve:100,other:0}))await page.locator("#"+id).fill(String(value));
await page.getByRole("button",{name:"Estimate contribution"}).click();const text=await page.locator("#basketSummary").innerText();assert.match(text,/Estimated contribution\s*₦175/);assert.match(text,/4.86%/);await page.locator("#packaging").fill("800");assert.equal(await page.locator("#basketSummary").isVisible(),false);await page.getByRole("button",{name:"Estimate contribution"}).click();assert.equal(await page.locator("#basketSummary").getAttribute("data-loss"),"true");console.log("Private basket profitability browser synthetic acceptance passed.");
}finally{await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1});
