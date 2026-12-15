/* Projektmanagement: Vorlagen, Projekte mit Ablauf und Dateien, Zeiterfassung, Übergabe an die Grafik, Milestones.
   Die Daten liegen nicht in der Datendatei, sondern im Ordner „Projektmanagement“ daneben: Jeder Rechner schreibt nur
   seine eigene Datei, gelesen werden alle. Je Datensatz (id) gilt der neueste Stand (at, bei Gleichstand der Rechner). */
import { addDays, isDate, num, uid } from './basis.js';
import { START_DATA_STATUS, START_EXTRAS, START_FLOWS, START_LISTS, START_MILESTONES, START_PREP } from './pmvorlagen.js';

export const PM_FORMAT = 'jerryhelper-pm', PM_VERSION = 1;
export const PROJECT_KINDS = { neu: 'Neues Spiel', reprint: 'Reprint' };
/* Ablauf zur Projektart: der erste Ablauf der Vorlage, der dafür gilt; sonst der erste Ablauf überhaupt (match = false) */
export const flowForKind = (tpl, kind) => { const f = tpl.flows.find(x => x.kind && x.kind === kind); return f ? { flow: f, match: true } : { flow: tpl.flows[0] || null, match: false }; };
export const ROLES = { red: 'Redaktion', gfx: 'Grafik', lek: 'Lektorat' };
/* Ablauf-Aufgaben, die eine andere Person erledigt (Ben, 08.12.2026): statt des Hakens ein Knopf „schicken“; erledigt sie die Person, wird abgehakt.
   Vorerst nur die Grafik (Person aus dem Projekt: designer). */
export const TO_ROLES = { gfx: 'Grafik' };
/* „erledigt von“ einer Ablauf-Aufgabe: 'gfx' (Grafik des Projekts, Arbeitslast) oder 'team:<Team>' (Ben, 11.12.2026: als To-Do in den
   Team-Eingang oder an eine Person des Teams; erledigt sich mit dem To-Do) */
export const roleTeam = to => /^team:[^,]{1,40}$/.test(String(to || '')) ? String(to).slice(5) : '';
export const roleName = to => TO_ROLES[to] || (roleTeam(to) ? 'Team ' + roleTeam(to) : '');
/* Grafikstatus: feste Bedeutung, die Bezeichnung ist in den Vorlagen änderbar */
export const GFX = { give: 'BEARBEITEN', work: 'IN BEARBEITEN', ready: 'ABNAHMEBEREIT', back: 'REDAKTION' };
/* Dringlichkeit der Übergabe in Werktagen (Mo–Fr, ohne Feiertage) */
export const URGENCY = { today: { n: 'Noch heute', d: 0 }, three: { n: 'Binnen 3 Werktagen', d: 3 }, week: { n: 'Im Laufe der Woche', d: 5 } };
/* Timeline-Abschnitte, die ein Datenstatus setzen kann (Beginn des Abschnitts); Approval wird nur angezeigt (Abgabetermin bleibt Plan) */
export const PM_STEPS = ['gfx', 'qa', 'appr'];
/* Feste Milestones (Ben, 30.11.2026): umbenennbar, nicht löschbar. Mit step setzen sie den Beginn eines Timeline-Abschnitts,
   die übrigen sind Auslöser für Zahlungsraten oder interne Aktionen. [key, Name, step, alte Namen] */
export const MS_FIXED = [
  ['data', 'Daten erhalten', 'trans', /^Daten erhalten/i],
  ['contract', 'Vertrag unterzeichnet', '', /^Vertrag unterzeichnet/i],
  ['trans', 'Übersetzung abgeschlossen', 'red', /^Übersetzung abgeschlossen/i],
  ['approval', 'Im Approval', 'appr', /^Im Approval/i],
  ['print', 'Druckdaten abgegeben', 'prod', /^Druckdaten abgegeben/i],
  ['eproof', 'Eproofs freigegeben', '', /^E-?proofs? freigegeben/i],
  ['sample', 'Sample freigegeben', '', /^Sample freigegeben/i],
  ['transit', 'Im Transit', 'transit', /^(Im )?Transit$/i],
  ['arrival', 'Ankunft', 'arr', /^(Ankunft|Zoll\/Lager)/i],
  ['release', 'Release', 'rel', /^Release/i],
  ['done', 'Abgeschlossen', '', /^Abgeschlossen/i]];
export const MS_KEYS = MS_FIXED.map(x => x[0]);
const msStep = key => (MS_FIXED.find(x => x[0] === key) || [])[2] || '';
/* Milestones, die ein Datenstatus setzen kann (wenn alle Dateien ihn haben) */
export const DS_MS = ['trans', 'print'];
const TPL_V = 2;
/* Blocker (Ben, 12.12.2026): Eine Aufgabe kann einen Milestone oder den VBA-Start sperren. Solange sie nicht erledigt ist,
   lässt sich der Milestone nicht setzen und die VBA im Launch-Planer nicht starten (blocks = Milestone-id oder 'vba'). */
export const BLOCK_VBA = 'vba';
/* Eine laufende Uhr gilt nach so vielen Stunden als vergessen */
export const CLOCK_LIMIT_H = 10;

const str = (v, max = 300) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const arr = v => Array.isArray(v) ? v : [];
const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
const ID = /^[\w-]{1,60}$/;
const id = v => typeof v === 'string' && ID.test(v) ? v : uid();
const copy = o => JSON.parse(JSON.stringify(o));

/* ----- Werktage ----- */
export const isWorkday = iso => { const d = new Date(iso + 'T00:00:00Z').getUTCDay(); return d > 0 && d < 6; };
/* n Werktage nach iso; fällt iso aufs Wochenende, zählt ab dem nächsten Montag (heute = 0) */
export function addWorkdays(iso, n) {
  let d = iso; while (!isWorkday(d)) d = addDays(d, 1);
  for (let i = 0; i < n; i++) { d = addDays(d, 1); while (!isWorkday(d)) d = addDays(d, 1); }
  return d;
}
/* Werktage von from bis to (to mitgezählt, from nicht); negativ, wenn to vor from liegt */
export function workdaysUntil(from, to) {
  if (!isDate(from) || !isDate(to)) return null;
  const s = to > from ? 1 : -1; let n = 0, d = from;
  while (d !== to) { d = addDays(d, s); if (isWorkday(s > 0 ? d : addDays(d, 1))) n += s; }
  return n;
}
/* Dringlichkeit „date“: eigenes Fälligkeitsdatum (Wunsch der Grafik, 08.12.2026); ohne gültiges Datum fällt sie auf „Im Laufe der Woche“ zurück */
export const urgOf = o => o.urgency === 'date' && isDate(o.due) ? { urgency: 'date', due: o.due } : { urgency: URGENCY[o.urgency] ? o.urgency : 'week', due: dueOf(o.urgency, o.today) };
export const dueOf = (urgency, today) => addWorkdays(today, (URGENCY[urgency] || URGENCY.week).d);

