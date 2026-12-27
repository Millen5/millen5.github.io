const crypto=require("node:crypto");
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
test('verified identity, one exchange, recovery and U2A callbacks',async()=>{
 let click,loaded=false,log=[];
 const elements={},document={getElementById:id=>elements[id]={addEventListener(_,f){this.click=f},scrollIntoView(){}},addEventListener(_,f){click=f}};
 const Pi={async init(){loaded=true},async authenticate(scopes,found){
 assert.ok(loaded&&scopes.includes('payments'));found({identifier:'previous'});
 return {user:{username:'ignored'},accessToken:crypto.randomUUID()}
 },async createPayment(order,c){await c.onReadyForServerApproval('id');await c.onReadyForServerCompletion('id','tx')}};
 const fetch=async(url,opts)=>{
 const path=new URL(url).pathname;log.push(path);
 if(path==='/login')assert.deepEqual(Object.keys(JSON.parse(opts.body)),['accessToken']);
 return {ok:true,status:200,json:async()=>({sessionToken:crypto.randomUUID(),user:{uid:'user',username:'verified'},payments:true,paid:true})}
 };
 vm.runInNewContext(fs.readFileSync(__dirname+'/../../forexmavins-academy/pi-auth.js','utf8'),{window:{Pi},document,fetch,AbortController,AbortSignal,setTimeout,clearTimeout,setAccess(){}});
 await elements.piSignIn.click();assert.match(elements.piAccountName.textContent,/verified/);
 click({target:{closest:()=>({dataset:{action:'buy:pdf'}})}});
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(log,['/login','/resume','/access','/order','/approve','/complete','/access'])
});
