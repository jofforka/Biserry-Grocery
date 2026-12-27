const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'data','fresh-food-images.json'),'utf8'));
function webpDimensions(buffer){
 const i=buffer.indexOf(Buffer.from('VP8 '));
 assert.ok(i>=0,'expected lossy WebP');
 assert.equal(buffer.subarray(i+11,i+14).toString('hex'),'9d012a');
 return [buffer.readUInt16LE(i+14)&0x3fff,buffer.readUInt16LE(i+16)&0x3fff];
}
test('107 verified catalogue photos retain exact bytes and dimensions at neutral customer paths',()=>{
 assert.equal(manifest.count,107);
 assert.equal(manifest.products.length,107);
 assert.equal(new Set(manifest.products.map(p=>p.file)).size,107);
 const actual=fs.readdirSync(path.join(root,'assets','fresh-food')).filter(f=>f.endsWith('.webp')).sort();
 assert.deepEqual(actual,manifest.products.map(p=>p.file).sort());
 let highResolution=0;
 for(const p of manifest.products){
  assert.match(p.file,/^[a-z0-9-]+\.webp$/);
  const bytes=fs.readFileSync(path.join(root,'assets','fresh-food',p.file));
  assert.equal(bytes.subarray(0,4).toString('ascii'),'RIFF');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),p.sha256);
  assert.deepEqual(webpDimensions(bytes),[p.width,p.height]);
  assert.ok(bytes.length>=2500&&bytes.length<=300000);
  if(p.width===1024&&p.height===1024)highResolution++;
  else assert.deepEqual([p.width,p.height],[512,512]);
 }
 assert.equal(highResolution,80);
});
test('optimized social preview remains available without a blocking homepage hero',()=>{
 const bytes=fs.readFileSync(path.join(root,'assets','hero-banner.png'));
 assert.equal(bytes.subarray(1,4).toString('ascii'),'PNG');
 assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[1600,900]);
 assert.ok(bytes.length>=500000&&bytes.length<=2500000);
 const home=fs.readFileSync(path.join(root,'index.html'),'utf8');
 assert.match(home,/og:image[^>]+assets\/hero-banner\.png/);
 assert.doesNotMatch(home,/class="heroSlider"/);
});
test('customer asset and script cache version correctly rotate',()=>{
 const store=fs.readFileSync(path.join(root,'js','store.js'),'utf8');
 assert.match(store,/assets\/fresh-food\//);
 assert.match(fs.readFileSync(path.join(root,'farmers-market.html'),'utf8'),/js\/market-concierge\.js\?v=20261227/);
 for(const page of ['shop.html','cart.html']){
  assert.match(fs.readFileSync(path.join(root,page),'utf8'),/js\/store\.js\?v=20261227-(?:collections-v2|premium-market|connected|immediate-stock)/,page);
 }
 assert.match(fs.readFileSync(path.join(root,'index.html'),'utf8'),/js\/home-services\.js\?v=1/);
 assert.match(fs.readFileSync(path.join(root,"checkout.html"),"utf8"),/js\/checkout\.js\?v=20261227-(?:checkout-v2|connected|payment-clarity|immediate-stock)/);
 assert.match(fs.readFileSync(path.join(root,"js","checkout.js"),"utf8"),/from "\.\/store\.js"/);
 assert.doesNotMatch(fs.readFileSync(path.join(root,"checkout.html"),"utf8"),/src="js\/store\.js/);
});
