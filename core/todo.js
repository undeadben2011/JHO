/* To-Dos (Ben, 03.12.2026): eigene und vergebene Aufgaben, Eingang mit Bestätigen, Rückfrage mit Verlauf, Wiederholung.
   Datensatz kind 'todo' im Ordner „Projektmanagement“:
   { id, kind, text, to, from, due, ref: { type, id, name } | null, prio, note, repeat: { unit, n } | null,
     state: new (wartet im Eingang von „with“) | open | ask (Rückfrage, liegt bei „with“) | done, with, askBy, log: [{ by, at, what, text }], created, doneAt }
   Dazu gespiegelt (nicht gespeichert): Grafik-Dateien und offene Ablauf-Aufgaben aus dem Projektmanagement. */
import { addDays, isDate, uid } from './basis.js';
import { addWorkdays, clockOf, leaves, minutesOf, projects, workload } from './pm.js';

const str = (v, max = 300) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const copy = o => JSON.parse(JSON.stringify(o));
export const REPEAT_UNITS = { day: 'täglich', workday: 'werktags', week: 'wöchentlich', month: 'monatlich', year: 'jährlich' };
export const KEEP_DONE_DAYS = 90;

const entry = (by, now, what, text) => ({ by: str(by, 80), at: now, what, ...(str(text, 2000) ? { text: str(text, 2000) } : {}) });
const normRepeat = r => r && REPEAT_UNITS[r.unit] ? { unit: r.unit, n: Math.max(1, Math.min(99, Math.round(Number(r.n) || 1))) } : null;

