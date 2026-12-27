const fs = require('fs'), vm = require('vm'), assert = require('assert');
const code = fs.readFileSync('forexmavins-academy/pi-auth.js','utf8');
const html = fs.readFileSync('forexmavins-academy/index.html','utf8');
const expected = 'piappstudio-y4S51Xd98-o68dtFWhozC3RPtMtQHAg9';
assert.equal(fs.readFileSync('forexmavins-academy/pi-app-validation.txt','utf8'),expected);
assert(html.includes('<script src="https://sdk.minepi.com/pi-sdk.js"></script>'));
assert(html.indexOf('Content-Security-Policy') < html.indexOf('https://sdk.minepi.com/pi-sdk.js'));
assert(html.includes("connect-src 'self' https://socialchain.app https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com;"));
assert(!html.includes("script-src 'unsafe-inline'"));
assert(!/connect-src\s+\*|default-src\s+\*/.test(html));
function app({responseStatus=200, result={sessionToken:'session-test',user:{uid:'verified-uid',username:'VerifiedUser'}}, noSdk=false, fetchError=false}={}) {
  const events=[], els={};
  let releaseInit; const initPromise = new Promise(r=>releaseInit=r);
  const fakeUser={accessToken:'fictional-test-access-token'};
  Object.defineProperty(fakeUser,'user',{get(){throw Error('UNTRUSTED user must never be read')}});
  const sdk = {
    init(v) { events.push(['init', JSON.parse(JSON.stringify(v))]); return initPromise; },
    authenticate(scopes, callback) {events.push(['authenticate', Array.from(scopes)]); assert.equal(typeof callback,'function'); callback({identifier:'not-a-real-payment'}); return Promise.resolve(fakeUser);}
  };
  const ctx={
    document:{getElementById(id){return els[id]??=( {addEventListener(n, fn){this[n]=fn},textContent:'',hidden:false,disabled:false} );}},
    window:noSdk?{}:{Pi:sdk}, fetch:async (url, options)=>{
      events.push(['exchange',url,options.method,JSON.parse(options.body)]);
      assert.equal(options.credentials,'omit');
      assert.equal(options.headers['Content-Type'],'application/json');
      if(fetchError) throw Error('network failure'); return {status:responseStatus,json:async()=>result};
    },
    setTimeout,clearTimeout,AbortController
  };
  vm.createContext(ctx); vm.runInContext(code,ctx);
  return {els,events,releaseInit};
}
(async()=>{
 const a=app();
 let first=a.els.piSignIn.click(); let second=a.els.piSignIn.click();
 await Promise.resolve();
 assert.deepEqual(a.events,[['init',{version:'2.0'}]]);
 a.releaseInit(); await Promise.all([first,second]);
 assert.deepEqual(a.events,[['init',{version:'2.0'}],['authenticate',['username']],['exchange','https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com/pi/auth/v1/login','POST',{accessToken:'fictional-test-access-token'}]]);
 assert.equal(a.els.piAccountName.textContent,'Signed in as @VerifiedUser');
 assert(a.els.piSignIn.hidden); assert(!a.els.piSignOut.hidden);
 a.els.piSignOut.click(); assert.equal(a.els.piAccountName.textContent,'Guest');
 await a.els.piSignIn.click(); assert.equal(a.events.filter(e=>e[0]==='init').length,1);assert.equal(a.events.filter(e=>e[0]==='exchange').length,2);
 for (const options of [{responseStatus:401},{result:{sessionToken:'',user:{uid:'uid',username:'user'}}},{result:{sessionToken:'token',user:{uid:'uid'}}},{fetchError:true}]) {
   const b=app(options);b.releaseInit();await b.els.piSignIn.click();assert.equal(b.els.piAccountName.textContent,'Guest');assert(!b.els.piSignIn.disabled);assert(b.els.piSignOut.hidden);assert.equal(b.events.filter(e=>e[0]==='exchange').length,1);
 }
 const missing=app({noSdk:true});await missing.els.piSignIn.click();assert.equal(missing.events.length,0);assert(missing.els.piAuthStatus.textContent.includes('unavailable'));
 console.log('PASS: exact validation token, explicit CSP, SDK init ordering, one exchange per sign-in, verified identity only, in-memory sign-out, malformed/failed exchange, missing SDK. Mocked Pi flow.');
})().catch(e=>{console.error(e);process.exit(1)});