/* ----- Vorlagen ----- */
const normNodes = (raw, depth) => arr(raw).map(x => ({ id: id(x.id), name: str(x.name), ...(depth ? { subs: normNodes(x.subs, depth - 1) } : {}) })).filter(x => x.name);
const normList = x => ({ id: id(x.id), name: str(x.name, 120), items: normNodes(x.items, 1) });
export function normalizeTemplates(raw) {
  const r = obj(raw), old = r.v !== TPL_V;
  /* Milestones: feste haben einen key. Vorlagen von vor dem 30.11.2026 (ohne v) bekommen ihn über den Namen */
  const used = new Set();
  const ms = arr(r.milestones).map(m => ({ id: id(m.id), name: str(m.name, 120), key: MS_KEYS.includes(m.key) ? m.key : '' })).filter(m => m.name);
  ms.forEach(m => { if (m.key && used.has(m.key)) m.key = ''; if (m.key) used.add(m.key); });
  if (old) ms.forEach(m => { if (m.key) return; const f = MS_FIXED.find(x => !used.has(x[0]) && x[3].test(m.name)); if (f) { m.key = f[0]; used.add(f[0]); } });
  /* fehlende feste Milestones an ihrer Stelle einfügen (nach dem letzten früheren festen) */
  MS_FIXED.forEach(([key, name], k) => {
    if (used.has(key)) return;
    const before = MS_FIXED.slice(0, k).map(x => x[0]); let at = 0;
    ms.forEach((m, i) => { if (before.includes(m.key)) at = i + 1; });
    ms.splice(at, 0, { id: uid(), name, key }); used.add(key);
  });
  ms.forEach(m => { m.step = msStep(m.key); });
  const byName = Object.fromEntries(ms.map(m => [m.name, m.id])), msIds = new Set(ms.map(m => m.id));
  /* Aufgaben verweisen über die id auf ihren Milestone (früher über den Namen) */
  const blk = v => v === BLOCK_VBA || msIds.has(v) ? v : '';
  const taskMs = v => { const t = str(v, 120); return msIds.has(t) ? t : byName[t] || ''; };
  const flows = arr(r.flows).map(f => ({ id: id(f.id), name: str(f.name, 120), kind: PROJECT_KINDS[f.kind] ? f.kind : '', phases: arr(f.phases).map(p => ({ id: id(p.id), name: str(p.name, 120),
    tasks: arr(p.tasks).map(t => ({ id: id(t.id), name: str(t.name), hint: str(t.hint), milestone: taskMs(t.milestone), to: TO_ROLES[t.to] || roleTeam(t.to) ? t.to : '', person: roleTeam(t.to) ? str(t.person, 80) : '', blocks: blk(t.blocks) })).filter(t => t.name) })).filter(p => p.name) })).filter(f => f.name);
  { const seen = new Set(); flows.forEach(f => { if (seen.has(f.id)) f.id = uid(); seen.add(f.id); }); } /* Kopierte Abläufe hatten dieselbe id */
  /* Datenstatus: step = Abschnitt beginnt mit der ersten Datei; ms = fester Milestone ist erreicht, wenn alle Dateien den Status haben.
     Eine Quelle je Termin: doppelte Verknüpfungen fallen weg */
  const ds = arr(r.dataStatus).map(m => {
    let step = PM_STEPS.includes(m.step) ? m.step : '', ms2 = DS_MS.includes(m.ms) ? m.ms : '';
    if (old && m.step === 'prod') { step = ''; ms2 = 'print'; }
    return { id: id(m.id), name: str(m.name, 120), step, ms: ms2 };
  }).filter(m => m.name);
  if (old) {
    const has = (k, v) => ds.some(d => d[k] === v), pick = (re, k, v) => { if (has(k, v)) return; const d = ds.find(x => re.test(x.name) && !x.step && !x.ms); if (d) d[k] = v; };
    pick(/^Übersetzung abgeschlossen/i, 'ms', 'trans'); pick(/^Prepress/i, 'step', 'appr');
  }
  const seen = new Set();
  ds.forEach(d => { ['step', 'ms'].forEach(k => { if (!d[k]) return; const t = k + ':' + d[k]; if (seen.has(t)) d[k] = ''; else seen.add(t); }); });
  /* Vorbereitung: Aufgaben vor dem Projektstart; ohne Angabe die Standardliste (Milestones über den Namen) */
  const prepRaw = Array.isArray(r.prep) ? r.prep : START_PREP.map(([name, hint, milestone]) => ({ name, hint, milestone }));
  const prep = prepRaw.map(t => ({ id: id(t.id), name: str(t.name), hint: str(t.hint), milestone: taskMs(t.milestone), blocks: blk(t.blocks) })).filter(t => t.name);
  const g = obj(r.gfx);
  return {
    v: TPL_V, flows, prep, lists: arr(r.lists).map(normList).filter(l => l.name), extras: arr(r.extras).map(normList).filter(l => l.name), milestones: ms, dataStatus: ds,
    gfx: Object.fromEntries(Object.entries(GFX).map(([k, v]) => [k, str(g[k], 60) || v]))
  };
}
const node = name => ({ id: uid(), name });
export function startTemplates() {
  return normalizeTemplates({
    prep: START_PREP.map(([name, hint, milestone]) => ({ name, hint, milestone })),
    flows: START_FLOWS.map(([name, phases]) => ({ name, phases: phases.map(([pn, tasks]) => ({ name: pn, tasks: tasks.map(([n, hint]) => ({ name: n, hint })) })) })),
    lists: START_LISTS.map(([name, items]) => ({ name, items: items.map(([n, subs]) => ({ ...node(n), subs: subs.map(node) })) })),
    extras: START_EXTRAS.map(([name, items]) => ({ name, items })),
    milestones: START_MILESTONES.map(name => ({ name })),
    dataStatus: START_DATA_STATUS.map(([name, step, ms]) => ({ name, step, ms }))
  });
}

/* ----- Datensätze und Dateien je Rechner -----
   rec: { id, kind, at, by, del? } mit kind: templates | project | file (Stand einer Datei) | time | talk | clock (Uhr einer Person)
   | task (eigene Aufgabe der Grafik, mit nichts verknüpft) | pre (Vorbereitung eines Spiels vor dem Projektstart, id 'pre-' + Spiel) */
export const PM_KINDS = ['templates', 'project', 'file', 'time', 'talk', 'clock', 'task', 'pre', 'todo', 'user', 'rights', 'auth', 'lptask', 'auto', 'jf', 'jfset', 'prtask', 'prmeet', 'prin', 'lpacc'];
/* Jour fixe: eigene Datei jf-<Kennung>.json (Themen, Einstellungen, To-Dos aus dem JF) */
export const isJfRec = r => !!r && (r.kind === 'jf' || r.kind === 'jfset' || (r.kind === 'todo' && !!r.jf));
/* Datei eines Datensatzes: 'jfa' (abgeschlossene JF-Themen, eigenes Archiv), 'jf' (Jour fixe) oder 'pm'.
   Löschmarken tragen part, damit sie in der Datei des gelöschten Datensatzes bleiben. */
export const recPart = (r, prev) => {
  if (!r) return 'pm';
  if (r.del) return r.part || (prev && !prev.del ? recPart(prev) : r.jf ? 'jf' : 'pm');
  if (r.kind === 'jf' && r.state && r.state !== 'open') return 'jfa';
  return isJfRec(r) ? 'jf' : 'pm';
};
const normRec = r => r && ID.test(r.id || '') && PM_KINDS.includes(r.kind) && num(r.at) > 0 ? { ...r, by: str(r.by, 60) } : null;
const newer = (a, b) => !b || a.at > b.at || (a.at === b.at && a.by > b.by);
/* Eine Rechnerdatei lesen; fremde oder neuere Formate werden übergangen (null) */
export function parsePmFile(text) {
  let d; try { d = JSON.parse(String(text).replace(/^﻿/, '')); } catch { return null; }
  if (!d || d.format !== PM_FORMAT || !(d.version <= PM_VERSION)) return null;
  const records = {};
  Object.values(obj(d.records)).forEach(x => { const r = normRec(x); if (r && newer(r, records[r.id])) records[r.id] = r; });
  return { computer: str(d.computer, 60), records };
}
export const pmFileText = (computer, records) => JSON.stringify({ format: PM_FORMAT, version: PM_VERSION, computer, records });
/* Alle Rechnerdateien zusammenführen: je id der neueste Datensatz (Löschmarken eingeschlossen) */
export function mergeRecords(files) {
  const all = {};
  files.filter(Boolean).forEach(f => Object.values(f.records).forEach(r => { if (newer(r, all[r.id])) all[r.id] = r; }));
  return all;
}
/* Neuer Stand eines Datensatzes: Zeitstempel immer jünger als der bisher bekannte */
export const stamp = (rec, known, by, now) => ({ ...rec, by, at: Math.max(now, known ? known.at + 1 : 0) });
const live = (all, kind) => Object.values(all).filter(r => r.kind === kind && !r.del);
export const templatesOf = all => all.templates && !all.templates.del ? normalizeTemplates(all.templates.data) : startTemplates();

