/* Zahlen, Datumsrechnung, Zahlungsschemata */
export const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = v => (typeof v === 'number' && isFinite(v)) ? v : 0;
export const has = v => typeof v === 'number' && isFinite(v);
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
export const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const addDays = (iso, d) => { const [y,m,t] = iso.split('-').map(Number); return new Date(Date.UTC(y, m-1, t + d)).toISOString().slice(0,10); };
export const addMonths = (iso, n) => { const [y,m,t] = iso.split('-').map(Number); const last = new Date(Date.UTC(y, m-1+n+1, 0)).getUTCDate(); return new Date(Date.UTC(y, m-1+n, Math.min(t, last))).toISOString().slice(0,10); };
export const diffDays = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
export const quarterEnd = (y, q) => y + '-' + ['03-31','06-30','09-30','12-31'][q-1];
export const EUST = 0.19, DEFAULT_RATE = 1.10;
export const SCHEMES = { '50-50': [50, 50], '10-40-50': [10, 40, 50] };
/* Eigenes Zahlungsschema (scheme 'custom', Prozente in p.custom): bis zu STEP_MAX Raten */
export const STEP_MAX = 6;
export const schemePcts = p => SCHEMES[p.scheme] || (p.scheme === 'custom' && Array.isArray(p.custom) && p.custom.length ? p.custom : null);
/* Auslöser einer Rate (Ben, 30.11.2026): '' = festes Datum von Hand; sonst Termin des Auslösers plus Zahlungsziel in Tagen.
   Bis der Auslöser erreicht ist, gilt der geplante Termin aus dem Zeitplan */
export const TRIGGERS = { '': 'festes Datum', contract: 'Vertrag unterzeichnet', print: 'Druckdaten abgegeben', eproof: 'Eproofs freigegeben', sample: 'Sample freigegeben', crd: 'Ware fertig (CRD)', arrival: 'Ankunft am Hafen' };
export const PAY_DAYS = [0, 14, 30];

export function parseNum(s) {
  s = String(s ?? '').replace(/[\s€$%]/g, '');
  if (s === '') return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : NaN;
}
