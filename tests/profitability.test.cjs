const {test}=require("node:test"),assert=require("node:assert/strict");
const api=import("../js/profitability-policy.js");
test("margin differs from markup; unknown and estimated stock costs excluded",async()=>{
 const {activeCostRows}=await api;
 const rows=activeCostRows([{id:"a",name:"Biscuit",isActive:true,price:550,stock:10},{id:"b",name:"Other",isActive:true,price:300},{id:"c",name:"Retired",isActive:false,price:900}],new Map([["a",{costPrice:500}],["b",{estimatedCost:100}]]));
 assert.equal(rows.length,2);assert.equal(rows[0].economics.grossProfit,50);assert.equal(rows[0].economics.grossMarginPct,9.09);assert.equal(rows[0].economics.actualMarkupPct,10);assert.equal(rows[1].cost,null);
});
test("basket contribution deducts delivery subsidy, cold-chain packing, fees and reserve",async()=>{
 const {basketContribution}=await api;const result=basketContribution([{id:"a",qty:2,price:550,cost:500},{id:"b",qty:1,price:2000,cost:1500}],{deliveryCollected:500,deliveryCost:650,packaging:150,paymentFee:25,reserve:100,other:0});
 assert.equal(result.gross,600);assert.equal(result.contribution,175);assert.equal(result.revenue,3600);assert.equal(result.contributionMarginPct,4.86);
 assert.throws(()=>basketContribution([{id:"x",qty:1,price:400,cost:null}],{deliveryCollected:0}),/verified pack costs/);
 assert.throws(()=>basketContribution([{id:"x",qty:1,price:400,cost:300}],{deliveryCollected:0,deliveryCost:""}),/actual delivery cost/);
});