/* ----- Projekte ----- */
export const projects = all => live(all, 'project').filter(p => !p.archived).sort((a, b) => a.game.name.localeCompare(b.game.name, 'de'));
/* Gruppe aus einer Komponentenliste oder Zusatzgruppe; type: product | extra */
export const groupFrom = (list, type = 'product', name) => ({ id: uid(), name: str(name, 120) || list.name, type, items: list.items.map(i => ({ id: uid(), name: i.name, subs: (i.subs || []).map(s => ({ id: uid(), name: s.name })) })) });
/* Ein Projekt gehört zu genau einem Spiel der Timeline (id, dazu Name und Spielfamilie zum Wiederfinden) */
/* o.products (aus dem Projektentwurf): [{ id (Produkt des Spiels), name, list (Komponentenliste), red, gfx }] – je Produkt eine
   Gruppe mit eigener Schätzung; die Schätzung des Projekts ist dann die Summe der Produktgruppen */
export function newProject(o, tpl) {
  const flow = tpl.flows.find(f => f.id === o.flow) || tpl.flows[0];
  if (!o.game || !o.game.id) throw new Error('Bitte ein Spiel wählen.');
  const prods = arr(o.products).filter(x => x && str(x.name));
  const red = prods.length ? prods.reduce((a, x) => a + (num(x.red) > 0 ? num(x.red) : 0), 0) : num(o.estimate);
  const gfx = prods.length ? prods.reduce((a, x) => a + (num(x.gfx) > 0 ? num(x.gfx) : 0), 0) : num(o.estimateGfx);
  if (!(red > 0)) throw new Error(prods.length ? 'Bitte für mindestens ein Produkt die Stunden der Redaktion eintragen.' : 'Bitte die Zeitschätzung der Redaktion in Stunden eintragen.');
  if (!PROJECT_KINDS[o.type]) throw new Error('Bitte die Projektart wählen.');
  if (!isDate(o.orderDate)) throw new Error('Bitte den Datenerhalt eintragen.');
  const groups = prods.map(x => {
    const list = tpl.lists.find(l => l.id === x.list) || { name: x.name, items: [] };
    return { ...groupFrom(list, 'product', x.name), product: str(x.id, 60), estimates: { red: num(x.red) > 0 ? num(x.red) : null, gfx: num(x.gfx) > 0 ? num(x.gfx) : null } };
  });
  /* Projektstart = Milestone „Daten erhalten“ */
  const dm = tpl.milestones.find(m => m.key === 'data'), ms = dm ? { name: dm.name, mid: dm.id, date: o.orderDate } : { name: '', date: null };
  const pre = (o.pre && arr(o.pre.milestones).length ? arr(o.pre.milestones) : []).filter(e => !(dm && (e.mid ? e.mid === dm.id : e.name === dm.name)));
  return {
    id: uid(), kind: 'project', game: { id: o.game.id, name: str(o.game.name, 120), family: str(o.game.family, 60) }, type: o.type,
    leader: str(o.leader, 80), translator: str(o.translator, 80), designer: str(o.designer, 80), orderDate: o.orderDate,
    /* Schätzungen in Stunden: Redaktion Pflicht bei der Anlage, Grafik kann der Grafiker nachtragen; beide im Verlauf änderbar */
    estimates: { red, gfx: gfx > 0 ? gfx : null }, estimateLog: [],
    flow: flow ? { name: flow.name, phases: flow.phases.map(p => ({ id: uid(), name: p.name, tasks: p.tasks.map(t => ({ id: uid(), tid: t.id, name: t.name, hint: t.hint, milestone: t.milestone, ...(t.to ? { to: t.to } : {}), ...(t.person ? { person: t.person } : {}), ...(t.blocks ? { blocks: t.blocks } : {}) })) })) } : { name: '', phases: [] },
    milestone: ms, milestones: [...pre, ...(dm ? [{ ...ms, by: str(o.by, 80) }] : [])], groups, created: o.today || null
  };
}
/* Schätzung einer Produktgruppe ändern (mit Verlauf); die Schätzung des Projekts ist die Summe der Produktgruppen */
export function setGroupEstimate(p, groupId, role, h, who, today) {
  if (!['red', 'gfx'].includes(role)) return null;
  const q = copy(p), g = q.groups.find(x => x.id === groupId && x.type === 'product'); if (!g) return null;
  const v = num(h) > 0 ? num(h) : null, est = g.estimates || { red: null, gfx: null }, old = est[role] ?? null;
  if (old === v) return q;
  g.estimates = { ...est, [role]: v };
  q.estimateLog = [...arr(q.estimateLog), { role, group: g.name, from: old, to: v, by: str(who, 80), date: today }].slice(-100);
  const sum = r => q.groups.reduce((a, x) => a + num((x.estimates || {})[r]), 0);
  q.estimates = { red: sum('red') || null, gfx: sum('gfx') || null };
  return q;
}
/* Hat das Projekt Schätzungen je Produktgruppe? (ältere Projekte: nur eine Schätzung fürs ganze Projekt) */
export const perGroup = p => p.groups.some(g => g.type === 'product' && g.estimates);
/* Verbrauch je Produktgruppe gegen ihre Schätzung (Redaktion mit Lektorat, Grafik). Zusatzgruppen zählen nur im Projekt */
export function groupBudgets(all, p, now) {
  const s = timeSums(all, p, now), ls = leaves(p);
  return p.groups.filter(g => g.type === 'product' && g.estimates).map(g => {
    const used = { red: 0, gfx: 0 };
    ls.filter(l => l.group.id === g.id).forEach(l => { const t = s.leafs[l.id]; if (t) { used.red += t.red + t.lek; used.gfx += t.gfx; } });
    /* Zeiten direkt am Hauptpunkt (ohne Unterpunkt) zählen mit */
    g.items.forEach(i => { if (i.subs.length && s.own[i.id]) { used.red += s.own[i.id].red + s.own[i.id].lek; used.gfx += s.own[i.id].gfx; } });
    return { group: g, rows: ['red', 'gfx'].map(k => { const e = g.estimates[k] || null; return { role: k, used: hours(used[k]), minutes: used[k], estimate: e, share: e ? used[k] / 60 / e : null }; }) };
  });
}
/* Projektentwürfe: Spiele der Timeline mit mindestens einer aktiven Kalkulation und noch ohne Projekt.
   Je Produkt die Stunden aus seiner Kalkulation. games: Spiele, calcs: Kalkulationen, list: Projekte */
export function projectDrafts(games, calcs, list) {
  const taken = new Set(arr(list).map(p => p.game.id)), cs = Object.values(calcs || {}).filter(c => c.status === 'active' && c.link);
  return arr(games).filter(g => !g.planned && !g.offTimeline && !taken.has(g.id) && cs.some(c => c.link.game === g.id)).map(g => ({
    game: g,
    products: arr(g.products).map(x => { const c = cs.find(k => k.link.game === g.id && k.link.product === x.id);
      return { id: x.id, name: x.name || 'Produkt', calc: c ? c.id : '', red: c ? num(c.redHours) : 0, gfx: c ? num(c.grafHours) : 0 }; })
  })).sort((a, b) => a.game.name.localeCompare(b.game.name, 'de'));
}
/* Stunden laut Kalkulation (Ben, 15.12.2026: Kalkulation und Projektmanagement abgleichen): aktive Kalkulationen der Produkte des Spiels.
   Mit Produktgruppen je Gruppe, sonst die Summe. Liefert null, wenn das Spiel keine aktive Kalkulation hat */
export function calcEstimates(p, calcs) {
  const cs = Object.values(calcs || {}).filter(c => c.status === 'active' && c.link && c.link.game === p.game.id);
  if (!cs.length) return null;
  const h = v => num(v) > 0 ? num(v) : null, sum = k => cs.reduce((a, c) => a + num(c[k]), 0);
  const groups = Object.fromEntries(p.groups.filter(g => g.type === 'product' && g.product).map(g => { const c = cs.find(k => k.link.product === g.product); return [g.id, c ? { red: h(c.redHours), gfx: h(c.grafHours) } : null]; }));
  return { red: h(sum('redHours')), gfx: h(sum('grafHours')), groups };
}
/* Die Kalkulation ist die Schätzung (Ben, 15.12.2026): Wird sie gerissen, trägt man die neue Schätzung in die Kalkulation ein.
   Projekt mit den Stunden der Kalkulation statt der eigenen Schätzung (nur fürs Anzeigen und Archivieren, nicht speichern) */
