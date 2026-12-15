/* Jour fixe (Ben, 09.12.2026): tägliche Besprechung je Abteilung und der Leitung.
   Gespeichert in der eigenen Datei jf-<Kennung>.json im Ordner „Projektmanagement“ (siehe isJfRec):
   - kind 'jf': Thema eines JF
     { id, kind, board (Team oder 'Leitung'), type: topic | plan, text, note, from, created (Tag),
       state: open | done | drop | todo (Ergebnis des Themas), result: { what, by, date, note, to: [], todos: [] },
       Planungsthema: due (Fälligkeit), last (zuletzt besprochen), next (nächste Besprechung), proto: [{ date, by, text }], closed (Tag) }
   - kind 'jfset' (id 'jfset'): { rhythm: [{ months, n, unit }], leaders: [Namen, die das JF der Leitung führen dürfen] }
   - To-Dos aus dem JF: kind 'todo' mit jf (Thema), grp (alle To-Dos derselben Vergabe), need: all | one */
import { addDays, isDate, uid } from './basis.js';
import { addWorkdays } from './pm.js';
import { doneTodo, newTodo, nextDue, todos } from './todo.js';

const str = (v, max = 300) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const arr = v => Array.isArray(v) ? v : [];
const copy = o => JSON.parse(JSON.stringify(o));
export const LEAD_BOARD = 'Leitung';
/* JFs, die es gibt (Ben, 09.12.2026: wie in Monday); einstellbar unter To-Dos → Einstellungen */
export const START_BOARDS = ['Leitung', 'Marketing', 'Grafik', 'Redaktion', 'Verkauf', 'Vertrieb'];
export const KEEP_JF_DAYS = 365;
/* Zur Kenntnisnahme: für alle sichtbar, nach 3 Werktagen gelöscht */
export const INFO_DAYS = 3;

/* Rhythmus der Planungsthemen nach Abstand der Fälligkeit (Monate bis einschließlich; die letzte Zeile gilt darüber hinaus) */
export const RHYTHM_UNITS = { workday: 'Werktage', week: 'Wochen', month: 'Monate' };
export const START_RHYTHM = [{ months: 1, n: 3, unit: 'workday' }, { months: 3, n: 1, unit: 'week' }, { months: 7, n: 2, unit: 'week' }, { months: 0, n: 1, unit: 'month' }];
const normRule = r => ({ months: Math.max(0, Math.min(120, Math.round(Number(r && r.months) || 0))), n: Math.max(1, Math.min(99, Math.round(Number(r && r.n) || 1))), unit: RHYTHM_UNITS[r && r.unit] ? r.unit : 'week' });
export function normalizeJfSet(r) {
  const rows = arr(r && r.rhythm).map(normRule);
  /* bis-Zeilen aufsteigend, die Zeile „darüber hinaus“ (months 0) zuletzt und genau einmal */
  const upto = rows.filter(x => x.months > 0).sort((a, b) => a.months - b.months), rest = rows.find(x => !x.months);
  const rhythm = rows.length ? [...upto, rest || { months: 0, n: 1, unit: 'month' }] : START_RHYTHM.map(x => ({ ...x }));
  return { rhythm, leaders: [...new Set(arr(r && r.leaders).map(x => str(x, 80)).filter(Boolean))], boards: Array.isArray(r && r.boards) ? [...new Set(r.boards.map(x => str(x, 40)).filter(Boolean))] : null };
}
export const jfSetOf = all => normalizeJfSet(all.jfset && !all.jfset.del ? all.jfset : null);

