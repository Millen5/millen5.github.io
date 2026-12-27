(() => {
  'use strict';

  const base='https://forexmavins-academy-api.onrender.com', LOGIN_URL=base+'/login';
  const signIn = document.getElementById('piSignIn');
  const signOut = document.getElementById('piSignOut');
  const status = document.getElementById('piAuthStatus');
  const name = document.getElementById('piAccountName');

  // Only the App Studio-verified response may establish the identity.
  // Both the session token and verified identity stay private, in page memory.
  let session = null;
  let initializing = null;
  let busy = false;
  let sdkTimedOut = false;

  function show(message) {
    name.textContent = session ? 'Signed in as @' + session.user.username : 'Guest';
    status.textContent = message;
    signIn.hidden = Boolean(session);
    signIn.disabled = busy;
    signIn.textContent = busy ? 'Signing in…' : 'Sign in with Pi';
    signOut.hidden = !session;
  }


  const pending=new Set();
  async function post(path,data={}){
    const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.sessionToken},body:JSON.stringify(data),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(90000)});
    if(!r.ok)throw Error('Unconfirmed');
    return r.json()
  }
  async function refresh(){setAccess(await post('/access'))}
  async function resume(){
    for(const paymentId of pending){
      const result=await post('/resume',{paymentId});
      if(result.paid)pending.delete(paymentId)
    }
    await refresh();
    show(pending.size?'Payment pending. Check Pi Wallet before retrying.':'Access updated · '+session.network)
  }
  function onIncompletePaymentFound(p){
    if(!p?.identifier)return;
    pending.add(p.identifier);
    if(session&&!busy)resume().catch(()=>show('Payment pending. Sign in again to check.'))
  }
  async function buy(productId){
    if(busy)return;
    status.scrollIntoView({block:'center'});
    if(!session){await signInWithPi();return}
    if(!session.payments)return show('Payments unavailable.');
    busy=true;
    try{
      show('Checking your order…');
      const order=await post('/order',{productId});
      if(order.resume){pending.add(order.resume);return await resume()}
      show(session.network+' · Confirm the amount in Pi Wallet.');
      await new Promise((resolve,reject)=>{
        window.Pi.createPayment(order,{
          onReadyForServerApproval(paymentId){
            return post('/approve',{paymentId}).catch(reject)
          },
          onReadyForServerCompletion(paymentId,txid){
            return post('/complete',{paymentId,txid}).then(r=>{
              if(!r.paid)throw Error();
              pending.delete(paymentId);resolve()
            }).catch(reject)
          },
          onCancel(){resolve('cancel')},onError(){reject(Error())}
        }).catch(reject)
      }).then(async cancelled=>{
        if(cancelled)return show('Payment cancelled.');
        await refresh();show('Payment verified. Access unlocked.')
      })
    }catch{show('Purchase unconfirmed. Sign in again to check access before retrying.')}
    finally{busy=false}
  }
  document.addEventListener('click',e=>{
    const action=e.target.closest('[data-action]')?.dataset.action;
    if(action?.startsWith('buy:'))buy(action.slice(4))
  });
  function deadline(promise, ms) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          sdkTimedOut = true;
          reject(new Error('Pi Browser did not respond.'));
        }, ms);
      })
    ]).finally(() => clearTimeout(timer));
  }

  async function signInWithPi() {
    if (busy || session) return;
    if (sdkTimedOut) {
      show('Pi Browser did not respond. Reload this page in Pi Browser before retrying.');
      return;
    }
    if (!window.Pi || typeof window.Pi.init !== 'function' || typeof window.Pi.authenticate !== 'function') {
      show('Pi SDK unavailable. Open this page in Pi Browser and reload.');
      return;
    }

    busy = true;
    show('Waiting for Pi Browser authorization…');
    let stage = 'SDK initialization';
    let accessToken;
    let controller;
    let timer;
    try {
      // Initialize once and wait for the SDK bridge before requesting permission.
      if (!initializing) {
        initializing = Promise.resolve().then(() => window.Pi.init({ version: '2.0' }));
      }
      try {
        await deadline(initializing, 45000);
      } catch (error) {
        initializing = null;
        throw error;
      }

      stage = 'Pi authorization';
      const auth = await deadline(window.Pi.authenticate(['username','payments'], onIncompletePaymentFound), 90000);
      // Ignore auth.user, auth.uid, and auth.username entirely.
      accessToken = auth && auth.accessToken;
      if (typeof accessToken !== 'string' || !accessToken.trim()) {
        throw new Error('No Pi access token returned.');
      }

      stage = 'Server verification';
      show('Verifying your Pi account with App Studio…');
      controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 90000);
      // Exactly one exchange per sign-in; no direct calls to the Pi Platform API.
      const response = await fetch(LOGIN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessToken }),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal
      });
      if (response.status !== 200) { stage = 'Server verification HTTP ' + response.status; throw new Error('App Studio verification failed.'); }
      stage = 'Session validation';

      const result = await response.json();
      const user = result && result.user;
      if (!result || typeof result.sessionToken !== 'string' || !result.sessionToken.trim() ||
          !user || typeof user.uid !== 'string' || !user.uid.trim() ||
          typeof user.username !== 'string' || !user.username.trim()) {
        throw new Error('App Studio returned an invalid session.');
      }
      session = {
        sessionToken: result.sessionToken, payments: result.payments, network: result.network,
        user: { uid: user.uid, username: user.username }
      };
      if(result.payments)await resume().catch(()=>show('Access check pending. Sign in again.'));else show('Payments unavailable.');
    } catch (_) {
      session = null;
      show(sdkTimedOut
        ? 'Pi Browser did not respond. Reload the page in Pi Browser to retry.'
        : 'Sign-in failed at: ' + stage + '. Please retry in Pi Browser.');
    } finally {
      accessToken = undefined;
      if (timer !== undefined) clearTimeout(timer);
      busy = false;
      signIn.disabled = false;
      signIn.textContent = 'Sign in with Pi';
    }
  }

  signIn.addEventListener('click', signInWithPi);
  signOut.addEventListener('click', () => {
    if (busy) return;
    post('/logout').catch(()=>{});pending.clear();setAccess();
    session = null;
    show('Signed out. Your learning progress remains saved on this device.');
  });
})();