export function withCalcEstimates(p, ce) {
  if (!ce) return p;
  const q = { ...p, groups: p.groups.map(g => g.type === 'product' && g.estimates && ce.groups[g.id] ? { ...g, estimates: { ...ce.groups[g.id] } } : g) };
  q.estimates = perGroup(q) ? { red: q.groups.reduce((a, g) => a + num((g.estimates || {}).red), 0) || null, gfx: q.groups.reduce((a, g) => a + num((g.estimates || {}).gfx), 0) || null } : { red: ce.red, gfx: ce.gfx };
  return q;
}
/* Schätzung ändern (role red | gfx), mit Verlauf: wer, wann, von, auf */
export function setEstimate(p, role, h, who, today) {
  if (!['red', 'gfx'].includes(role) || !(num(h) > 0)) return null;
  const q = copy(p), old = q.estimates[role];
  if (old === num(h)) return q;
  q.estimates[role] = num(h);
  q.estimateLog = [...arr(q.estimateLog), { role, from: old, to: num(h), by: str(who, 80), date: today }].slice(-100);
  return q;
}
/* Verbraucht gegen geschätzt (Stunden); minutes genau. Das Lektorat zählt zur Schätzung der Redaktion (Ben, 28.11.) */
export function budget(all, p, now) {
  const r = timeSums(all, p, now).roles, e = p.estimates || {}, used = { red: r.red + r.lek, gfx: r.gfx };
  return ['red', 'gfx'].map(k => ({ role: k, used: hours(used[k]), minutes: used[k], estimate: e[k] || null, share: e[k] ? used[k] / 60 / e[k] : null }));
}
/* Blätter: Unterpunkte und Hauptpunkte ohne Unterpunkte. Nur an ihnen läuft eine Uhr und gibt es eine Übergabe */
export function leaves(p) {
  const out = [];
  p.groups.forEach(g => g.items.forEach(i => {
    if (i.subs.length) i.subs.forEach(s => out.push({ id: s.id, name: s.name, item: i, group: g, path: `${g.name} › ${i.name} › ${s.name}` }));
    else out.push({ id: i.id, name: i.name, item: i, group: g, path: `${g.name} › ${i.name}` });
  }));
  return out;
}
const findNode = (p, nid) => { for (const g of p.groups) { if (g.id === nid) return { g }; for (const i of g.items) { if (i.id === nid) return { g, i }; const s = i.subs.find(x => x.id === nid); if (s) return { g, i, s }; } } return null; };
/* Struktur ändern; gibt das geänderte Projekt (Kopie) zurück */
export function editStructure(p, op) {
  const q = copy(p), at = op.at && findNode(q, op.at), name = str(op.name, 200);
  if (op.type === 'group') q.groups.push(op.group);
  else if (op.type === 'item' && at && at.g && !at.i && name) at.g.items.push({ id: uid(), name, subs: [] });
  else if (op.type === 'sub' && at && at.i && !at.s && name) at.i.subs.push({ id: uid(), name });
  else if (op.type === 'rename' && at && name) (at.s || at.i || at.g).name = name;
  else if (op.type === 'remove' && at) {
    if (at.s) at.i.subs = at.i.subs.filter(x => x !== at.s);
    else if (at.i) at.g.items = at.g.items.filter(x => x !== at.i);
    else q.groups = q.groups.filter(x => x !== at.g);
  } else if (op.type === 'move' && at) {
    const list = at.s ? at.i.subs : at.i ? at.g.items : q.groups, x = at.s || at.i || at.g, k = list.indexOf(x), j = k + (op.dir < 0 ? -1 : 1);
    if (j >= 0 && j < list.length) { list.splice(k, 1); list.splice(j, 0, x); }
  } else return null;
  return q;
}
/* Ids unter einem Knoten (für „Löschen mit erfassten Zeiten nur nach Rückfrage“) */
export function idsUnder(p, nid) {
  const at = findNode(p, nid); if (!at) return [];
  if (at.s) return [at.s.id];
  if (at.i) return [at.i.id, ...at.i.subs.map(s => s.id)];
  return at.g.items.flatMap(i => [i.id, ...i.subs.map(s => s.id)]);
}
/* Ablauf: Aufgabe abhaken; trägt sie einen Milestone, wird er gesetzt */
export function toggleTask(p, taskId, who, today, tpl) {
  const q = copy(p);
  for (const ph of q.flow.phases) {
    const t = ph.tasks.find(x => x.id === taskId); if (!t) continue;
    if (t.done) { delete t.done; if (t.to) addLog(t, 'reopen', who, today); }
    else {
      t.done = { by: str(who, 80), date: today };
      if (t.to) { t.done.hand = true; addLog(t, 'hand', who, today); delete t.send; delete t.back; }
      const m = t.milestone && tpl ? tpl.milestones.find(x => x.id === t.milestone || x.name === t.milestone) : null;
      if (m || t.milestone) return setMilestone(q, m || t.milestone, today, who);
    }
    return q;
  }
  return null;
}
/* ----- Ablauf-Aufgabe an die zuständige Person schicken -----
   Zustand an der Aufgabe im Projekt: send { to, from, date, due } (unterwegs), back { by, note, date } (Rückfrage), done { by, date, hand? }.
   Verlauf t.log: [{ what: send | recall | back | done | hand | reopen, by, to?, note?, date }].
   Dazu liegt für die Person ein Datensatz kind 'task' mit link { project, task } in ihrer Arbeitslast; er heißt 'ft-' + Aufgabe,
   damit es je Aufgabe höchstens einen gibt. Beim Zurückholen, Erledigen und bei der Rückfrage wird er mit einer Löschmarke entfernt. */
const addLog = (t, what, who, date, more = {}) => { t.log = [...arr(t.log), { what, by: str(who, 80), date, ...more }].slice(-30); };
export const taskRecId = taskId => 'ft-' + taskId;
export const flowTaskState = t => t.done ? 'done' : t.send ? 'send' : t.back ? 'back' : 'open';
export function findFlowTask(p, taskId) { for (const ph of p.flow.phases) { const t = ph.tasks.find(x => x.id === taskId); if (t) return { ph, t }; } return null; }
/* Person, an die eine Aufgabe der Rolle geht (aus dem Projekt) */
export const toPerson = (p, role) => role === 'gfx' ? p.designer || '' : '';
export function sendTask(p, taskId, o) {
  const q = copy(p), f = findFlowTask(q, taskId); if (!f || !f.t.to) throw new Error('Diese Aufgabe wird nicht weitergegeben.');
  if (f.t.done) throw new Error('Die Aufgabe ist schon erledigt.');
  const to = str(o.to, 80); if (!to) throw new Error('Bitte die Person wählen.');
  if (!str(o.from)) throw new Error('Bitte angeben, wer schickt.');
  const u = urgOf(o);
  f.t.send = { to, from: str(o.from, 80), date: o.today, due: u.due, urgency: u.urgency };
  delete f.t.back; addLog(f.t, 'send', o.from, o.today, { to });
  const rec = { id: taskRecId(taskId), kind: 'task', person: to, title: `${q.game.name} › ${f.t.name}`, from: str(o.from, 80), ...u, note: str(o.note, 500), created: o.today, link: { project: q.id, task: taskId } };
  return [q, rec];
}
const gone = taskId => ({ id: taskRecId(taskId), kind: 'task', del: true });
/* Zurückholen durch den Absender, solange die Person die Aufgabe nicht erledigt hat */
export function recallTask(p, taskId, who, today) {
  const q = copy(p), f = findFlowTask(q, taskId); if (!f || !f.t.send) return null;
  addLog(f.t, 'recall', who, today, { to: f.t.send.to }); delete f.t.send; return [q, gone(taskId)];
}
/* Die Person erledigt: Ablauf wird abgehakt (mit ihrem Namen), ein Milestone der Aufgabe wird gesetzt */
export function finishTask(p, taskId, who, today, tpl) {
  const q = copy(p), f = findFlowTask(q, taskId); if (!f || !f.t.send) return null;
  const t = f.t; addLog(t, 'done', who, today, { to: t.send.to }); delete t.send; delete t.back;
  t.done = { by: str(who, 80), date: today };
  const m = t.milestone && tpl ? tpl.milestones.find(x => x.id === t.milestone || x.name === t.milestone) : null;
  return [m || t.milestone ? setMilestone(q, m || t.milestone, today, who) : q, gone(taskId)];
}
/* Die Person fragt zurück: Aufgabe geht mit Notiz an den Absender zurück */
export function askBack(p, taskId, who, note, today) {
  const q = copy(p), f = findFlowTask(q, taskId); if (!f || !f.t.send) return null;
  const t = f.t, n = str(note, 500); addLog(t, 'back', who, today, { to: t.send.from, ...(n ? { note: n } : {}) });
  t.back = { by: str(who, 80), note: n, date: today }; delete t.send; return [q, gone(taskId)];
}
/* Ein Datensatz aus Aufgabe mit link ist nur gültig, solange das Projekt nicht archiviert ist und die Aufgabe unterwegs ist */
const linkOk = (all, t) => { if (!t.link) return true; const p = all[t.link.project]; if (!p || p.del || p.archived) return false; const f = findFlowTask(p, t.link.task); return !!(f && f.t.send); };