/* Abstand in Monaten (auf den Tag genau, ein Monat = 30,44 Tage) */
const monthsTo = (today, due) => (Date.parse(due + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000 / 30.44;
export function ruleFor(set, today, due) {
  const m = isDate(due) ? monthsTo(today, due) : Infinity;
  return set.rhythm.find(r => r.months > 0 && m <= r.months) || set.rhythm[set.rhythm.length - 1];
}
/* Nächste Besprechung nach heute; nie nach der Fälligkeit; ist die Fälligkeit vorbei, jeden Tag */
export function nextTalk(set, today, due) {
  if (isDate(due) && due <= today) return addWorkdays(addDays(today, 1), 0);
  const r = ruleFor(set, today, due);
  /* das JF ist werktags: ein Termin am Wochenende rückt auf den nächsten Werktag */
  const n = r.unit === 'workday' ? addWorkdays(addDays(today, 1), r.n - 1) : addWorkdays(r.unit === 'week' ? addDays(today, 7 * r.n) : nextDue(today, { unit: 'month', n: r.n }), 0);
  return isDate(due) && n > due ? due : n;
}
/* Text für die Vorschau: „wird jede Woche besprochen · nächstes Mal 16.12.2026“ */
export const talkPreview = (set, today, due) => isDate(due) ? { rule: due <= today ? 'jeden Werktag (fällig)' : ruleText(ruleFor(set, today, due)), next: nextTalk(set, today, due) } : null;
export const ruleText = r => !r ? '' : r.n > 1 ? `alle ${r.n} ${RHYTHM_UNITS[r.unit]}` : { workday: 'jeden Werktag', week: 'jede Woche', month: 'jeden Monat' }[r.unit];

/* ----- Rechte ----- */
/* Leitung immer; Teams nach Einstellung (ohne Einstellung die Monday-JFs, soweit es das Team gibt), in der Reihenfolge der Teams */
/* JFs: Leitung immer, dazu die Teams mit eigenem JF (Benutzer & Rechte: rights.jf) */
export const boardsOf = (teams, jfTeams) => { const want = Array.isArray(jfTeams) ? jfTeams : START_BOARDS; return [LEAD_BOARD, ...arr(teams).filter(t => t !== LEAD_BOARD && want.includes(t))]; };
/* Wer darf ein JF führen (Themen besprechen, Ergebnisse setzen): Leitung des Teams und Admins; JF der Leitung nur die Freigegebenen.
   Ohne Benutzer (keine Anmeldung eingerichtet) darf jeder. */
/* jflLevel: Stufe „JF der Leitung“ aus Benutzer & Rechte (levelOf; Admins 2) */
export function mayLead(all, set, board, name, user, anyUsers, jflLevel) {
  if (!anyUsers) return true;
  if (!user || user.disabled) return false;
  if (board === LEAD_BOARD) return (jflLevel || 0) >= 2;
  return !!user.admin || (!!user.lead && user.team === board);
}
/* Wer sieht die Themen eines JF: alle, beim JF der Leitung nur die Freigegebenen (die anderen nur ihre eigenen Themen) */
export const maySee = (set, board, name, lead) => board !== LEAD_BOARD || lead;

/* ----- Themen ----- */
export const jfItems = all => Object.values(all).filter(r => r.kind === 'jf' && !r.del);
export function newTopic(o, today) {
  const text = str(o.text, 200); if (!text) throw new Error('Worum geht es?');
  const from = str(o.from, 80); if (!from) throw new Error('Bitte anmelden.');
  const board = str(o.board, 40); if (!board) throw new Error('Welches JF?');
  return { id: uid(), kind: 'jf', board, type: 'topic', text, note: str(o.note, 8000), prio: !!o.prio, from, created: today, state: 'open', proto: [] };
}
/* Planungsthema direkt anlegen (nur wer das JF führt) */
export function newPlan(o, set, today) {
  if (!isDate(o.due)) throw new Error('Ein Planungsthema braucht eine Fälligkeit.');
  const t = newTopic(o, today);
  return { ...t, type: 'plan', due: o.due, last: '', next: nextTalk(set, today, o.due), proto: [] };
}
const protoAdd = (t, date, by, text) => { if (str(text, 4000)) t.proto = [...arr(t.proto), { date, by: str(by, 80), text: str(text, 4000) }].slice(-200); };

/* To-Dos aus einer Besprechung: je Person eines; need: all (erledigt, wenn alle fertig) | one (eine Person reicht) */
export function jfTodos(topic, o, now) {
  const to = [...new Set(arr(o.to).map(x => str(x, 80)).filter(Boolean))];
  if (!to.length) throw new Error('Bitte mindestens eine Person wählen.');
  if (!isDate(o.due)) throw new Error('Ein To-Do aus dem JF braucht eine Deadline.');
  const grp = uid(), need = to.length > 1 && o.need === 'one' ? 'one' : 'all';
  return to.map(name => ({ ...newTodo({ text: str(o.text, 200) || topic.text, to: name, from: o.from, due: o.due, note: o.note || topic.note, tags: o.tags, prio: o.prio === undefined ? topic.prio : o.prio }, now), jf: topic.id, board: topic.board, grp, need }));
}
/* Ein Thema besprechen. o: { what: todo | plan | done | drop, note, by, todo: {...}, due (Planungsthema) } → [Thema, ...To-Dos] */
export function discuss(topic, o, set, today, now) {
  const t = copy(topic), by = str(o.by, 80), note = str(o.note, 4000);
  protoAdd(t, today, by, note);
  if (o.what === 'plan') {
    if (!isDate(o.due)) throw new Error('Ein Planungsthema braucht eine Fälligkeit.');
    Object.assign(t, { type: 'plan', state: 'open', due: o.due, last: today, next: nextTalk(set, today, o.due), ...(o.prio === undefined ? {} : { prio: !!o.prio }) });
    return [t];
  }
  if (o.what === 'todo') {
    const list = jfTodos(t, { ...o.todo, from: by }, now);
    /* weiteres To-Do zu einem Thema, dessen To-Dos noch laufen: dazu nehmen */
    const old = t.state === 'todo' && t.result && t.result.what === 'todo' ? t.result : null;
    t.result = { what: 'todo', by, date: old ? old.date : today, note: old ? old.note : note, to: [...new Set([...(old ? old.to : []), ...list.map(x => x.to)])], todos: [...(old ? old.todos : []), ...list.map(x => x.id)], need: old && old.need === 'one' && list[0].need === 'one' ? 'one' : list[0].need };
    if (t.type === 'plan' && !o.close) { t.last = today; t.next = nextTalk(set, today, t.due); t.result.keep = true; return [t, ...list]; }
    t.state = 'todo'; t.closed = today;
    return [t, ...list];
  }
  if (o.what === 'note') { if (!note) throw new Error('Bitte den Stand aufschreiben.'); return [t]; } /* nur ein Eintrag im Verlauf */
  if (o.what === 'talk') { /* Planungsthema: besprochen, weiter verfolgen */
    if (t.type !== 'plan') throw new Error('Nur Planungsthemen werden weiter verfolgt.');
    if (o.due) { if (!isDate(o.due)) throw new Error('Bitte ein gültiges Datum eintragen.'); if (o.due !== t.due) protoAdd(t, today, by, `Fälligkeit ${t.due} → ${o.due}`); t.due = o.due; }
    if (o.prio !== undefined) t.prio = !!o.prio;
    t.last = today; t.next = nextTalk(set, today, t.due); return [t];
  }
  if (o.what === 'info') { t.state = 'info'; t.closed = today; t.infoUntil = addWorkdays(addDays(today, 1), INFO_DAYS - 1); t.result = { what: 'info', by, date: today, note }; return [t]; }
  if (o.what !== 'done' && o.what !== 'drop') throw new Error('Bitte ein Ergebnis wählen.');
  t.state = o.what; t.closed = today; t.result = { what: o.what, by, date: today, note };
  return [t];
}
/* Thema an ein Meeting der App „Protokolle“ abgeben (Ben, 09.12.2026): Datensatz prin (die Protokolle übernehmen ihn in den
   Themenpool des Meetings), das JF-Thema ist danach abgeschlossen. Meetings kommen aus der App als prmeet. */
export const prMeetings = all => Object.values(all).filter(r => r.kind === 'prmeet' && !r.del).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name), 'de'));
export function toMeeting(topic, meeting, by, today) {
  if (!meeting || !meeting.meeting) throw new Error('Welches Meeting?');
  const t = copy(topic); t.state = 'drop'; t.closed = today; t.result = { what: 'meet', by: str(by, 80), date: today, note: '', meeting: str(meeting.name, 80) };
  const prin = { id: 'prin-' + t.id, kind: 'prin', meeting: meeting.meeting, text: t.text, note: t.note || '', from: t.from, created: t.created, board: t.board, jf: t.id, sent: today, sentBy: str(by, 80) };
  return [t, prin];
}
/* Ein Thema zurück in den Eingang (falsch besprochen); entstandene To-Dos bleiben */
export function reopenTopic(topic, who, today) {
  const t = copy(topic); protoAdd(t, today, who, 'wieder geöffnet'); t.state = 'open'; delete t.closed; delete t.result; delete t.infoUntil;
  if (t.type === 'plan') t.next = today; return t;
}

