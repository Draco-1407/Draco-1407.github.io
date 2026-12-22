// ==UserScript==
// @name         Delta Keys helper (UgPhone Control)
// @namespace    ugphone-control
// @version      1.1
// @description  When Delta's key page shows your key, sends it to the right phone on your Delta Keys page and opens the next phone's link. You do the key site's own steps yourself.
// @match        https://draco-1407.github.io/ugphone/delta.html*
// @match        https://auth.platorelay.com/*
// @match        https://*.platorelay.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addValueChangeListener
// @updateURL    https://draco-1407.github.io/ugphone/delta-helper.user.js
// @downloadURL  https://draco-1407.github.io/ugphone/delta-helper.user.js
// ==/UserScript==
/*
  It only READS the key site: it never clicks there, never solves or skips a check, an ad page or a wait.
  How a key finds its phone: every phone's link has its own "d" code. The Delta Keys page gives this helper the list
  code -> phone; the key page has the same code in its address. No known code = nothing is saved.
  The dashboard password never comes here: the key goes to your open Delta Keys page, and that page saves it.
  Kept in Tampermonkey: map {d: {id, name, t}}, in_<rid> (key on its way to the
  Delta Keys page), open {d: t} (links opened, no key saved yet), res_<rid> (its answer), ping (wakes the Delta Keys page up).
*/
(function () {
  'use strict';
  const VER = '1.1', KEEP = 2 * 86400e3;
  const KEYRE = /\bFREE_[0-9a-f]{32}\b/g;
  const codeOf = u => { try { return new URL(u).searchParams.get('d') || ''; } catch (e) { return ''; } };

  // ---------- on the Delta Keys page: hands messages over ----------
  if (location.hostname === 'draco-1407.github.io') {
    const tell = o => document.dispatchEvent(new CustomEvent('ugc-dk-in', { detail: JSON.stringify(o) }));
    const deliver = () => { for (const n of GM_listValues()) if (n.startsWith('in_')) {
      const m = GM_getValue(n); if (m && Date.now() - m.t < KEEP) tell({ type: 'key', rid: n.slice(3), id: m.id, key: m.key }); else GM_deleteValue(n); } };
    document.addEventListener('ugc-dk-out', e => {
      let o; try { o = JSON.parse(e.detail); } catch (x) { return; }
      if (o.type === 'ask') { tell({ type: 'hello', ver: VER }); return; }
      if (o.type === 'links') {
        const map = GM_getValue('map', {}), t = Date.now();
        for (const d in map) if (t - map[d].t > KEEP) delete map[d];
        for (const p of o.phones) { const d = codeOf(p.link); if (d) map[d] = { id: p.id, name: p.name, t }; }
        GM_setValue('map', map); deliver(); return; }
      if (o.type === 'result') { GM_deleteValue('in_' + o.rid);
        for (const n of GM_listValues()) if (n.startsWith('res_') && Date.now() - (GM_getValue(n).t || 0) > 600e3) GM_deleteValue(n);
        GM_setValue('res_' + o.rid, { ok: o.ok, msg: o.msg, next: o.next || null, t: Date.now() }); }
    });
    GM_addValueChangeListener('ping', deliver);
    tell({ type: 'hello', ver: VER });
    return;
  }

  // ---------- on the key page: a small box in the corner ----------
  const host = document.createElement('div'), sh = host.attachShadow({ mode: 'closed' });
  host.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647';
  sh.innerHTML = `<style>.b{font:500 13px/1.4 system-ui,sans-serif;background:#161616;color:#f4f4f4;border:1px solid #ffa94d66;border-radius:14px;padding:10px 12px;width:270px;max-width:calc(100vw - 24px);box-sizing:border-box;box-shadow:0 6px 24px #000a}
    b{color:#ffa94d;display:block;font-size:15px}.m{margin:4px 0 0}.ok{color:#4ade80}.bad{color:#f87171}.r{display:flex;gap:6px;margin-top:8px}[hidden]{display:none!important}
    input{flex:1;min-width:0;background:#2a2a2a;border:1px solid #333;border-radius:8px;color:inherit;padding:6px 8px;font:12px ui-monospace,monospace}
    button{background:#ffa94d;color:#2b1500;border:0;border-radius:8px;padding:6px 10px;font:700 12px system-ui;cursor:pointer}</style>
    <div class="b"><b></b><div class="m"></div><div class="r paste"><input placeholder="or paste the key here" spellcheck="false" autocomplete="off"><button>Save</button></div>
    <div class="r ask" hidden><button>Yes, save it</button></div>
    <div class="r nx" hidden><button class="go">Next phone now</button><button class="stop">Stay here</button></div></div>`;
  const $ = s => sh.querySelector(s);
  const say = (m, c) => { const e = $('.m'); e.textContent = m; e.className = 'm ' + (c || ''); };

  // Which phone is this page for? Its address has a code we know, or (after the countdown and Continue the address can lose it)
  // this same tab opened a known link before. An address with a code we do NOT know, or a new tab without one, is never
  // guessed: if exactly one link is open without a key, the box asks you to confirm that phone (ask below)
  const map = () => GM_getValue('map', {});
  const mem = v => { try { if (v) sessionStorage.setItem('ugc_d', v); return sessionStorage.getItem('ugc_d') || ''; } catch (e) { return v || ''; } };
  let picked = '';
  const code = () => { const d = codeOf(location.href), m = map(); if (d && m[d]) return d; return picked || (d ? '' : mem()); };
  const phone = () => { const d = code(); return d ? map()[d] || null : null; };
  const opened = () => { const o = GM_getValue('open', {}); for (const d in o) if (Date.now() - o[d] > 3600e3) delete o[d]; return o; };
  const own = codeOf(location.href);
  if (own && map()[own]) { mem(own); const o = opened(); o[own] = Date.now(); GM_setValue('open', o); }
  const guess = () => { const l = Object.keys(opened()), m = map(); return l.length === 1 && m[l[0]] ? l[0] : ''; };

  let state = 'wait', last = '', shownFor = null, sentKey = '';
  function send(key) {
    const p = phone(); if (!p) { say("I don't know which phone this page is for - save the key on the Delta Keys page", 'bad'); return; }
    const rid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    state = 'sent'; sentKey = key; say('Key found - saving it to ' + p.name + '...');
    const slow = setTimeout(() => say('Open your Delta Keys page (delta.html) in this browser - the key is saved as soon as it is open'), 8000);
    GM_addValueChangeListener('res_' + rid, (n, o, r) => { if (!r || state !== 'sent') return; clearTimeout(slow); GM_deleteValue('res_' + rid); done(r); });
    GM_setValue('in_' + rid, { id: p.id, key, t: Date.now() });
    GM_setValue('ping', rid);
  }
  function done(r) {
    say(r.msg, r.ok ? 'ok' : 'bad'); state = r.ok ? 'done' : 'failed';
    $('.paste').hidden = r.ok;
    if (r.ok) { const o = opened(); delete o[code()]; GM_setValue('open', o); }
    const n = r.next; if (!r.ok || !n || !/^https:\/\/auth\.platorelay\.com\//.test(n.link)) return;
    let s = 4; const go = () => { clearInterval(t); location.assign(n.link); };
    const tick = () => say(r.msg + ' Next: ' + n.name + ' in ' + s + ' s', 'ok');
    const t = setInterval(() => { s--; if (s <= 0) go(); else tick(); }, 1000);
    tick(); $('.nx').hidden = false; $('.go').onclick = go;
    $('.stop').onclick = () => { clearInterval(t); $('.nx').hidden = true; say(r.msg, 'ok'); };
  }
  $('.paste button').onclick = () => { const m = $('.paste input').value.match(KEYRE);
    if (!m) { say('That is not a Delta key (FREE_ and 32 characters)', 'bad'); return; } $('.paste input').value = ''; send(m[0]); };

  function keysOnPage() {
    let t = document.body.innerText || '';
    for (const i of document.querySelectorAll('input,textarea')) t += '\n' + i.value;
    return [...new Set(t.match(KEYRE) || [])];
  }
  setInterval(() => {
    if (!document.body) return;
    if (!host.isConnected) document.body.appendChild(host);
    const p = phone(), nm = p ? p.name : 'Unknown phone';
    if (shownFor !== nm) { shownFor = nm; $('b').textContent = nm;
      if (state === 'wait') say(p ? 'Do the steps on this page. I save the key when it shows up.' : 'Open this link from your Delta Keys page so I know the phone.'); }
    const g = !p && keysOnPage().length === 1 ? guess() : '';
    if ($('.ask').hidden !== !g) { $('.ask').hidden = !g; if (g) say('Is this key for ' + map()[g].name + '?'); }
    if (g) $('.ask button').onclick = () => { picked = g; mem(g); $('.ask').hidden = true; send(keysOnPage()[0]); };
    if (!p || state === 'sent' || state === 'done') return;
    const k = keysOnPage();
    if (k.length > 1) { say('More than one key on this page - paste the right one below', 'bad'); last = ''; return; }
    // the same single key on two looks in a row, and not one that was just turned down
    if (k.length === 1 && k[0] !== sentKey) { if (k[0] === last) send(k[0]); last = k[0]; } else last = '';
  }, 1000);
})();