/* Milestone setzen: m = Milestone der Vorlagen ({ id, name }) oder (alte Daten) nur der Name */
export function setMilestone(p, m, date, who) {
  const q = copy(p), name = str(typeof m === 'string' ? m : m && m.name, 120), mid = m && typeof m === 'object' ? m.id : undefined;
  if (mid ? q.milestone.mid === mid : q.milestone.name === name) return q;
  q.milestone = { name, ...(mid ? { mid } : {}), date: isDate(date) ? date : null };
  q.milestones = [...arr(q.milestones), { name, ...(mid ? { mid } : {}), date: q.milestone.date, by: str(who, 80) }].slice(-100);
  return q;
}
/* Vorbereitung vor dem Projektstart: die Milestones, die in den Vorlagen vor „Daten erhalten“ stehen (z. B. Vertrag abgelegt,
   Daten angefragt), lassen sich schon für Planungsprojekte und Entwürfe setzen. Beim Projektstart wandern sie ins Projekt. */
export const preMilestones = tpl => { const k = tpl.milestones.findIndex(m => m.key === 'data'); return k > 0 ? tpl.milestones.slice(0, k) : []; };
export const preOf = (all, gameId) => { const r = all['pre-' + gameId]; return r && !r.del ? r : null; };
/* Vorbereitungs-Checkliste: Abhaken setzt den Milestone der Aufgabe (auch „Daten erhalten“); das Datum der letzten Aufgabe
   mit „Daten erhalten“ ist der Vorschlag für den Datenerhalt beim Projektstart */
export const prepTasks = tpl => tpl.prep || [];
export const prepDone = (rec, taskId) => !!(rec && rec.tasks && rec.tasks[taskId]);
export function togglePrep(rec, gameId, taskId, tpl, date, who) {
  const t = prepTasks(tpl).find(x => x.id === taskId); if (!t) return null;
  const base = rec || { id: 'pre-' + gameId, kind: 'pre', game: gameId, milestone: { name: '', date: null }, milestones: [] };
  const tasks = { ...(base.tasks || {}) };
  if (tasks[taskId]) { delete tasks[taskId]; return { ...base, id: 'pre-' + gameId, kind: 'pre', game: gameId, tasks }; }
  tasks[taskId] = { by: str(who, 80), date };
  const m = t.milestone && tpl.milestones.find(x => x.id === t.milestone);
  const out = m ? setMilestone(base, m, date, who) : base;
  return { ...out, id: 'pre-' + gameId, kind: 'pre', game: gameId, tasks };
}
/* Offene Blocker für ein Ziel (Milestone-id oder 'vba'): Aufgaben des Projektablaufs und der Vorbereitung des Spiels.
   p darf fehlen (Spiel ohne Projekt: dann zählt nur die Vorbereitung). Gibt [{ name, where }] zurück. */
export function blockersOf(all, gameId, p, tpl, target) {
  if (!target) return [];
  const pre = preOf(all, gameId), out = [];
  prepTasks(tpl).forEach(t => { if (t.blocks === target && !prepDone(pre, t.id)) out.push({ name: t.name, where: 'Vorbereitung' }); });
  if (p) p.flow.phases.forEach(ph => ph.tasks.forEach(t => { if (t.blocks === target && !t.done) out.push({ name: t.name, where: ph.name }); }));
  return out;
}
export const msBlockers = (all, gameId, p, tpl, m) => blockersOf(all, gameId, p, tpl, m && typeof m === 'object' ? m.id : (tpl.milestones.find(x => x.name === m) || {}).id);
export const blockText = list => list.map(b => `${b.name} (${b.where})`).join(', ');
export const dataDateOf = (rec, tpl) => {
  const dm = tpl.milestones.find(m => m.key === 'data'), t = dm && prepTasks(tpl).filter(x => x.milestone === dm.id && prepDone(rec, x.id)).pop();
  return t ? rec.tasks[t.id].date : '';
};
export function setPreMilestone(rec, gameId, m, date, who) {
  const base = rec || { id: 'pre-' + gameId, kind: 'pre', game: gameId, milestone: { name: '', date: null }, milestones: [] };
  return { ...setMilestone(base, m, date, who), id: 'pre-' + gameId, kind: 'pre', game: gameId };
}
/* Name eines Milestones des Projekts, wie er jetzt in den Vorlagen heißt (umbenannt: neuer Name) */
export const msName = (tpl, e) => { const m = e && e.mid && tpl.milestones.find(x => x.id === e.mid); return m ? m.name : (e && e.name) || ''; };
const msIs = (e, m) => e.mid ? e.mid === m.id : e.name === m.name;
/* Erreichte feste Milestones eines Projekts: { key: Tag }. Von Hand gesetzt, sonst aus dem Datenstatus (alle Dateien);
   „Daten erhalten“ spätestens mit dem Datenerhalt des Projekts. Wird ein späterer gesetzt, gelten die übersprungenen
   früheren am selben Tag als erreicht (nur die mit Timeline-Abschnitt) */
export function reachedMs(all, p, tpl) {
  const out = {}, src = {};
  tpl.milestones.filter(m => m.key).forEach(m => { const h = arr(p.milestones).find(x => msIs(x, m) && isDate(x.date)); if (h) { out[m.key] = h.date; src[m.key] = 'hand'; } });
  const ls = leaves(p), files = ls.map(l => fileOf(all, l.id));
  tpl.dataStatus.forEach((s, k) => {
    if (!s.ms || !ls.length || out[s.ms]) return;
    const days = files.map(f => rankF(tpl, f) >= k ? tpl.dataStatus.slice(k).map(x => reachedAt(f, x)).filter(isDate).sort()[0] || null : null);
    if (days.every(Boolean)) { out[s.ms] = days.sort().pop(); src[s.ms] = 'status'; }
  });
  if (!out.data && isDate(p.orderDate)) { out.data = p.orderDate; src.data = 'start'; }
  const line = MS_FIXED.filter(x => x[2]).map(x => x[0]);
  for (let i = line.length - 1; i > 0; i--) if (out[line[i]]) for (let j = i - 1; j >= 0 && !out[line[j]]; j--) { out[line[j]] = out[line[i]]; src[line[j]] = 'skipped'; }
  return { dates: out, src };
}
/* Aktuelle Phase: die erste mit offenen Aufgaben (für Kachel und Ablauf-Kasten) */
export function currentPhase(p) {
  const ph = p.flow.phases.find(x => x.tasks.some(t => !t.done)) || null;
  return ph ? { name: ph.name, id: ph.id, open: ph.tasks.filter(t => !t.done).length, total: ph.tasks.length } : null;
}

/* ----- Stand einer Datei (Datensatz kind 'file', id = 'f-' + Blatt-id) -----
   { project, leaf, status (Datenstatus), reached: { Status: Tag }, gfx: { state, to, due, urgency, note, from, at, round }, log: [] } */
export const fileId = leaf => 'f-' + leaf;
export const fileOf = (all, leaf) => { const r = all[fileId(leaf)]; return r && !r.del ? r : { id: fileId(leaf), kind: 'file', leaf, status: '', sid: '', reached: {}, reachedId: {}, gfx: null, log: [] }; };
const logged = (f, what, who, today) => ({ ...f, log: [...arr(f.log), { what, by: str(who, 80), date: today }].slice(-50) });
/* Datenstatus einer Datei über die Kennung (sid) des Status in den Vorlagen; ältere Dateien nur über den Namen.
   So übersteht ein Umbenennen in den Vorlagen den Stand der Dateien */