/* To-Dos, die aus einem Thema entstanden sind, und ob sie durch sind (eine Person reicht: eines erledigt; sonst alle; gelöschte zählen als durch) */
export function topicTodos(all, t) {
  const ids = (t.result && t.result.todos) || [];
  return ids.map(id => all[id]).filter(x => x && !x.del && x.kind === 'todo');
}
export function topicWorkOpen(all, t) {
  if (t.state !== 'todo') return false;
  const list = topicTodos(all, t); if (!list.length) return false;
  return t.result.need === 'one' ? !list.some(x => x.state === 'done') : list.some(x => x.state !== 'done');
}
/* Erledigt-Tag eines Themas: „Erledigt“ direkt oder alle (bzw. das erste bei „eine Person reicht“) To-Dos erledigt; sonst '' */
export function doneDate(all, t) {
  if (t.state === 'done' && t.type !== 'plan') return t.closed || '';
  if (t.state !== 'todo' || topicWorkOpen(all, t)) return '';
  const d = topicTodos(all, t).filter(x => x.state === 'done').map(x => x.doneAt || '').sort();
  return d.length ? (t.result.need === 'one' ? d[0] : d[d.length - 1]) : '';
}
export const shownUntil = d => isDate(d) ? addWorkdays(addDays(d, 1), INFO_DAYS - 1) : '';
/* Sicht auf ein JF an einem Tag */
export function boardView(all, board, today, me, seeAll) {
  const items = jfItems(all).filter(t => t.board === board && (seeAll || t.from === me));
  const open = items.filter(t => t.state === 'open');
  const byDate = (a, b) => (a.created || '').localeCompare(b.created || '') || a.text.localeCompare(b.text, 'de');
  return {
    inbox: open.filter(t => t.type === 'topic').sort((a, b) => (b.prio ? 1 : 0) - (a.prio ? 1 : 0) || byDate(a, b)),
    planDue: open.filter(t => t.type === 'plan' && (!t.next || t.next <= today)).sort((a, b) => (b.prio ? 1 : 0) - (a.prio ? 1 : 0) || (a.due || '').localeCompare(b.due || '')),
    plans: open.filter(t => t.type === 'plan').sort((a, b) => (a.due || '').localeCompare(b.due || '')),
    /* Thema mit To-Dos, die noch laufen: bleibt im JF, bis sie erledigt sind */
    work: items.filter(t => topicWorkOpen(all, t)).sort((a, b) => (a.result.date || '').localeCompare(b.result.date || '') || byDate(a, b)),
    /* Zur Kenntnisnahme: Infos und Erledigtes (grünes Banner), je 3 Werktage; Erledigtes bleibt danach im Archiv */
    info: [...items.filter(t => t.state === 'info' && (!t.infoUntil || t.infoUntil >= today)),
      ...items.filter(t => { const d = doneDate(all, t); return d && shownUntil(d) >= today; }).map(t => ({ ...t, doneOn: doneDate(all, t), infoUntil: shownUntil(doneDate(all, t)) }))]
      .sort((a, b) => (b.doneOn || b.closed || '').localeCompare(a.doneOn || a.closed || '') || byDate(a, b)),
    todayDone: items.filter(t => t.state !== 'info' && !topicWorkOpen(all, t) && !doneDate(all, t) && ((t.result && t.result.date === today) || (t.type === 'plan' && t.last === today && t.state === 'open'))).sort(byDate),
    closed: items.filter(t => t.state !== 'open' && t.state !== 'info' && !topicWorkOpen(all, t)).sort((a, b) => (b.closed || '').localeCompare(a.closed || ''))
  };
}
/* Zahl am Reiter: offene Themen und heute fällige Planungsthemen */
export const boardCount = v => v.inbox.length + v.planDue.length;

