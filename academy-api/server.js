'use strict';
const http=require('node:http'),crypto=require('node:crypto'),{Pool}=require('pg');
const env=process.env, net=env.PI_NETWORK, wallet=env.PI_APP_WALLET;
const pool=new Pool({connectionString:env.DATABASE_URL,max:4,connectionTimeoutMillis:9000});
const offers={intermediate:[2,'Intermediate'],advanced:[2,'Advanced'],pdf:[2,'Premium PDF Library'],lifetime:[5,'Full Lifetime Access']};
function check(ok,status=409){if(!ok)throw Object.assign(new Error('Rejected'),{status})}
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const ready=()=>Boolean(env.DATABASE_URL&&env.PI_NETWORK_API_KEY&&['Pi Testnet','Pi Network'].includes(net)&&/^G[A-Z2-7]{55}$/.test(wallet));
async function request(url,body,key){
 const headers={'Content-Type':'application/json'};
 if(key)headers.Authorization='Key '+key;
 const r=await fetch(url,{method:body?'POST':'GET',headers,body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(18000)});
 if(r.status!==200)console.warn('Pi upstream status',r.status);check(r.status===200,502);return r.json()
}
function validate(p,o,pid,network,address,tx){
 const s=p.status;
 console.info('Payment validation checks',JSON.stringify({identifier:p.identifier===pid,direction:p.direction==='user_to_app',uid:p.user_uid===o.uid,network:p.network===network,wallet:p.to_address===address,amount:Number(p.amount)===Number(o.amount),memo:p.memo===o.memo,metadata:p.metadata?.orderId===o.id&&p.metadata?.productId===o.product}));
 check(p.identifier===pid&&p.direction==='user_to_app'&&p.user_uid===o.uid&&p.network===network&&p.to_address===address&&
 Number(p.amount)===Number(o.amount)&&p.memo===o.memo&&p.metadata?.orderId===o.id&&p.metadata?.productId===o.product&&s&&!s.cancelled&&!s.user_cancelled);
 if(tx)check(p.transaction?.txid===tx&&p.transaction.verified===true&&s.transaction_verified===true&&s.developer_approved===true);
}
async function settle(db,uid,b,action,transport=request){
 const pid=b.paymentId;check(typeof pid==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(pid),400);
 const api=(suffix='',body)=>transport('https://api.minepi.com/v2/payments/'+pid+suffix,body,env.PI_NETWORK_API_KEY);
 let p=await api();
 const o=(await db.query('select * from orders where id=$1 and uid=$2 and network=$3',[p.metadata?.orderId,uid,net])).rows[0];
 check(o&&(!o.pid||o.pid===pid));validate(p,o,pid,net,wallet);
 const tx=b.txid||p.transaction?.txid;
 if(action==='complete')check(typeof b.txid==='string'&&b.txid.length>0);
 if(tx)check(typeof tx==='string'&&/^[0-9a-f]{64}$/i.test(tx)&&p.transaction?.txid===tx);
 if(o.paid){check(!tx||o.tx===tx);return {paid:true}}
 if(!o.pid)check(!(await db.query("select 1 from orders where network=$1 and uid=$2 and id<>$3 and pid is not null and (product='lifetime' or $4='lifetime')",[net,uid,o.id,o.product])).rowCount);
 check((await db.query('update orders set pid=$1 where id=$2 and (pid is null or pid=$1)',[pid,o.id])).rowCount===1);
 if(!p.status.developer_approved){check(!tx);await api('/approve',{});p=await api();validate(p,o,pid,net,wallet);check(p.status.developer_approved)}
 if(!tx)return {approved:true};
 check(p.transaction?.txid===tx&&p.status.developer_approved);
 check((await db.query('update orders set tx=$1 where id=$2 and (tx is null or tx=$1)',[tx,o.id])).rowCount===1);
 if(!p.status.developer_completed)await api('/complete',{txid:tx});
 p=await api();validate(p,o,pid,net,wallet,tx);check(p.status.developer_completed===true);
 await db.query('update orders set paid=true where id=$1 and pid=$2 and tx=$3 and not paid',[o.id,pid,tx]);
 return {paid:true};
}
async function route(req,b){
 if(req.url==='/login'){
  check(typeof b.accessToken==='string'&&b.accessToken.length>0,400);
  const {user,sessionToken}=await request('https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login',{accessToken:b.accessToken});
  check(typeof sessionToken==='string'&&sessionToken&&typeof user?.uid==='string'&&user.uid&&typeof user.username==='string'&&user.username,401);
  const token=crypto.randomBytes(32).toString('hex');
  await pool.query('delete from sessions where expires<now()');
  await pool.query('insert into sessions(hash,uid) values ($1,$2)',[hash(token),user.uid]);
  return {sessionToken:token,user:{uid:user.uid,username:user.username},network:net,payments:ready()};
 }
 const bearer=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'');check(bearer,401);
 const h=hash(bearer[1]);
 const uid=(await pool.query('select uid from sessions where hash=$1 and expires>now()',[h])).rows[0]?.uid;check(uid,401);
 if(req.url==='/logout'){await pool.query('delete from sessions where hash=$1',[h]);return {}}
 check(ready(),503);
 const db=await pool.connect();
 try{
  await db.query('select pg_advisory_lock(hashtext($1))',[uid]);
  const products=(await db.query('select product from orders where network=$1 and uid=$2 and paid',[net,uid])).rows.map(r=>r.product);
  if(req.url==='/access'){
   const rows=(await db.query("select product,payload from assets where $1 or product=any($2::text[])",[products.includes('lifetime'),products])).rows;
   return {products,assets:Object.fromEntries(rows.map(r=>[r.product,r.payload]))}
  }
  if(req.url==='/order'){
   const k=b.productId;check(typeof k==='string'&&Object.hasOwn(offers,k),400);
   check(!products.includes(k)&&!products.includes('lifetime')&&!(k==='lifetime'&&products.length));
   const [amount,label]=offers[k],memo='ForexMavins Academy – '+label;
   const o=(await db.query('insert into orders(network,uid,product,amount,memo) values($1,$2,$3,$4,$5) on conflict(network,uid,product) do update set uid=excluded.uid returning *',[net,uid,k,amount,memo])).rows[0];
   if(o.pid){
    const old=await request('https://api.minepi.com/v2/payments/'+encodeURIComponent(o.pid),null,env.PI_NETWORK_API_KEY);
    check(old.identifier===o.pid&&old.user_uid===uid);
    if(!old.status.cancelled&&!old.status.user_cancelled)return {resume:o.pid};
    check(!old.transaction&&!o.tx&&!o.paid);
    o.id=(await db.query('update orders set pid=null,id=gen_random_uuid() where id=$1 and not paid returning id',[o.id])).rows[0].id;
   }
   return {amount:o.amount,memo:o.memo,metadata:{orderId:o.id,productId:k}}
  }
  check(['/approve','/complete','/resume'].includes(req.url),404);
  return await settle(db,uid,b,req.url.slice(1));
 }finally{try{await db.query('select pg_advisory_unlock_all()');db.release()}catch{db.release(true)}}
}
const server=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
 const origin=req.headers.origin;
 res.setHeader('Vary','Origin');
 if(['https://forexmavins-academy.onrender.com','https://forexmavinsacade9811.pinet.com'].includes(origin))res.setHeader('Access-Control-Allow-Origin',origin);
 res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type');res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
 if(req.method==='OPTIONS')return res.writeHead(204).end();
 if(req.url==='/health')return res.end(JSON.stringify({online:true,configured:ready()}));
 try{
  check(req.method==='POST'&&req.headers['content-type']==='application/json',400);check(env.DATABASE_URL,503);
  let raw='';for await(const chunk of req){raw+=chunk;check(raw.length<16384,413)}
  res.end(JSON.stringify(await route(req,JSON.parse(raw))));
 }catch(e){console.warn('API request failed',req.url.split('?')[0],e.status||503,typeof e.code==='string'&&/^[A-Z0-9_]{1,30}$/.test(e.code)?e.code:'');res.writeHead([400,401,404,409,413,502,503].includes(e.status)?e.status:503).end('{"error":"Request not confirmed"}')}
});
if(require.main===module)server.listen(env.PORT||3000,'0.0.0.0');
module.exports={server,validate,offers,settle};