export const statusOf = (tpl, f) => (f.sid && tpl.dataStatus.find(x => x.id === f.sid)) || (f.status && !f.sid && tpl.dataStatus.find(x => x.name === f.status)) || null;
export const statusName = (tpl, f) => { const x = statusOf(tpl, f); return x ? x.name : f.status || ''; };
const rankF = (tpl, f) => { const x = statusOf(tpl, f); return x ? tpl.dataStatus.indexOf(x) : -1; };
const reachedAt = (f, x) => (f.reachedId && f.reachedId[x.id]) || (f.reached && f.reached[x.name]) || null;
/* st: Datenstatus der Vorlagen ({ id, name }) oder leer */
export function setDataStatus(f, project, st, who, today) {
  const e = st && typeof st === 'object' ? st : null, name = e ? str(e.name, 120) : str(st, 120);
  const g = { ...copy(f), project, status: name, sid: e ? e.id : '', reached: { ...(f.reached || {}) }, reachedId: { ...(f.reachedId || {}) } };
  if (e && !g.reachedId[e.id]) g.reachedId[e.id] = today;
  if (name && !g.reached[name]) g.reached[name] = today;
  return logged(g, 'Datenstatus: ' + (name || '–'), who, today);
}
/* Wird ein Datenstatus gerade von einer Datei genutzt? (dann nicht löschbar) */
export const statusInUse = (all, x) => Object.values(all).some(r => r.kind === 'file' && !r.del && (r.sid ? r.sid === x.id : r.status && r.status === x.name));
/* Übergabe an die Grafik: Empfänger, Dringlichkeit (wird ein festes Datum), Notiz */
export function handover(f, project, o) {
  if (!str(o.to)) throw new Error('Bitte den Empfänger wählen.');
  const round = (f.gfx ? num(f.gfx.round) : 0) + 1;
  return logged({ ...copy(f), project, gfx: { state: 'give', to: str(o.to, 80), from: str(o.from, 80), ...urgOf(o), note: str(o.note, 500), at: o.today, round } },
    `Übergabe an ${str(o.to, 80)} (Runde ${round})`, o.from, o.today);
}
/* Grafik: Start (IN BEARBEITEN), Abschließen (ABNAHMEBEREIT); Redaktion: Übernehmen (REDAKTION) */
export function gfxStep(f, what, who, today) {
  if (!f.gfx) return null;
  const to = { start: 'work', done: 'ready', accept: 'back' }[what]; if (!to) return null;
  const gfx = { ...f.gfx, state: to, [what + 'At']: today, [what + 'By']: str(who, 80) };
  const text = { start: 'Grafik begonnen', done: 'Grafik abgeschlossen', accept: 'Von der Redaktion übernommen' }[what];
  return logged({ ...copy(f), gfx }, text, who, today);
}
/* Weitergabe unter Grafikern: Datei geht an eine andere Person, Termin und Dringlichkeit bleiben,
   die Datei steht wieder auf „übergeben“ (die neue Person startet selbst mit Übernehmen) */
export function passOn(f, o) {
  if (!f.gfx || !['give', 'work'].includes(f.gfx.state)) throw new Error('Diese Datei liegt gerade nicht bei der Grafik.');
  const to = str(o.to, 80); if (!to) throw new Error('Bitte die Person wählen.');
  if (to === f.gfx.to) throw new Error('Die Datei liegt schon bei ' + to + '.');
  const note = str(o.note, 500), gfx = { ...f.gfx, state: 'give', to, from: str(o.from, 80), note: note || f.gfx.note, at: o.today, passedFrom: f.gfx.to };
  return logged({ ...copy(f), gfx }, `Weitergegeben von ${f.gfx.to} an ${to}` + (note ? ': ' + str(note, 200) : ''), o.from, o.today);
}
/* Eigene Aufgabe der Grafik: mit keinem Projekt verknüpft; wird beim Erledigen gelöscht */
export function newTask(o) {
  if (!str(o.person)) throw new Error('Für wen ist die Aufgabe?');
  if (!str(o.title)) throw new Error('Bitte die Aufgabe benennen.');
  return { id: o.id && ID.test(o.id) ? o.id : uid(), kind: 'task', person: str(o.person, 80), title: str(o.title, 200), from: str(o.from, 80),
    ...(o.urgency === 'date' || !isDate(o.due) ? urgOf(o) : { urgency: URGENCY[o.urgency] ? o.urgency : 'week', due: o.due }), note: str(o.note, 500), created: isDate(o.today) ? o.today : null };
}
export const tasksOf = (all, person) => live(all, 'task').filter(t => t.person === person && linkOk(all, t));
/* Arbeitslast einer Person in der Grafik über alle Projekte; dazu ihre eigenen Aufgaben (Zeile mit task statt file) */
export function workload(all, person, today) {
  const out = { now: [], late: [], today: [], three: [], week: [], done: [] }, ps = Object.fromEntries(projects(all).map(p => [p.id, p]));
  const clk = all['c-' + person], cur = clk && !clk.del && clk.leaf;
  live(all, 'file').forEach(f => {
    const p = ps[f.project]; if (!p || !f.gfx || f.gfx.to !== person) return;
    const leaf = leaves(p).find(l => l.id === f.leaf); if (!leaf) return;
    const row = { project: p, leaf, file: f, due: f.gfx.due };
    if (f.gfx.state === 'ready' || f.gfx.state === 'back') { if (f.gfx.state === 'ready') out.done.push(row); return; }
    if (cur === f.leaf) out.now.push(row);
    else if (f.gfx.due < today) out.late.push(row);
    else if (f.gfx.due === today) out.today.push(row);
    else if (f.gfx.due <= addWorkdays(today, 3)) out.three.push(row);
    else out.week.push(row);
  });
  tasksOf(all, person).forEach(t => {
    const row = { task: t, due: t.due };
    if (t.due < today) out.late.push(row); else if (t.due === today) out.today.push(row); else if (t.due <= addWorkdays(today, 3)) out.three.push(row); else out.week.push(row);
  });
  const name = r => r.leaf ? r.leaf.path : r.task.title;
  Object.values(out).forEach(l => l.sort((a, b) => a.due.localeCompare(b.due) || name(a).localeCompare(name(b), 'de')));
  return out;
}

/* ----- Zeiterfassung -----
   Eintrag (kind 'time'): { project, leaf, person, role, start, end (ms, end null = läuft) } oder von Hand
   { project, leaf, person, role, minutes, date, manual: true } (Lektorat: Gesamtdauer, Name ist Pflicht).
   Uhr einer Person (kind 'clock', id 'c-' + Person): { person, project, leaf, role, entry, state: run | pause } */