/* Stand der To-Dos einer Vergabe: { done, all, need } */
export function groupState(all, grp) {
  const list = todos(all).filter(t => t.grp === grp);
  return { done: list.filter(t => t.state === 'done').length, all: list.length, need: (list[0] || {}).need || 'all', list };
}
/* Erledigt in einer Vergabe mit „eine Person reicht“: die übrigen To-Dos derselben Vergabe schließen mit */
export function doneGroup(all, t, who, today, now) {
  const own = doneTodo(t, who, today, now);
  if (!t.grp || t.need !== 'one') return own;
  const rest = todos(all).filter(x => x.grp === t.grp && x.id !== t.id && x.state !== 'done').map(x => ({ ...copy(x), state: 'done', with: x.to, askBy: '', doneAt: today,
    log: [...x.log, { by: str(who, 80), at: now, what: 'done', text: `erledigt durch ${who} (eine Person reicht)` }] }));
  return [...own, ...rest];
}

/* ----- Deadline verschieben: Antrag des Empfängers, bestätigt von dem, der das To-Do vergeben hat ----- */
export function askMove(t, who, due, note, now) {
  if (!isDate(due)) throw new Error('Bitte das neue Datum eintragen.');
  if (due === t.due) throw new Error('Das ist schon die Deadline.');
  if (t.from === who || t.from === t.to) {
    return { ...copy(t), due, log: [...t.log, { by: str(who, 80), at: now, what: 'moved', text: `Deadline ${t.due || '–'} → ${due}${str(note) ? ': ' + str(note, 500) : ''}` }] };
  }
  return { ...copy(t), move: { due, by: str(who, 80), at: now, note: str(note, 500) }, log: [...t.log, { by: str(who, 80), at: now, what: 'moveask', text: `${t.due || '–'} → ${due}${str(note) ? ': ' + str(note, 500) : ''}` }] };
}
/* To-Do aus einem JF (Ben, 15.12.2026): der Antrag kommt dort als Thema auf den Tisch, nicht nur in den Eingang */
export function moveTopic(t, who, due, note, today) {
  if (!t.jf || !t.board || t.from === who || t.from === t.to) return null;
  const fd = d => isDate(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '–';
  return { ...newTopic({ text: `Deadline verschieben: ${t.text}`.slice(0, 200), board: t.board, from: who,
    note: `${who} beantragt für das To-Do „${t.text}“ (an ${t.to}, vergeben von ${t.from}) eine neue Deadline: ${fd(t.due)} → ${fd(due)}.${str(note) ? '\nBegründung: ' + str(note, 500) : ''}\nBestätigen oder ablehnen kann ${t.from} im Eingang der To-Dos.` }, today), todo: t.id, topic: t.jf };
}
export function answerMove(t, who, yes, note, now) {
  if (!t.move) return null;
  const q = copy(t), m = q.move; delete q.move;
  if (yes) q.due = m.due;
  q.log.push({ by: str(who, 80), at: now, what: yes ? 'moveok' : 'moveno', text: `${m.due}${str(note) ? ': ' + str(note, 500) : ''}` });
  return q;
}

/* ----- Jahresarchiv: Excel aller abgeschlossenen Themen und erledigten To-Dos eines Jahres, danach löschen ----- */
const yearOf = d => isDate(d) ? d.slice(0, 4) : '';
export function jfArchiveYears(all, today) {
  const y = new Set(), cur = today.slice(0, 4);
  jfItems(all).filter(t => t.state !== 'open' && t.state !== 'info' && !topicWorkOpen(all, t)).forEach(t => y.add(yearOf(t.closed)));
  todos(all).filter(t => t.state === 'done').forEach(t => y.add(yearOf(t.doneAt)));
  return [...y].filter(x => x && x < cur).sort();
}
export function jfArchiveSet(all, year) {
  return {
    topics: jfItems(all).filter(t => t.state !== 'open' && t.state !== 'info' && !topicWorkOpen(all, t) && yearOf(t.closed) === year),
    todos: todos(all).filter(t => t.state === 'done' && yearOf(t.doneAt) === year)
  };
}
const RES = { todo: 'To-Do', done: 'erledigt', drop: 'verworfen', plan: 'Planungsthema' };
export function jfArchiveSheets(all, year) {
  const a = jfArchiveSet(all, year), d = v => isDate(v) ? { date: v } : '', h = x => ({ head: x });
  const proto = t => arr(t.proto).map(p => `${p.date} ${p.by}: ${p.text}`).join('\n');
  return [
    { name: 'Themen', cols: [12, 10, 46, 16, 12, 14, 12, 16, 30, 60], rows: [['JF', 'Art', 'Thema', 'eingebracht von', 'am', 'Ergebnis', 'abgeschlossen', 'von', 'an', 'Protokoll'].map(h),
      ...a.topics.map(t => [t.board, t.type === 'plan' ? 'Planungsthema' : 'Thema', t.text, t.from, d(t.created), RES[t.result && t.result.what] || RES[t.state] || t.state, d(t.closed), (t.result && t.result.by) || '', ((t.result && t.result.to) || []).join(', '), proto(t)])] },
    { name: 'To-Dos', cols: [46, 16, 16, 12, 12, 12, 10, 60], rows: [['To-Do', 'für', 'von', 'fällig', 'erledigt', 'JF', 'Vergabe', 'Verlauf'].map(h),
      ...a.todos.map(t => [t.text, t.to, t.from, d(t.due), d(t.doneAt), t.board || '', t.grp ? (t.need === 'one' ? 'eine Person reicht' : 'alle') : '', arr(t.log).map(e => `${new Date(e.at).toISOString().slice(0, 10)} ${e.by}: ${e.what}${e.text ? ' ' + e.text : ''}`).join('\n')])] }
  ];
}
/* Abgeschlossene Themen älter als ein Jahr: werden automatisch gelöscht */
export const jfPurgeable = (all, today) => jfItems(all).filter(t => t.state === 'info' ? isDate(t.infoUntil) && t.infoUntil < today : t.state !== 'open' && !topicWorkOpen(all, t) && isDate(t.closed) && t.closed < addDays(today, -KEEP_JF_DAYS));
/* Archiv-Ansicht: abgeschlossene Themen, neueste zuerst; Filter JF und Suchtext */
export function jfArchive(all, board, q) {
  const k = String(q || '').toLocaleLowerCase('de');
  return jfItems(all).filter(t => t.state !== 'open' && t.state !== 'info' && !topicWorkOpen(all, t) && (!board || t.board === board)
    && (!k || [t.text, t.note, t.from, ...arr(t.proto).map(p => p.text), ...((t.result && t.result.to) || [])].join(' ').toLocaleLowerCase('de').includes(k)))
    .sort((a, b) => (b.closed || '').localeCompare(a.closed || '') || a.text.localeCompare(b.text, 'de'));
}
/* Löschmarken für das Archiv (mit jf, damit sie in der jf-Datei landen, wenn der Datensatz von dort kam) */
export const jfArchiveMarks = (all, year) => { const a = jfArchiveSet(all, year); return [...a.topics, ...a.todos].map(r => ({ id: r.id, kind: r.kind, del: true, ...(r.kind === 'jf' || r.jf ? { jf: r.jf || r.id } : {}) })); };