/* Tags (Ben, 08.12.2026): freie Schlagwörter wie „Messe26“; getrennt mit Komma oder „#“, ohne Unterschied nach Groß-/Kleinschreibung */
export const tagKey = t => String(t || '').toLocaleLowerCase('de').replace(/\s+/g, '');
export function normTags(v) {
  const out = [], src = Array.isArray(v) ? v : String(v || '').replace(/#/g, ',').split(/[,;\n]+/);
  src.forEach(x => { const t = str(String(x).replace(/\s+/g, ' '), 30); if (t && !out.some(y => tagKey(y) === tagKey(t))) out.push(t); });
  return out.slice(0, 8);
}
/* Passt ein Eintrag der Liste zum Tag? To-Do: Tag oder Bezug auf das Launch-Planer-Projekt; Aufgabe aus dem Launch-Planer: Projektname */
export function tagHit(x, key) {
  if (!key) return true;
  if (x.todo) return (x.todo.tags || []).some(t => tagKey(t) === key) || !!(x.todo.ref && x.todo.ref.type === 'lp' && tagKey(x.todo.ref.name) === key);
  /* auch neue Launch-Planer-Aufgaben im Eingang (lpnew) */
  if (x.pm && (x.pm.type === 'lp' || x.pm.type === 'lpnew')) return tagKey(x.pm.task.project) === key;
  return false;
}
/* Launch-Planer-Projekte aus den gespiegelten Aufgaben (für den Bezug) */
export const lpProjects = all => [...new Set(Object.values(all).filter(r => r.kind === 'lptask' && !r.del && r.project).map(r => r.project))].sort((a, b) => a.localeCompare(b, 'de'));
export function newTodo(o, now) {
  const text = str(o.text, 200); if (!text) throw new Error('Was ist zu tun?');
  const to = str(o.to, 80) || str(o.from, 80); if (!to) throw new Error('Für wen ist das To-Do?');
  const from = str(o.from, 80); if (!from) throw new Error('Bitte anmelden.');
  if (o.due && !isDate(o.due)) throw new Error('Bitte ein gültiges Datum eintragen.');
  const repeat = normRepeat(o.repeat); if (repeat && !o.due) throw new Error('Ein wiederkehrendes To-Do braucht ein Fälligkeitsdatum.');
  const own = to === from;
  return { id: uid(), kind: 'todo', text, to, from, due: o.due || '', ref: o.ref && str(o.ref.id, 60) ? { type: str(o.ref.type, 20), id: str(o.ref.id, 60), name: str(o.ref.name, 120) } : null,
    prio: !!o.prio, note: str(o.note, 8000), repeat, tags: normTags(o.tags), state: own ? 'open' : 'new', with: to, askBy: '', created: now,
    ...(o.pm && str(o.pm.project, 60) && str(o.pm.task, 60) ? { pm: { project: str(o.pm.project, 60), task: str(o.pm.task, 60) } } : {}),
    log: [entry(from, now, own ? 'create' : 'give', o.note)] };
}
/* Ändern (Text, für, fällig, Bezug, wichtig, Notiz, Wiederholung); geht es an eine andere Person, landet es dort im Eingang */
export function editTodo(t, o, who, now) {
  const q = { ...copy(t), text: str(o.text, 200) || t.text, due: o.due === undefined ? t.due : (isDate(o.due) ? o.due : ''), prio: o.prio === undefined ? t.prio : !!o.prio,
    note: o.note === undefined ? t.note : str(o.note, 8000), ref: o.ref === undefined ? t.ref : o.ref, repeat: o.repeat === undefined ? t.repeat : normRepeat(o.repeat), tags: o.tags === undefined ? (t.tags || []) : normTags(o.tags) };
  if (q.repeat && !q.due) throw new Error('Ein wiederkehrendes To-Do braucht ein Fälligkeitsdatum.');
  const to = str(o.to, 80);
  if (to && to !== t.to) { q.to = to; q.with = to; q.state = to === who ? 'open' : 'new'; q.askBy = ''; q.log.push(entry(who, now, 'move', `an ${to}`)); }
  else q.log.push(entry(who, now, 'edit'));
  return q;
}
export function confirmTodo(t, who, now) { return { ...copy(t), state: 'open', with: t.to, askBy: '', log: [...t.log, entry(who, now, 'confirm')] }; }
/* Rückfrage: geht an die andere Seite (Empfänger ↔ Absender) */
export function askTodo(t, who, text, now) {
  if (!str(text)) throw new Error('Bitte die Rückfrage aufschreiben.');
  const target = who === t.to ? t.from : t.to;
  if (!target || target === who) throw new Error('Bei einem eigenen To-Do gibt es niemanden zum Fragen.');
  return { ...copy(t), state: 'ask', with: target, askBy: who, log: [...t.log, entry(who, now, 'ask', text)] };
}
/* Antwort: zurück zu dem, der gefragt hat; dort im Eingang zum Bestätigen */
export function answerTodo(t, who, text, now) {
  if (!str(text)) throw new Error('Bitte die Antwort aufschreiben.');
  const back = t.askBy && t.askBy !== who ? t.askBy : who === t.to ? t.from : t.to;
  return { ...copy(t), state: 'new', with: back, askBy: '', answered: true, log: [...t.log, entry(who, now, 'answer', text)] };
}
export function commentTodo(t, who, text, now) {
  if (!str(text)) throw new Error('Bitte einen Kommentar schreiben.');
  return { ...copy(t), log: [...t.log, entry(who, now, 'comment', text)] };
}
/* Nächster Termin einer Wiederholung (vom bisherigen Termin aus; der Monatstag bleibt, wo möglich) */
export function nextDue(due, repeat) {
  const r = normRepeat(repeat); if (!r || !isDate(due)) return '';
  if (r.unit === 'day') return addDays(due, r.n);
  if (r.unit === 'workday') return addWorkdays(addDays(due, 1), r.n - 1);
  if (r.unit === 'week') return addDays(due, 7 * r.n);
  const [y, m, d] = due.split('-').map(Number), months = r.unit === 'month' ? r.n : 12 * r.n;
  const t = (m - 1) + months, ny = y + Math.floor(t / 12), nm = t % 12, last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/* Erledigt: bei Wiederholung entsteht das nächste To-Do (gleich bestätigt) */
export function doneTodo(t, who, today, now) {
  const done = { ...copy(t), state: 'done', with: t.to, askBy: '', doneAt: today, log: [...t.log, entry(who, now, 'done')] };
  if (!t.repeat) return [done];
  const next = { ...copy(t), id: uid(), state: 'open', with: t.to, askBy: '', answered: false, due: nextDue(t.due, t.repeat), created: now, doneAt: undefined,
    log: [entry(who, now, 'repeat', `Wiederholung von ${t.due}`)] };
  delete next.doneAt; delete done.repeat;
  return [done, next];
}
export function reopenTodo(t, who, now) { const q = { ...copy(t), state: 'open', with: t.to, log: [...t.log, entry(who, now, 'reopen')] }; delete q.doneAt; return q; }

export const todos = all => Object.values(all).filter(r => r.kind === 'todo' && !r.del);
/* Erledigte, die älter als 90 Tage sind: werden aus dem Ordner gelöscht */
/* To-Dos aus dem Jour fixe bleiben bis zum Jahresarchiv */
export const purgeable = (all, today) => todos(all).filter(t => !t.jf && t.state === 'done' && isDate(t.doneAt) && t.doneAt < addDays(today, -KEEP_DONE_DAYS));

/* Ende der laufenden Woche (Sonntag) */
const weekEnd = today => { const d = new Date(today + 'T00:00:00Z').getUTCDay(); return addDays(today, d === 0 ? 0 : 7 - d); };
/* Stufen: überfällig, heute, diese Woche, nächste 4 Wochen (bis Sonntag der vierten Woche danach), später, ohne Termin */
export const monthEnd = today => addDays(weekEnd(today), 28);
const bucket = (due, today) => !due ? 'nodate' : due < today ? 'late' : due === today ? 'today' : due <= weekEnd(today) ? 'week' : due <= monthEnd(today) ? 'month' : 'later';

/* Spiegel aus dem Projektmanagement für eine Person:
   - Eingang: Dateien, die die Grafik abnahmebereit gemeldet hat (für den, der sie übergeben hat), und neu übergebene Dateien (für die Grafik)
   - Grafik-Dateien in Arbeit (nach Termin) und eigene Grafik-Aufgaben
   - offene Ablauf-Aufgaben der aktuellen Phase in Projekten, in denen die Person Projektleitung oder Übersetzung hat */
/* „Spiel › Pfad“; beginnt der Pfad mit dem Spielnamen (Produktgruppe gleich Spiel), nicht doppelt */
export const fileTitle = (p, leaf) => { const g = p.game.name, path = leaf.path || leaf.name || ''; return path.startsWith(g + ' › ') ? g + ' › ' + path.slice(g.length + 3) : g + ' › ' + path; };
/* Datensatz „Aufgabe aus dem Launch-Planer übernommen“ (je Aufgabe und Person) */
export const lpAccId = taskId => ('lpacc-' + taskId).slice(0, 60);
export const lpAccept = (task, who, now) => ({ id: lpAccId(task.id), kind: 'lpacc', task: task.id, who, at: now });
export function pmMirror(all, me, today) {
  const out = { inbox: [], dated: [], flow: [], early: [] }; if (!me) return out;
  const ps = Object.fromEntries(projects(all).map(p => [p.id, p]));
  Object.values(all).filter(r => r.kind === 'file' && !r.del && r.gfx).forEach(f => {
    const p = ps[f.project]; if (!p) return; const leaf = leaves(p).find(l => l.id === f.leaf); if (!leaf) return;
    const base = { project: p, leaf, file: f, title: fileTitle(p, leaf) };
    if (f.gfx.state === 'ready' && f.gfx.from === me) out.inbox.push({ ...base, type: 'accept', at: f.gfx.doneAt || f.gfx.at, by: f.gfx.doneBy || f.gfx.to });
    if (f.gfx.state === 'give' && f.gfx.to === me) out.inbox.push({ ...base, type: 'gfxnew', at: f.gfx.at, by: f.gfx.from, due: f.gfx.due });
  });
  const wl = workload(all, me, today), clk = all['c-' + me], cur = clk && !clk.del && clk.leaf;
  ['now', 'late', 'today', 'three', 'week'].forEach(k => wl[k].forEach(r => {
    if (r.task) return out.dated.push({ type: 'gfxtask', task: r.task, title: r.task.title, due: r.task.due });
    if (r.file.gfx.state === 'give') return;
    out.dated.push({ type: 'gfx', project: r.project, leaf: r.leaf, file: r.file, title: fileTitle(r.project, r.leaf), due: r.due, running: cur === r.leaf.id });
  }));
  /* Aufgaben aus dem Launch-Planer (Datei launch-planer.json im Ordner, nur lesend; abgehakt wird im Launch-Planer) */
  /* Ben, 13.12.2026: Eine Aufgabe taucht auf, sobald sie begonnen werden kann (Start), und zeigt ihre Deadline. Sie kommt erst in den Eingang;
     wer sie aktiv übernimmt (Datensatz lpacc), hat sie in der Woche bzw. im Monat nach Fälligkeit. Vor dem Start: nur unter „Startet später“. */
  Object.values(all).filter(r => r.kind === 'lptask' && !r.del && r.owner === me && isDate(r.due)).forEach(r => {
    const start = isDate(r.start) ? r.start : addDays(r.due, -7), m = { type: 'lp', task: r, title: `${r.project} › ${r.name}`, due: r.due, start: r.start };
    const acc = all[lpAccId(r.id)];
    if (acc && !acc.del && acc.who === me) out.dated.push(m);
    else if (start <= today) out.inbox.push({ ...m, type: 'lpnew', at: start });
    else out.early.push({ ...m, start, early: true });
  });
  /* Aufgaben aus der App „Protokolle“ (Datei protokolle.json im Ordner, nur lesend; bestätigt wird in den Protokollen) */
  Object.values(all).filter(r => r.kind === 'prtask' && !r.del && r.owner === me && isDate(r.due)).forEach(r =>
    out.dated.push({ type: 'pr', task: r, title: r.title, due: r.due }));
  /* Projekte mit offenen Ablauf-Aufgaben nur als Kachel (Ben, 03.12.); abgehakt wird im Projektmanagement */
  projects(all).filter(p => p.leader === me || p.translator === me).forEach(p => {
    const ph = (p.flow.phases || []).find(x => x.tasks.some(t => !t.done)); if (!ph) return;
    out.flow.push({ type: 'flow', project: p, phase: ph, open: ph.tasks.filter(t => !t.done).length, all: (p.flow.phases || []).reduce((n, x) => n + x.tasks.filter(t => !t.done).length, 0) });
  });
  return out;
}

/* Liste einer Person: Eingang, nach Termin, ohne Termin, wartet auf Antwort; mirror: Ergebnis von pmMirror;
   extra: { team, lead (Person leitet das Team), auto (automatische To-Dos, schon gefiltert auf offen) } */
export function myList(all, me, today, mirror, extra = {}) {
  const L = { inbox: [], late: [], today: [], week: [], month: [], later: [], nodate: [], pm: [], waiting: [], team: [], early: [] };
  const lateTeam = t => !!t.teamSince && addWorkdays(t.teamSince, 1) < today;
  todos(all).forEach(t => {
    if (t.state === 'done') return;
    /* Antrag auf eine neue Deadline: liegt bei dem, der das To-Do vergeben hat */
    if (t.move && t.from === me && t.to !== me) L.inbox.push({ todo: t, move: true });
    /* Team-Eingang: unverteilte To-Dos des eigenen Teams; nach einem Werktag bei der Leitung im Eingang */
    if (t.state === 'team') { if (!extra.team || t.team !== extra.team) return; const late = lateTeam(t);
      return (extra.lead && late ? L.inbox : L.team).push({ todo: t, due: t.due, teamLate: late }); }
    if (t.with === me && (t.state === 'new' || t.state === 'ask')) return L.inbox.push({ todo: t });
    if (t.to === me && t.state === 'open') return L[bucket(t.due, today)].push({ todo: t, due: t.due });
    if (t.state === 'ask' && t.askBy === me) return L.waiting.push({ todo: t });
  });
  (extra.auto || []).forEach(a => {
    if (a.to === me) return L[bucket(a.due, today)].push({ auto: a, due: a.due });
    if (!a.to && a.team && extra.team && String(a.team).split(',').includes(extra.team)) L.team.push({ auto: a, due: a.due });
  });
  if (mirror) {
    mirror.inbox.forEach(m => L.inbox.push({ pm: m }));
    mirror.dated.forEach(m => L[bucket(m.due, today)].push({ pm: m, due: m.due }));
    mirror.flow.forEach(m => L.pm.push({ pm: m }));
    (mirror.early || []).forEach(m => L.early.push({ pm: m, due: m.due }));
  }
  const title = x => x.todo ? x.todo.text : x.auto ? x.auto.text : x.pm.title;
  ['late', 'today', 'week', 'month', 'later'].forEach(k => L[k].sort((a, b) => a.due.localeCompare(b.due) || (b.todo && b.todo.prio ? 1 : 0) - (a.todo && a.todo.prio ? 1 : 0) || title(a).localeCompare(title(b), 'de')));
  L.nodate.sort((a, b) => title(a).localeCompare(title(b), 'de'));
  return L;
}
/* Zahl am Menüpunkt: Eingang, Überfälliges und heute Fälliges */
export const badgeCount = L => L.inbox.length + L.late.length + L.today.length + L.team.filter(x => x.teamLate).length;
/* Von mir an andere vergeben (offen) */
export const givenBy = (all, me) => todos(all).filter(t => t.from === me && t.to !== me && t.state !== 'done').sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
/* Offene To-Dos je Person (für die Team-Übersicht) */
/* Offene To-Dos je Person mit Termin: diese Woche (mit Überfälligem) und die nächsten 4 Wochen; Späteres und ohne Termin zählen nicht */
export function dueCounts(all, today) {
  const n = {}, we = weekEnd(today), me = monthEnd(today);
  todos(all).filter(t => t.state !== 'done' && t.state !== 'team' && t.due).forEach(t => {
    const c = n[t.to] || (n[t.to] = { week: 0, month: 0 });
    if (t.due <= we) c.week++; else if (t.due <= me) c.month++;
  });
  return n;
}
export function openCounts(all) {
  const n = {}; todos(all).filter(t => t.state !== 'done').forEach(t => { n[t.to] = (n[t.to] || 0) + 1; }); return n;
}
/* Wer darf ein To-Do ändern oder löschen: Absender, Empfänger, Admin */
export const mayEdit = (t, me, admin) => !!admin || t.from === me || t.to === me;
/* Umbenennen einer Person: alle To-Dos mitziehen */
export function renameInTodos(all, from, to) {
  return todos(all).filter(t => [t.to, t.from, t.with, t.askBy].includes(from)).map(t => {
    const q = copy(t); ['to', 'from', 'with', 'askBy'].forEach(k => { if (q[k] === from) q[k] = to; }); return q;
  });
}
/* Ablauf-Aufgabe des Projektmanagements, aus der ein To-Do entstand (null, wenn es sie nicht mehr gibt) */
export function flowTask(all, t) {
  const p = t && t.pm && all[t.pm.project]; if (!p || p.del || !p.flow) return null;
  for (const ph of p.flow.phases) { const x = ph.tasks.find(k => k.id === t.pm.task); if (x) return { project: p, phase: ph, task: x }; }
  return null;
}
/* Offenes To-Do zu einer Ablauf-Aufgabe (für den Knopf im Ablauf) */
export const todoForTask = (all, projectId, taskId) => todos(all).find(t => t.pm && t.pm.project === projectId && t.pm.task === taskId && t.state !== 'done') || null;
/* Eigene Uhr für das App-Symbol: { state: run | pause, text (Abzeichen), title (Fenstertitel) } oder null */
export function clockInfo(all, me, now, app) {
  const c = me && clockOf(all, me); if (!c || !['run', 'pause'].includes(c.state)) return null;
  const p = all[c.project], leaf = p && !p.del && p.flow ? leaves(p).find(l => l.id === c.leaf) : null;
  const what = p && p.game ? fileTitle(p, leaf || { path: '' }).replace(/ › $/, '') : '';
  if (c.state === 'pause') return { state: 'pause', text: 'Ⅱ', title: `Ⅱ Pause${what ? ' – ' + what : ''} – ${app}` };
  const e = all[c.entry], m = e ? minutesOf(e, now) : 0, t = Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
  return { state: 'run', text: t, title: `⏱ ${t} läuft${what ? ' – ' + what : ''} – ${app}` };
}
export const LOG_TEXT = { team: 'an das Team', claim: 'übernommen', create: 'angelegt', give: 'vergeben', confirm: 'bestätigt', ask: 'Rückfrage', answer: 'Antwort', comment: 'Kommentar', done: 'erledigt', reopen: 'wieder geöffnet', edit: 'geändert', move: 'weitergegeben', repeat: 'neu angelegt (Wiederholung)', moved: 'Deadline verschoben', moveask: 'neue Deadline beantragt', moveok: 'neue Deadline bestätigt', moveno: 'neue Deadline abgelehnt' };