export const minutesOf = (e, now) => e.manual ? num(e.minutes) : Math.max(0, Math.round(((e.end || now) - e.start) / 6e4));
export const clockOf = (all, person) => { const c = all['c-' + person]; return c && !c.del ? c : null; };
/* Play: beendet eine andere laufende Uhr derselben Person und startet einen neuen Eintrag. Gibt geänderte Datensätze zurück */
export function play(all, o, now) {
  if (!str(o.person)) throw new Error('Bitte zuerst oben „Ich bin …“ wählen.');
  if (!ROLES[o.role] || o.role === 'lek') throw new Error('Unbekannte Aufgabe.');
  const out = [], c = clockOf(all, o.person);
  if (c && c.state === 'run') { const e = all[c.entry]; if (e && !e.del && !e.end) out.push({ ...e, end: now }); }
  const entry = { id: uid(), kind: 'time', project: o.project, leaf: o.leaf, person: str(o.person, 80), role: o.role, start: now, end: null };
  out.push(entry, { id: 'c-' + entry.person, kind: 'clock', person: entry.person, project: o.project, leaf: o.leaf, role: o.role, entry: entry.id, state: 'run' });
  return out;
}
/* Pause: Eintrag endet, die Datei bleibt „gerade in Arbeit“; Stop: Eintrag endet, die Uhr ist frei. end: z. B. nachgetragene Uhrzeit */
export function halt(all, person, how, now, end) {
  const c = clockOf(all, person); if (!c) return [];
  const out = [], e = all[c.entry];
  if (c.state === 'run' && e && !e.del && !e.end) out.push({ ...e, end: Math.max(e.start + 6e4, Math.min(now, num(end) || now)) });
  out.push(how === 'pause' ? { ...c, state: 'pause' } : { ...c, del: true });
  return out;
}
/* Läuft seit mehr als CLOCK_LIMIT_H Stunden: die App fragt „Wann hast du aufgehört?“ */
export const forgotten = (all, person, now) => { const c = clockOf(all, person), e = c && c.state === 'run' && all[c.entry]; return !!(e && !e.end && now - e.start > CLOCK_LIMIT_H * 36e5); };
export function manualEntry(o) {
  if (!str(o.person)) throw new Error('Bitte angeben, wer einträgt.');
  if (!(num(o.minutes) > 0)) throw new Error('Bitte eine Dauer eintragen.');
  return { id: uid(), kind: 'time', project: o.project, leaf: o.leaf, person: str(o.person, 80), role: ROLES[o.role] ? o.role : 'lek', minutes: Math.round(num(o.minutes)), date: isDate(o.date) ? o.date : null, manual: true };
}
/* Zeit von Hand nachtragen (Von–Bis); start/end in ms. Höchstens 24 Stunden je Eintrag */
export function pastEntry(o) {
  if (!str(o.person)) throw new Error('Bitte angeben, für wen die Zeit gilt.');
  if (!['red', 'gfx'].includes(o.role)) throw new Error('Bitte Redaktion oder Grafik wählen.');
  if (!(num(o.start) > 0) || !(num(o.end) > num(o.start))) throw new Error('„Bis“ muss nach „Von“ liegen.');
  if (num(o.end) - num(o.start) > 24 * 36e5) throw new Error('Ein Eintrag darf höchstens 24 Stunden lang sein.');
  return { id: uid(), kind: 'time', project: o.project, leaf: o.leaf, person: str(o.person, 80), role: o.role, start: num(o.start), end: num(o.end), added: { by: str(o.by, 80), date: isDate(o.today) ? o.today : null } };
}
/* Dauer lesen: „1:30“ (Stunden:Minuten), „1,5“ (Stunden) oder „90 min“; Ergebnis in Minuten, null bei leer, NaN bei Unsinn */
export function parseDuration(text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/\s*h$/, '');
  if (!t) return null;
  let m = /^(\d{1,3}):([0-5]\d)$/.exec(t); if (m) return +m[1] * 60 + +m[2];
  m = /^(\d{1,4})\s*min$/.exec(t); if (m) return +m[1];
  m = /^\d{1,3}([.,]\d{1,2})?$/.exec(t); if (m) return Math.round(parseFloat(t.replace(',', '.')) * 60);
  return NaN;
}
/* Minuten als „2:05 h“ */
export const fmtMinutes = m => { const v = Math.max(0, Math.round(num(m))); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0') + ' h'; };
/* Einen Eintrag ändern: merkt, wer wann geändert hat */
export const editEntry = (e, patch, who, today) => ({ ...e, ...patch, changed: { by: str(who, 80), date: today } });
export const timeEntries = (all, projectId) => live(all, 'time').filter(e => e.project === projectId);
/* Summen eines Projekts: je Blatt und Aufgabe, je Hauptpunkt (Summe der Unterpunkte und eigene Zeiten „ohne Unterpunkt“),
   je Aufgabe gesamt und je Person und Aufgabe */
export function timeSums(all, p, now) {
  const leafs = {}, items = {}, roles = { red: 0, gfx: 0, lek: 0 }, people = {}, own = {};
  const itemOf = {}; p.groups.forEach(g => g.items.forEach(i => { itemOf[i.id] = i.id; i.subs.forEach(s => { itemOf[s.id] = i.id; }); }));
  timeEntries(all, p.id).forEach(e => {
    const m = minutesOf(e, now), r = ROLES[e.role] ? e.role : 'red', it = itemOf[e.leaf];
    roles[r] += m;
    const key = r + '|' + e.person; people[key] = (people[key] || 0) + m;
    (leafs[e.leaf] = leafs[e.leaf] || { red: 0, gfx: 0, lek: 0 })[r] += m;
    if (it) {
      (items[it] = items[it] || { red: 0, gfx: 0, lek: 0 })[r] += m;
      const hasSubs = p.groups.some(g => g.items.some(i => i.id === it && i.subs.length));
      if (e.leaf === it && hasSubs) (own[it] = own[it] || { red: 0, gfx: 0, lek: 0 })[r] += m;
    }
  });
  return { leafs, items, own, roles, people: Object.entries(people).map(([k, m]) => ({ role: k.split('|')[0], person: k.slice(k.indexOf('|') + 1), minutes: m })) };
}
export const hours = m => Math.round(num(m) / 6) / 10;

/* ----- Milestone-Management ----- */
/* Gespräch (kind 'talk', id 't-' + Projekt): noticed (Kenntnis genommen), needed (Gespräch nötig) mit Stand der Dateien
   und dem Milestone zu diesem Zeitpunkt. Überfällig, sobald danach eine Datei im Datenstatus weiterrückt oder der Milestone wechselt. */
export const talkOf = (all, projectId) => { const t = all['t-' + projectId]; return t && !t.del ? t : null; };
export const progress = (all, p, tpl) => Object.fromEntries(leaves(p).map(l => [l.id, rankF(tpl, fileOf(all, l.id))]));
export function talk(all, p, tpl, what, who, today) {
  const t = { id: 't-' + p.id, kind: 'talk', project: p.id, ...(talkOf(all, p.id) || {}) };
  if (what === 'noticed') return { ...t, noticed: { by: str(who, 80), date: today } };
  if (what === 'needed') return { ...t, needed: { by: str(who, 80), date: today, files: progress(all, p, tpl), milestone: p.milestone.name } };
  if (what === 'held') { const n = { ...t, held: { by: str(who, 80), date: today } }; delete n.needed; return n; }
  return null;
}
export function talkState(all, p, tpl) {
  const t = talkOf(all, p.id); if (!t || !t.needed) return { state: t && t.noticed ? 'noticed' : 'none', talk: t };
  const now = progress(all, p, tpl), was = t.needed.files || {};
  const moved = Object.entries(now).filter(([k, v]) => v > (k in was ? was[k] : -1)).length;
  return { state: moved || p.milestone.name !== t.needed.milestone ? 'overdue' : 'needed', moved, talk: t };
}
/* Wann ein Timeline-Abschnitt tatsächlich begonnen hat: Milestone mit step (Tag des Erreichens) oder Datenstatus mit step
   (erste Datei, mit all: letzte aller Dateien). { red: '2026-12-01', gfx: … } */
export function timelineEvents(all, p, tpl) {
  const out = {}, st = {}, ls = leaves(p), files = ls.map(l => fileOf(all, l.id)), r = reachedMs(all, p, tpl);
  tpl.dataStatus.forEach((s, k) => {
    if (!s.step || !ls.length) return;
    /* erreicht: dieser Status oder ein späterer; Tag: frühester eingetragener Tag ab diesem Status (erste Datei) */
    const days = files.map(f => { const d = tpl.dataStatus.slice(k).map(x => reachedAt(f, x)).filter(isDate).sort(); return rankF(tpl, f) >= k ? d[0] || null : null; });
    const hit = days.filter(Boolean).sort();
    if (hit.length) st[s.step] = hit[0];
  });
  /* ein Milestone geht vor; ein nur übersprungener nicht vor dem Datenstatus */
  MS_FIXED.forEach(([key, , step]) => { if (step && r.dates[key] && !(r.src[key] === 'skipped' && st[step])) out[step] = r.dates[key]; });
  Object.entries(st).forEach(([k, v]) => { if (!out[k]) out[k] = v; });
  return out;
}
/* Tatsächliche Termine eines Projekts mit Herkunft, für die Projektansicht: [{ step, date, src, applied, note }].
   src: hand (Milestone von Hand), status (Datenstatus), start (Datenerhalt), skipped (übersprungen).
   Approval wird nur angezeigt (der Abgabetermin bleibt Plan). game: Spiel der Timeline */
export const SHOW_ONLY = ['appr'];
export function actualDates(all, p, tpl, game) {
  const ev = timelineEvents(all, p, tpl), r = reachedMs(all, p, tpl), items = (game && game.items) || [];
  const fromMs = Object.fromEntries(MS_FIXED.filter(x => x[2]).map(x => [x[2], x[0]]));
  const ORDER = ['trans', 'red', 'gfx', 'qa', 'appr', 'prod', 'transit', 'arr', 'rel'];
  return ORDER.filter(st => ev[st]).map(st => {
    const src = fromMs[st] && r.dates[fromMs[st]] === ev[st] ? r.src[fromMs[st]] : 'status', it = items.find(x => x.type === st);
    const prev = ['gfx', 'qa'].includes(st) ? items.find(x => x.type === 'red') : null;
    const early = it && prev && ev[st] < prev.start;
    return { step: st, date: ev[st], src, plan: it ? it.start : null, applied: !SHOW_ONLY.includes(st) && !early && !!it && it.start === ev[st],
      note: SHOW_ONLY.includes(st) ? 'nur angezeigt, der Plan bleibt' : early ? 'liegt vor dem Beginn der Redaktion: nicht übernommen' : '' };
  });
}
/* Termine aus dem Spiel der Timeline: Beginn der Abschnitte, Abgabetermin, verbleibende Werktage */
export function gameDates(game, today) {
  const it = (game && game.items) || [], at = t => it.find(x => x.type === t);
  const row = (n, d) => d ? { n, date: d, left: workdaysUntil(today, d) } : null;
  const end = t => at(t) ? at(t).end : null;
  return [row('Ende Übersetzung', end('trans')), row('Ende Redaktion', end('red')), row('Ende Grafik & Lektorat', end('gfx')), row('Ende QA', end('qa')), row('Abgabetermin', at('appr') ? at('appr').start : game && game.printDate)].filter(Boolean);
}
/* Archiv: Gesamtzeit je Redakteur und je Grafiker, Lektorat-Einträge mit Namen */
export function archiveSummary(all, p, now) {
  const s = timeSums(all, p, now);
  return {
    red: s.people.filter(x => x.role === 'red'), gfx: s.people.filter(x => x.role === 'gfx'),
    lek: timeEntries(all, p.id).filter(e => e.role === 'lek').map(e => ({ person: e.person, minutes: minutesOf(e, now), date: e.date || null, leaf: (leaves(p).find(l => l.id === e.leaf) || {}).path || '' })),
    totals: s.roles
  };
}

/* ----- Archiv bei Release: Excel mit allen Projektinfos, danach aus den Ansichten (archived) -----
   Laufende Uhren am Projekt verhindern das Archivieren (sonst fehlte Zeit im Excel). */
export const runningClocks = (all, projectId) => live(all, 'clock').filter(c => c.project === projectId);
const LOGS = { send: 'verschickt', recall: 'zurückgeholt', back: 'Rückfrage', done: 'erledigt', hand: 'von Hand abgehakt', reopen: 'wieder geöffnet' };
const dmy = d => /^\d{4}-\d\d-\d\d$/.test(d || '') ? d.slice(8) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '';
export function archiveSheets(all, p, tpl, now, today) {
  const sum = archiveSummary(all, p, now), b = budget(all, p, now), s = timeSums(all, p, now);
  const h = m => ({ c: Math.round(num(m) / 6) / 10, fmt: 'num' }), H = t => ({ head: t });
  const R = { red: 'Redaktion', gfx: 'Grafik', lek: 'Lektorat' };
  const info = [[{ c: 'Projektarchiv: ' + p.game.name, st: 'title' }], [],
    ['Spiel', p.game.name], ['Spielfamilie', p.game.family ? 'FG' + p.game.family : ''], ['Projektart', PROJECT_KINDS[p.type] || ''],
    ['Projektleitung', p.leader], ['Übersetzung', p.translator], ['Grafik', p.designer],
    ['Datenerhalt', { date: p.orderDate }], ['Angelegt', { date: p.created }], ['Archiviert', { date: today }],
    ['Ablauf', p.flow.name], ['Letzter Milestone', msName(tpl, p.milestone)], ['seit', { date: p.milestone.date }], [],
    [{ c: 'Zeiten gegen Schätzung (Stunden)', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }],
    [H('Bereich'), H('Verbraucht'), H('Schätzung'), H('Anteil')],
    ...b.map(x => [x.role === 'red' ? 'Redaktion (mit Lektorat)' : 'Grafik', h(x.minutes), x.estimate ? { c: x.estimate, fmt: 'num' } : 'fehlt', x.share === null ? '' : { c: x.share, fmt: 'pct' }]),
    ...groupBudgets(all, p, now).flatMap(gb => gb.rows.map(x => [`${gb.group.name}: ${x.role === 'red' ? 'Redaktion (mit Lektorat)' : 'Grafik'}`, h(x.minutes), x.estimate ? { c: x.estimate, fmt: 'num' } : 'fehlt', x.share === null ? '' : { c: x.share, fmt: 'pct' }])),
    [], [{ c: 'Milestones', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }], [H('Milestone'), H('Datum'), H('gesetzt von')],
    ...arr(p.milestones).map(m => [msName(tpl, m), { date: m.date }, m.by || '']),
    [], [{ c: 'Änderungen der Schätzung', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }], [H('Bereich'), H('von'), H('auf'), H('Datum'), H('wer')],
    ...arr(p.estimateLog).map(e => [(e.group ? e.group + ': ' : '') + (R[e.role] || e.role), e.from === null || e.from === undefined ? '' : { c: e.from, fmt: 'num' }, { c: e.to, fmt: 'num' }, { date: e.date }, e.by || ''])];
  const people = [[H('Person'), H('Aufgabe'), H('Stunden')],
    ...sum.red.map(x => [x.person, 'Redaktion', h(x.minutes)]), ...sum.gfx.map(x => [x.person, 'Grafik', h(x.minutes)]),
    [], [{ c: 'Lektorat', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }, { c: '', st: 'sec' }], [H('eingetragen von'), H('Datei'), H('Datum'), H('Stunden')],
    ...sum.lek.map(x => [x.person, x.leaf, { date: x.date }, h(x.minutes)]),
    [], [{ c: 'Summe', st: 'tot' }, { c: '', st: 'tot' }, { c: '', st: 'tot' }, { c: Math.round((sum.totals.red + sum.totals.gfx + sum.totals.lek) / 6) / 10, fmt: 'num', st: 'tot' }]];
  const files = [[H('Datei'), H('Datenstatus'), ...tpl.dataStatus.map(x => H(x.name)), H('Grafik-Runden'), H('Redaktion h'), H('Grafik h'), H('Lektorat h')],
    ...leaves(p).map(l => { const f = fileOf(all, l.id), t = s.leafs[l.id] || { red: 0, gfx: 0, lek: 0 };
      return [l.path, statusName(tpl, f), ...tpl.dataStatus.map(x => ({ date: reachedAt(f, x) })), f.gfx ? f.gfx.round : '', h(t.red), h(t.gfx), h(t.lek)]; })];
  const logText = t => arr(t.log).map(e => `${dmy(e.date)} ${LOGS[e.what] || e.what}${e.what === 'send' && e.to ? ' an ' + e.to : ''}${e.what === 'back' && e.to ? ' an ' + e.to : ''} (${e.by || '?'})${e.note ? ': ' + e.note : ''}`).join(' · ');
  const flow = [[H('Phase'), H('Schritt'), H('erledigt'), H('von'), H('Weg'), H('zuständig'), H('Verlauf')],
    ...p.flow.phases.flatMap(ph => ph.tasks.map(t => [ph.name, t.name, { date: t.done ? t.done.date : null }, t.done ? t.done.by || '' : '',
      t.to ? (t.done ? (t.done.hand ? 'von Hand abgehakt' : 'von der Person erledigt') : t.send ? 'unterwegs' : t.back ? 'Rückfrage' : 'offen') : '', t.to ? roleName(t.to) : '', logText(t)]))];
  return [{ name: 'Projekt', cols: [34, 22, 14, 12], rows: info, freeze: false },
    { name: 'Zeiten je Person', cols: [26, 44, 14, 12], rows: people },
    { name: 'Dateien', cols: [48, 22, ...tpl.dataStatus.map(() => 13), 13, 12, 12, 12], rows: files },
    { name: 'Ablauf', cols: [26, 50, 13, 16, 22, 14, 90], rows: flow }];
}
export const archived = (p, today) => ({ ...copy(p), archived: today });
