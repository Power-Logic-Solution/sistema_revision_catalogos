// Compara las tallas del catálogo con el SIR. El archivo se lee en este navegador y no se envía a ningún lado:
// solo se guardan el código y los pares por talla de los canales CAT y RET.
{
const MIN = 3;   // una talla cuenta con 3 pares o más, igual que en la hoja TALLAS CONTINUIDAD
const seq = (at, a, b) => { const m = Array(9).fill(0); for (let i = 0; a + i <= b; i++) m[at + i] = a + i; return m; };
// Matriz de tallas: el primer dígito del código dice qué talla es cada columna, de TAM1 a TAM9.
const M = { 0: seq(0, 14, 21), 1: seq(4, 22, 25), 2: seq(0, 26, 29), 3: seq(4, 30, 33), 4: seq(1, 34, 38), 5: seq(0, 33, 41), 6: seq(0, 33, 40), 7: seq(0, 33, 40), 8: seq(0, 37, 45) };

// Se ejecuta aparte para que la página no se congele con archivos grandes.
function job() {
  importScripts('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
  onmessage = e => {
    try {
      const wb = XLSX.read(e.data, { type: 'array', dense: true, cellFormula: false, cellHTML: false, cellText: false, cellStyles: false });
      const val = (r, i) => { const c = r && i >= 0 ? r[i] : null; return c && c.v != null ? String(c.v).trim() : ''; };
      let why = 'columnas';
      for (const n of wb.SheetNames) {
        const ws = wb.Sheets[n];
        for (let h = 0; h < Math.min(ws.length || 0, 15); h++) {
          const row = ws[h] || [], name = []; for (let i = 0; i < row.length; i++) name.push(val(row, i).toUpperCase());
          const art = name.findIndex(x => x === 'ARTICULO' || x === 'ART'), tam = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => name.indexOf('TAM' + k)), can = name.indexOf('PK_CANAL'), sem = name.indexOf('PK_SEMANA'), loc = ['STK_TDA', 'STK_ALM', 'STK_CAM'].map(x => name.indexOf(x));
          if (art < 0 || can < 0 || tam.some(x => x < 0)) continue;
          let week = ''; for (let i = h + 1; i < ws.length; i++) { const w = val(ws[i], sem); if (w > week) week = w; }
          const a = {}, ret = {}, at = {}; why = 'canal';
          for (let i = h + 1; i < ws.length; i++) {
            const r = ws[i]; let c = val(r, art).toUpperCase(); if (!c || val(r, sem) !== week) continue;
            c = c.padStart(8, '0'); const ch = val(r, can).toUpperCase(); if (ch !== 'CAT' && ch !== 'RET') continue;
            if (ch === 'RET') { const w = at[c] = at[c] || [0, 0, 0]; loc.forEach((x, k) => w[k] += Number(val(r, x)) || 0); }
            const m = ch === 'CAT' ? a : ret, q = m[c] = m[c] || Array(9).fill(0); tam.forEach((x, k) => q[k] += Number(val(r, x)) || 0);
          }
          if (Object.keys(a).length) return postMessage({ week, a, r: ret, w: at });
        }
      }
      postMessage({ bad: why });
    } catch (x) { postMessage({ bad: 'leer' }); }
  };
}
function read(buf) {
  return new Promise((ok, no) => {
    const u = URL.createObjectURL(new Blob(['(' + job + ')()'], { type: 'text/javascript' })), w = new Worker(u);
    const end = f => { w.terminate(); URL.revokeObjectURL(u); f(); };
    w.onmessage = e => end(() => e.data.bad ? no({ sir: e.data.bad }) : ok(e.data));
    w.onerror = () => end(() => no({ sir: 'red' }));
    w.postMessage(buf, [buf]);
  });
}
// Por cada código del artículo: ok, dif, falta (el catálogo no trae talla), cero (sin tallas con stock), no (no está), na (no usa esta matriz).
function check(d, a) {
  if (!d || !a || !a.c) return [];
  const cs = a.c.split('/').map(c => c.trim().toUpperCase()).filter(Boolean), ts = [...String(a.t || '').matchAll(/(\d+)\s*-\s*(\d+)/g)].map(m => [+m[1], +m[2]]);
  return cs.map((c, i) => {
    const m = M[c[0]], q = d.a[c], t = ts.length === cs.length ? ts[i] : null, r = { c, cat: t ? t.join('-') : '', st: '' };
    if (!m || c.length !== 8) return { ...r, st: 'na' };
    const e = d.r && d.r[c], has = x => !!t && x >= t[0] && x <= t[1];
    r.in = has; r.where = e ? d.w[c] : null; r.miss = []; r.can = [];
    // Cada talla: pares en CAT y pares en RET.
    r.sizes = q || e ? m.map((s, k) => [s, q ? q[k] : 0, e ? e[k] : 0]).filter(x => x[0]) : [];
    r.miss = r.sizes.filter(x => has(x[0]) && x[1] < MIN).map(x => x[0]); r.can = r.sizes.filter(x => r.miss.includes(x[0]) && x[2] >= MIN).map(x => x[0]);
    if (!q) return { ...r, st: 'no' };
    const l = r.sizes.filter(x => x[1] >= MIN).map(x => x[0]);
    if (!l.length) return { ...r, st: 'cero' };
    r.sir = l[0] + '-' + l[l.length - 1]; 
    return { ...r, st: !t ? 'falta' : r.cat === r.sir ? 'ok' : 'dif' };
  });
}
self.Sir = { read, check, MIN, bad: r => r.st === 'dif' || r.st === 'cero' || r.st === 'falta' };
}
