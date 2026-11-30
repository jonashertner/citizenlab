// This script runs before the document body or any images are parsed.
const reviewAccess = (() => {
  const api = 'https://citizenlab-review.jonashertner.workers.dev/review/';
  const key = 'citizenlab.review.session';
  let session = '', generation = 0;
  try { session = sessionStorage.getItem(key) || ''; } catch {}
  function clear() {
    generation++;
    session = '';
    try { sessionStorage.removeItem(key); } catch {}
  }
  function request(path, method, headers, body) {
    return fetch(api + path, {method, headers, body, mode:'cors', credentials:'omit',
      cache:'no-store', redirect:'error', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(12000)});
  }
  async function exchange(token) {
    clear();
    const stamp = generation;
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) return 403;
    try {
      const response = await request('access','POST',
        {'Content-Type':'application/json','X-Citizenlab-Review':'1'}, JSON.stringify({token}));
      if (!response.ok) return response.status;
      const result = await response.json();
      if (stamp !== generation) return 403;
      if (typeof result.session !== 'string' || !/^[A-Za-z0-9._~-]{16,512}$/.test(result.session)) return 403;
      session = result.session;
      try { sessionStorage.setItem(key, session); } catch {}
      return response.status;
    } catch { return 0; }
  }
  function content(method) {
    if (!session) return Promise.resolve(new Response(null,{status:401}));
    return request('content',method,{Authorization:'Bearer ' + session});
  }
  function logout() {
    const retiring = session;
    clear();
    if (!retiring) return Promise.resolve();
    return request('logout','POST',{Authorization:'Bearer ' + retiring,'X-Citizenlab-Review':'1'});
  }
  return {exchange,content,logout,clear,hasSession:() => Boolean(session)};
})();

function consumeReviewInvite() {
  const url = new URL(location.href);
  const lang = url.searchParams.get('lang'), day = Number(url.searchParams.get('day')) || 0;
  const fragment = url.hash.slice(1);
  const token = fragment.startsWith('token=') ? new URLSearchParams(fragment).get('token') : fragment;
  const clean = new URL(url.pathname,url.origin);
  if (['de','fr','it','rm','en'].includes(lang)) clean.searchParams.set('lang',lang);
  if (Number.isInteger(day) && day >= 1 && day <= 24) clean.searchParams.set('day',String(day));
  history.replaceState(null,'',clean);
  return {lang,day,attempted:Boolean(token),exchange:token ? reviewAccess.exchange(token) : Promise.resolve(null)};
}
const reviewEntry = consumeReviewInvite();
