// ==UserScript==
// @name         Delta Keys helper (UgPhone Control)
// @namespace    ugphone-control
// @version      1.2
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
// @grant        GM_getTab
// @grant        GM_saveTab
// @updateURL    https://draco-1407.github.io/ugphone/delta-helper.user.js
// @downloadURL  https://draco-1407.github.io/ugphone/delta-helper.user.js
// ==/UserScript==
/*
  It only READS the key site: it never clicks there, never solves or skips a check, an ad page or a wait.
  How a key finds its phone: every link has its own "d" code, and inside the code is a part that belongs to the phone
  (deviceOf below). The Delta Keys page gives this helper the list code -> phone. A tab whose phone isn't certain saves
  nothing and asks nothing: it opens a phone's own link again, where the address says which phone it is.
  The dashboard password never comes here: the key goes to your open Delta Keys page, and that page saves it.
  Kept in Tampermonkey: map {d: {id, name, link, t}}, in_<rid> (key on its way to the
  Delta Keys page), open_<d> (a link that is open, no key saved yet: its time),
  hand_<d> (a click on that phone's page just now), res_<rid> (its answer), ping (wakes the Delta Keys page up).
*/
(function () {
  'use strict';
  const VER = '1.2', KEEP = 2 * 86400e3;
  const KEYRE = /\bFREE_[0-9a-f]{32}\b/g;
  const codeOf = u => { try { return new URL(u).searchParams.get('d') || ''; } catch (e) { return ''; } };

  // ---------- on the Delta Keys page: hands messages over ----------
  if (location.hostname === 'draco-1407.github.io') {
    const tell = o => document.dispatchEvent(new CustomEvent('ugc-dk-in', { detail: JSON.stringify(o) }));
    const deliver = () => { for (const n of GM_listValues()) if (n.startsWith('in_')) {
      const m = GM_getValue(n); if (m && Date.now() - m.t < KEEP) tell({ type: 'key', rid: n.slice(3), id: m.id, key: m.key, more: m.more, want: m.want }); else GM_deleteValue(n); } };
    document.addEventListener('ugc-dk-out', e => {
      let o; try { o = JSON.parse(e.detail); } catch (x) { return; }
      if (o.type === 'ask') { tell({ type: 'hello', ver: VER }); return; }
      if (o.type === 'links') {
        const map = GM_getValue('map', {}), t = Date.now();
        for (const d in map) if (t - map[d].t > KEEP) delete map[d];
        for (const p of o.phones) { const d = codeOf(p.link); if (d) map[d] = { id: p.id, name: p.name, link: p.link, t }; }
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
    <div class="r nx" hidden><button class="go">Next phone now</button><button class="stop">Stay here</button></div></div>`;
  const $ = s => sh.querySelector(s);
  const say = (m, c) => { const e = $('.m'); e.textContent = m; e.className = 'm ' + (c || ''); };

  // Which phone is this page for? Many tabs can be open at once, so each finds its own phone, in this order: the code in
  // this page's address; the phone's part of a code not seen before (a newer link of the same phone); the code this same
  // tab opened before (after Continue the address can lose it); the code of the page whose link opened this new tab
  const map = () => GM_getValue('map', {});
  // The code is base-62 text (0-9 a-z A-Z) of 380 bytes. Compared on 51 phones' links (Dec 2026): bytes 57-142 differ on
  // every phone and were the same in two different links of one phone; the first 16 bytes are new in every link
  const deviceOf = d => { if (!/^[0-9A-Za-z]{500,520}$/.test(d)) return ''; let x = 0n;
    for (const c of d) x = x * 62n + BigInt('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(c));
    const h = x.toString(16); return h.length > 760 || h.length < 759 ? '' : h.padStart(760, '0').slice(114, 286); };
  const byDevice = {};
  function known(d) {   // -> a code in the list for the same phone, or '' (never one of two phones)
    const m = map(); if (!d) return ''; if (m[d]) return d; if (byDevice[d]) return byDevice[d];
    const v = deviceOf(d); if (!v) return ''; const l = Object.keys(m).filter(k => deviceOf(k) === v);
    return l.length && new Set(l.map(k => m[k].id)).size === 1 ? (byDevice[d] = l[l.length - 1]) : ''; }
  let tab = null, foreign = false;
  const mem = v => { try { if (v) sessionStorage.setItem('ugc_d', v); } catch (e) { } if (v && tab) { tab.d = v; GM_saveTab(tab); }
    try { return sessionStorage.getItem('ugc_d') || (tab && tab.d) || v || ''; } catch (e) { return (tab && tab.d) || v || ''; } };
  const code = () => { const d = codeOf(location.href); return d ? known(d) : known(mem()); };
  const phone = () => { const d = code(); return d ? map()[d] || null : null; };
  // (one entry per link, not one list: tabs that load at the same moment would overwrite each other's)
  const opened = () => { const m = map(), l = []; for (const n of GM_listValues()) if (n.startsWith('open_')) {
    const d = n.slice(5); if (Date.now() - GM_getValue(n, 0) > 3600e3 || !m[d]) GM_deleteValue(n); else l.push(d); } return l; };
  const own = known(codeOf(location.href)), from = known(codeOf(document.referrer));
  if (own) { mem(own); GM_setValue('open_' + own, Date.now()); } else foreign = !!codeOf(location.href);
  // You click Continue in a tab whose phone is known and the site opens a new tab: that click hands the phone over. Only when
  // it is the one click waiting for a new tab (10 s); two of them = not certain, so not used
  addEventListener('click', e => { const d = e.isTrusted && code(); if (d) GM_setValue('hand_' + d, Date.now()); }, true);
  function handed() { if (history.length > 1) return ''; const l = GM_listValues().filter(n => n.startsWith('hand_') && Date.now() - GM_getValue(n, 0) < 10e3);
    if (l.length !== 1) return ''; GM_deleteValue(l[0]); return known(l[0].slice(5)); }
  addEventListener('pagehide', () => { const d = code(); if (d) GM_deleteValue('hand_' + d); });   // (this tab itself went on: no new tab)
  GM_getTab(t => { tab = t || {}; if (own) mem(own); else if (!foreign && !mem()) mem(from || handed()); else if (code()) GM_deleteValue('hand_' + code()); });

  // A key is showing but the phone isn't certain: open the link of a phone we are getting a key for, one after another. The
  // key site shows a finished link's key again, and there the address says whose key it is. Each link once per tab
  // (ugc_lost = the key it is looking for: a key seen on the way is saved to its own phone, and the search goes on)
  const ses = (k, v) => { try { if (v !== undefined) sessionStorage.setItem(k, v); return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const tried = () => JSON.parse(ses('ugc_tried') || '[]');
  const left = () => { const m = map(), t = tried(); return [...new Set([known(mem()), ...opened()])].filter(d => d && m[d].link && !t.includes(d)); };
  function recover(key) {
    const m = map(), l = left();
    if (!l.length) { say("This page didn't come from a link on your Delta Keys page, so nothing was saved. Open the phone's link there.", 'bad'); state = 'failed'; return; }
    ses('ugc_tried', JSON.stringify([...tried(), l[0]])); if (key) ses('ugc_lost', key);
    state = 'moving'; say("This tab lost its phone. Opening " + m[l[0]].name + "'s own link again to be sure - nothing was saved yet.");
    setTimeout(() => location.assign(m[l[0]].link), 2500);
  }
  const back = () => !!ses('ugc_lost');
  const endBack = () => { ses('ugc_lost', ''); ses('ugc_tried', ''); };

  let state = 'wait', last = '', shownFor = null, sentKey = '', looks = 0, more = false, lostKey = '';
  function send(key) {
    const p = phone(); if (!p) { say("I don't know which phone this page is for - save the key on the Delta Keys page", 'bad'); return; }
    const rid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    state = 'sent'; sentKey = key; say('Key found - saving it to ' + p.name + '...');
    const slow = setTimeout(() => say('Open your Delta Keys page (delta.html) in this browser - the key is saved as soon as it is open'), 8000);
    GM_addValueChangeListener('res_' + rid, (n, o, r) => { if (!r || state !== 'sent') return; clearTimeout(slow); GM_deleteValue('res_' + rid); done(r); });
    // (more = the search goes on after this one, so no next phone yet; want = it ends here: give this tab a next phone)
    more = back() && key !== ses('ugc_lost') && left().length > 0;
    GM_setValue('in_' + rid, { id: p.id, key, more, want: back() && !more, t: Date.now() });
    GM_setValue('ping', rid);
  }
  function done(r) {
    say(r.msg, r.ok ? 'ok' : 'bad'); state = r.ok ? 'done' : 'failed';
    $('.paste').hidden = r.ok;
    if (r.ok) { GM_deleteValue('open_' + code()); if (more) { setTimeout(recover, 1500); return; } endBack(); }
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
      if (state === 'wait') say(p ? 'Do the steps on this page. I save the key when it shows up.' : 'Checking which phone this page is for...'); }
    if (!p && tab && state === 'wait') { const k = keysOnPage(); if (k.length === 1 && k[0] === lostKey) {
      // a normal code of a phone that isn't on the page is somebody else's link: left alone
      if (deviceOf(codeOf(location.href))) { state = 'failed'; say("This link's phone isn't on your Delta Keys page, so nothing was saved.", 'bad'); } else recover(k[0]); } lostKey = k.length === 1 ? k[0] : ''; return; }
    // opened again to find the phone: no key here after 8 s = the site wants its steps for this phone, or it was another phone's key
    if (p && back() && state === 'wait' && ++looks === 8 && !keysOnPage().length) {
      if (left().length) { recover(); return; }
      endBack(); say("The key didn't show again. Do the steps on this page and I save it to " + p.name + '.'); }
    if (!p || state === 'sent' || state === 'done' || state === 'moving') return;
    const k = keysOnPage();
    if (k.length > 1) { say('More than one key on this page - paste the right one below', 'bad'); last = ''; return; }
    // the same single key on two looks in a row, and not one that was just turned down
    if (k.length === 1 && k[0] !== sentKey) { if (k[0] === last) send(k[0]); last = k[0]; } else last = '';
  }, 1000);
})();
