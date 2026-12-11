/* JF mobil : Jour-fixe-Themen am Handy einbringen, ansehen und abschließen.
   Läuft als Web-App (zum Home-Bildschirm hinzufügen) und spricht über die Dropbox-Schnittstelle direkt mit dem Ordner
   „Projektmanagement“. Wie ein weiterer Rechner: eigene Dateien jf-<Kennung>.json und jfa-<Kennung>.json, gelesen werden alle. */
import { parsePmFile, pmFileText, mergeRecords, stamp, recPart } from './core/pm.js';
import { boardView, boardCount, newTopic, discuss, jfItems, START_BOARDS, topicWorkOpen } from './core/jf.js';

const $ = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'jfmobil';
const cfg = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* ohne Speicher */ } };
const API = window.JFM_API || { rpc: 'https://api.dropboxapi.com', content: 'https://content.dropboxapi.com', auth: 'https://www.dropbox.com' };
const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const COMPUTER = 'ios-ben';
const S = { all: {}, own: {}, loaded: false, board: cfg.board || 'Leitung', msg: '', err: '', busy: false, addOpen: false };

/* ----- Anmeldung bei Dropbox (PKCE, ohne Geheimnis im Browser) ----- */
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/* Immer dieselbe Rückleitungs-Adresse: ohne „index.html“, in Kleinbuchstaben (GitHub Pages achtet nicht auf Groß-/Kleinschreibung des Repos) */
const redirect = () => (location.origin + location.pathname.replace(/index\.html$/, '')).toLowerCase();
async function connect() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  try { sessionStorage.setItem('jfm-verifier', verifier); } catch { /* */ }
  const p = new URLSearchParams({ client_id: cfg.key, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', token_access_type: 'offline', redirect_uri: redirect() });
  location.href = `${API.auth}/oauth2/authorize?${p}`;
}
async function token(params) {
  const r = await fetch(`${API.rpc}/oauth2/token`, { method: 'POST', body: new URLSearchParams({ client_id: cfg.key, ...params }) });
  const d = await r.json(); if (!r.ok) throw new Error(d.error_description || d.error || 'Anmeldung bei Dropbox fehlgeschlagen.');
  return d;
}
async function finishLogin() {
  const code = new URLSearchParams(location.search).get('code'); if (!code) return;
  history.replaceState(null, '', redirect());
  const d = await token({ grant_type: 'authorization_code', code, redirect_uri: redirect(), code_verifier: sessionStorage.getItem('jfm-verifier') || '' });
  Object.assign(cfg, { refresh: d.refresh_token, access: d.access_token, exp: Date.now() + (d.expires_in - 60) * 1000 }); save();
}
async function access() {
  if (cfg.access && cfg.exp > Date.now()) return cfg.access;
  const d = await token({ grant_type: 'refresh_token', refresh_token: cfg.refresh });
  Object.assign(cfg, { access: d.access_token, exp: Date.now() + (d.expires_in - 60) * 1000 }); save(); return cfg.access;
}

/* ----- Dropbox-Dateien ----- */
const folder = () => '/' + String(cfg.folder || '').replace(/^\/+|\/+$/g, '');
const ascii = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
/* Dropbox-Team mit Team-Bereich: Pfade gelten sonst nur im eigenen Mitgliederordner. Deshalb einmal die Wurzel des Kontos holen
   und alle Aufrufe darauf beziehen (Dropbox-API-Path-Root), damit „/JerryHelper/…“ wie im Finder gefunden wird. */
async function hdr(extra) {
  const h = { Authorization: 'Bearer ' + await access(), ...extra };
  if (cfg.root === undefined) {
    const r = await fetch(API.rpc + '/2/users/get_current_account', { method: 'POST', headers: { Authorization: h.Authorization } });
    const d = await r.json().catch(() => ({})); const ri = d.root_info || {};
    cfg.root = ri.root_namespace_id && ri.root_namespace_id !== ri.home_namespace_id ? ri.root_namespace_id : ''; save();
  }
  if (cfg.root) h['Dropbox-API-Path-Root'] = JSON.stringify({ '.tag': 'root', root: cfg.root });
  return h;
}
async function rpc(path, body) {
  const r = await fetch(API.rpc + path, { method: 'POST', headers: await hdr({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(/not_found/.test(d.error_summary || '') ? `Den Ordner „${folder()}“ gibt es in deiner Dropbox nicht. Unten bei „Ordner ändern“ den Pfad ab der Dropbox-Wurzel eintragen, so wie er im Finder unter „Dropbox“ steht.` : (d.error_summary || ('Dropbox: Fehler ' + r.status))); return d;
}
async function listFiles() {
  let d = await rpc('/2/files/list_folder', { path: folder() === '/' ? '' : folder() }); const out = [...d.entries];
  while (d.has_more) { d = await rpc('/2/files/list_folder/continue', { cursor: d.cursor }); out.push(...d.entries); }
  return out.filter(e => e['.tag'] === 'file' && /^(jf|jfa)-.+\.json$/.test(e.name));
}
async function download(name) {
  const r = await fetch(API.content + '/2/files/download', { method: 'POST', headers: await hdr({ 'Dropbox-API-Arg': ascii({ path: `${folder()}/${name}` }) }) });
  if (!r.ok) throw new Error('Datei ' + name + ' nicht lesbar (' + r.status + ').'); return r.text();
}
async function upload(name, text) {
  const r = await fetch(API.content + '/2/files/upload', { method: 'POST', headers: await hdr({ 'Dropbox-API-Arg': ascii({ path: `${folder()}/${name}`, mode: 'overwrite', mute: true }), 'Content-Type': 'application/octet-stream' }), body: text });
  if (!r.ok) throw new Error('Speichern in Dropbox fehlgeschlagen (' + r.status + ').');
}
let queue = Promise.resolve();
const enqueue = fn => queue = queue.catch(() => {}).then(fn);

async function load() {
  const files = await listFiles(), parsed = [], own = { jf: { records: {} }, jfa: { records: {} } };
  for (const f of files) {
    const p = parsePmFile(await download(f.name));
    if (f.name === `jf-${COMPUTER}.json` || f.name === `jfa-${COMPUTER}.json`) { if (!p) throw new Error(`Die eigene Datei ${f.name} ist nicht lesbar. Es wird nichts überschrieben.`); own[f.name.startsWith('jfa') ? 'jfa' : 'jf'] = p; }
    parsed.push(p);
  }
  S.own = mergeRecords([{ records: S.own }, own.jf, own.jfa]);
  S.all = mergeRecords([...parsed, { records: S.own }]); S.loaded = true;
}
const saveRecs = recs => enqueue(async () => {
  if (!S.loaded) await load();
  const now = Date.now(), next = { ...S.own }, all = { ...S.all }, touched = new Set();
  recs.filter(Boolean).forEach(r => { const s = stamp(r, all[r.id], COMPUTER, now), part = recPart(s, S.all[r.id]); const t = s.del && !s.part ? { ...s, part } : s;
    next[r.id] = t; all[r.id] = t; touched.add(part); if (S.all[r.id] && !S.all[r.id].del) touched.add(recPart(S.all[r.id])); });
  const part = want => Object.fromEntries(Object.entries(next).filter(([, r]) => recPart(r) === want));
  for (const k of ['jf', 'jfa']) if (touched.has(k)) await upload(`${k}-${COMPUTER}.json`, pmFileText(COMPUTER, part(k)));
  S.own = next; S.all = all;
});
const refresh = () => enqueue(load);

/* ----- Oberfläche ----- */
const boards = () => [...new Set([...START_BOARDS, ...jfItems(S.all).map(t => t.board)])];
function card(t, kind) {
  const plan = t.type === 'plan';
  const banner = t.doneOn ? `<span class="pill">✓ Erledigt</span><br>` : '';
  const acts = kind === 'inbox' ? `<div class="acts"><button data-r="info" data-id="${esc(t.id)}">Kenntnis</button><button data-r="done" data-id="${esc(t.id)}">Erledigt</button><button data-r="drop" data-id="${esc(t.id)}">Verworfen</button></div>` : '';
  const last = (t.proto || []).slice(-1)[0];
  return `<div class="card ${plan ? 'plan' : ''} ${t.doneOn ? 'done' : ''}">${banner}<div class="kind">${plan ? 'Planungsthema' : 'Thema'}${t.prio ? ' · <b style="color:var(--warn)">wichtig</b>' : ''}</div>
  <div class="title">${esc(t.text)}</div><div class="meta">von ${esc(t.from)} · ${esc(t.created)}${plan && t.due ? ' · fällig ' + esc(t.due) : ''}${kind === 'info' && t.infoUntil ? ' · sichtbar bis ' + esc(t.infoUntil) : ''}</div>
  ${t.note ? `<details><summary>Erläuterung</summary><div class="note">${esc(t.note)}</div></details>` : ''}${last ? `<div class="meta">${esc(last.date)} ${esc(last.by)}: ${esc(last.text)}</div>` : ''}${acts}</div>`;
}
const sec = (title, list, kind) => `<h2>${title}${list.length ? ' · ' + list.length : ''}</h2>${list.length ? list.map(t => card(t, kind)).join('') : '<div class="empty">Nichts.</div>'}`;
function setup() {
  $.innerHTML = `<header><h1>JF mobil</h1></header><div class="box">
  <label>Dropbox-App-Schlüssel (App key)</label><input id="k" value="${esc(cfg.key)}" autocapitalize="off" autocorrect="off">
  <label>Ordner in Dropbox (der Ordner „Projektmanagement“)</label><input id="f" value="${esc(cfg.folder || '/JerryHelper/Projektmanagement')}" autocapitalize="off" autocorrect="off">
  <label>Dein Name im JerryHelper</label><input id="n" value="${esc(cfg.me || 'Ben')}">
  <div style="margin-top:14px"><button class="primary" id="go" style="width:100%">Mit Dropbox verbinden</button></div>
  <p class="small">Rückleitungs-Adresse für die Dropbox-App: <b>${esc(redirect())}</b></p>${S.err ? `<div class="msg err">${esc(S.err)}</div>` : ''}</div>`;
  document.getElementById('go').onclick = () => { cfg.key = $.querySelector('#k').value.trim(); cfg.folder = $.querySelector('#f').value.trim(); cfg.me = $.querySelector('#n').value.trim() || 'Ben'; save(); if (!cfg.key) return; connect(); };
}
function render() {
  if (!cfg.refresh) return setup();
  const keep = { t: ($.querySelector('#t') || {}).value || '', nt: ($.querySelector('#nt') || {}).value || '' };
  const bs = boards(), v = boardView(S.all, S.board, today(), cfg.me, true);
  const counts = Object.fromEntries(bs.map(b => [b, boardCount(boardView(S.all, b, today(), cfg.me, true))]));
  const work = v.work.filter(t => topicWorkOpen(S.all, t));
  $.innerHTML = `<header><h1>JF mobil</h1><button class="ghost" id="sync" aria-label="Aktualisieren">${S.busy ? '…' : '↻ Aktualisieren'}</button></header>
  <div class="tabs">${bs.map(b => `<button data-b="${esc(b)}" class="${b === S.board ? 'on' : ''}">${esc(b)}${counts[b] ? `<span class="badge">${counts[b]}</span>` : ''}</button>`).join('')}</div>
  ${S.err ? `<div class="msg err">${esc(S.err)}</div>` : ''}${S.msg ? `<div class="msg">${esc(S.msg)}</div>` : ''}
  <h2>Thema einbringen</h2><div class="box"><label for="t" style="margin-top:0">Thema für das JF ${esc(S.board)}</label><input id="t" placeholder="Worüber sollten wir sprechen?" enterkeyhint="done">
  <details ${S.addOpen ? 'open' : ''}><summary>+ Erläuterung hinzufügen</summary><textarea id="nt"></textarea></details>
  <div style="margin-top:8px"><button class="primary" id="add" style="width:100%">Einbringen</button></div></div>
  ${!S.loaded ? '<div class="empty" style="margin-top:14px">Lade …</div>' : sec('Zu besprechen', v.inbox, 'inbox') + (v.planDue.length ? sec('Planungsthemen heute', v.planDue, 'plan') : '') + sec('In Arbeit', work, 'work') + sec('Zur Kenntnisnahme', v.info, 'info')}
  <details style="margin-top:20px" ${S.err ? 'open' : ''}><summary>Ordner ändern</summary><div class="box"><label for="fd" style="margin-top:0">Ordner „Projektmanagement“ in Dropbox</label><input id="fd" value="${esc(cfg.folder)}" autocapitalize="off" autocorrect="off"><div style="margin-top:8px"><button id="fdok" style="width:100%">Übernehmen</button></div></div></details>
  <p class="small">Angemeldet als ${esc(cfg.me)} · <a href="#" id="out">Von Dropbox trennen</a></p>`;
  $.querySelector('#t').value = keep.t; $.querySelector('#nt').value = keep.nt; S.addOpen = !!keep.nt;
  $.querySelector('#sync').onclick = () => sync(true);
  const on = $.querySelector('.tabs .on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
  $.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { S.board = b.dataset.b; cfg.board = S.board; save(); S.msg = ''; render(); });
  $.querySelector('#fdok').onclick = () => { cfg.folder = $.querySelector('#fd').value.trim(); save(); S.loaded = false; S.all = {}; S.own = {}; sync(true); };
  $.querySelector('#out').onclick = e => { e.preventDefault(); delete cfg.refresh; delete cfg.access; delete cfg.root; save(); S.loaded = false; render(); };
  $.querySelector('#add').onclick = async () => {
    try { const t = newTopic({ text: $.querySelector('#t').value, note: $.querySelector('#nt').value, board: S.board, from: cfg.me }, today()); S.busy = true; await saveRecs([t]); $.querySelector('#t').value = ''; $.querySelector('#nt').value = ''; S.msg = 'Thema im JF ' + S.board + ' eingebracht.'; S.err = ''; }
    catch (e) { S.err = e.message; S.msg = ''; }
    S.busy = false; render();
  };
  $.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => {
    const t = S.all[b.dataset.id]; if (!t) return;
    try { const recs = discuss(t, { what: b.dataset.r, by: cfg.me, note: '' }, {}, today(), Date.now()); await saveRecs(recs); S.msg = ''; S.err = ''; }
    catch (e) { S.err = e.message; }
    render();
  });
}
async function sync(show) {
  S.busy = true; S.err = ''; if (show) render();
  try { await refresh(); } catch (e) { S.err = String(e.message || e); }
  S.busy = false; render();
}
(async () => {
  try { await finishLogin(); } catch (e) { S.err = e.message; }
  render(); if (cfg.refresh) { await sync(false); document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(false); }); }
})();
