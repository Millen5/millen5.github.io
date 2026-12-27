const assert=require('node:assert/strict'),test=require('node:test');
const {offers,validate,settle}=require('./server');
const o={uid:'buyer',product:'advanced',amount:2,id:'one',memo:'course'};
const tx='a'.repeat(64);
const p={identifier:'payment',direction:'user_to_app',user_uid:o.uid,amount:2,memo:o.memo,network:'test',to_address:'recipient',metadata:{orderId:o.id,productId:o.product},status:{transaction_verified:true,developer_approved:true},transaction:{txid:tx,verified:true}};
test('prices and binding',()=>{
 assert.deepEqual(Object.values(offers).map(a=>a[0]),[2,2,2,5]);
 const run=x=>validate({...p,...x},o,p.identifier,'test','recipient',tx);
 run({});
 for(const change of [{user_uid:'other'},{direction:'app_to_user'},{to_address:'elsewhere'},{amount:1},{network:'other'},{memo:''},{identifier:'wrong'},{metadata:{}},{status:{...p.status,cancelled:true}},{transaction:{txid:'wrong',verified:true}},{transaction:{txid:tx,verified:false}}])assert.throws(()=>run(change))
});
test('resume after approval and replay completion only grant once',async()=>{
 let current={...p,network:process.env.PI_NETWORK,to_address:process.env.PI_APP_WALLET,status:{},transaction:null},grants=0;
 const db={query:async(sql,args)=>{
 if(sql.startsWith('select *'))return {rows:[o]};
 if(sql.startsWith('select 1'))return {rowCount:0};
 if(sql.includes('set pid='))o.pid=args[0];
 if(sql.includes('set tx='))o.tx=args[0];
 if(sql.includes('set paid=')){assert.ok(current.status.developer_completed);grants++;o.paid=true}
 return {rowCount:1}
 }};
 const api=async url=>{
 if(url.endsWith('/approve')){assert.equal(o.pid,p.identifier);current.status.developer_approved=true}
 if(url.endsWith('/complete')){assert.equal(o.tx,tx);current.status.developer_completed=true}
 return current
 };
 const run=action=>settle(db,o.uid,{paymentId:p.identifier,...(action==='complete'?{txid:tx}:{})},action,api);
 await run('approve');assert.equal(grants,0);
 current.transaction=p.transaction;current.status.transaction_verified=true;
 await run('resume');await run('complete');assert.equal(grants,1)
});
