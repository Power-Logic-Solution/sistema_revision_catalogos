// Hace funcionar la página fuera de claude.ai (GitHub Pages).
// Los catálogos son públicos. Las observaciones quedan en el navegador de cada persona hasta que envía su Excel.
{
const enc = new TextEncoder(), dec = new TextDecoder();
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)) }
};
const PART = 8 * 1024 * 1024;   // GitHub acepta hasta 25 MB por archivo desde el navegador

// Un catálogo: largo del índice (4 bytes), índice en JSON y las imágenes seguidas.
async function pack(pages, blobs) {
  const imgs = []; let at = 0;
  for (const b of blobs) { const u = new Uint8Array(await b.arrayBuffer()); imgs.push([at, u]); at += u.length; }
  const head = enc.encode(JSON.stringify(pages.map((p, n) => ({ a: p.a, i: p.i, o: imgs[n][0], l: imgs[n][1].length }))));
  const all = new Uint8Array(4 + head.length + at);
  new DataView(all.buffer).setUint32(0, head.length); all.set(head, 4);
  for (const [o, u] of imgs) all.set(u, 4 + head.length + o);
  const s = all, out = [];
  for (let i = 0; i < s.length; i += PART) out.push(s.slice(i, i + PART));
  return out;
}
let list = [];
const live = new Map(), blobs = new Map(), subs = [];
// Quién es Admin lo decide la hoja de Google al iniciar sesión.
const admin = !!(store.get('sesion', null) || {}).admin;

if (location.hash) history.replaceState(null, '', location.pathname + location.search);
async function begin() {
  list = await seeList();

}
async function loadCatalog(id) {
  if (live.has(id)) return live.get(id);
  const c = list.find(c => c.id === id), got = []; let done = 0;
  const say = document.getElementById('eP');
  for (let i = 0; i < c.files; i++) {
    const r = await fetch(`${c.file || id}.${i}.bin`); if (!r.ok) throw new Error('Falta un archivo del catálogo');
    const rd = r.body.getReader();
    for (;;) { const { done: end, value } = await rd.read(); if (end) break; got.push(value); done += value.length; say.textContent = `Descargando ${Math.min(100, Math.round(done / c.size * 100))} %`; }
  }
  const all = new Uint8Array(done); let at = 0; for (const g of got) { all.set(g, at); at += g.length; }
  const u = all, n = new DataView(u.buffer).getUint32(0), head = JSON.parse(dec.decode(u.subarray(4, 4 + n)));
  const pages = head.map(p => ({ a: p.a, i: p.i, u: URL.createObjectURL(new Blob([u.subarray(4 + n + p.o, 4 + n + p.o + p.l)], { type: 'image/jpeg' })) }));
  live.set(id, pages); return pages;
}

function give(name, data) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const giveList = async () => give('catalogos.json', JSON.stringify(list, null, 1));
const seeList = async () => { const r = await fetch('catalogos.json?x=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('No se encontró catalogos.json'); return r.json(); };
const catText = cats => cats.map(c => c.name + ': páginas ' + c.from + ' a ' + c.to).join('\n');
function box(title, paras) {
  const d = document.createElement('dialog'), i = document.createElement('div'), h = document.createElement('h2'), e = document.createElement('div'), b = document.createElement('button');
  i.className = 'in'; h.textContent = title; e.className = 'end'; b.className = 'main'; b.textContent = 'Entendido'; e.append(b);
  const ps = paras.map(t => { const p = document.createElement('p'); p.style.whiteSpace = 'pre-line'; p.textContent = t; return p; });
  i.append(h, ...ps, e); d.append(i); b.onclick = () => d.close(); d.onclose = () => d.remove(); document.body.append(d); d.showModal();
  return { d, h, ps };
}
function tell(files, cats, why) {
  box('Falta subirlo a GitHub', [
    ...(why ? [why] : []),
    ...(cats ? ['Primero revisa las categorías que reconocí:\n' + catText(cats) + '\nSi alguna no es correcta, cámbiala en Ajustes y sube el último catalogos.json.'] : []),
    'Se descargaron estos archivos: ' + files.join(', ') + '.',
    'En tu repositorio usa Add file, Upload files, arrastra los archivos y pulsa Commit changes. En un par de minutos tus compañeros verán el cambio.']);
}
// Ya está en GitHub: se espera a que la página pública lo muestre.
async function tellLive(isLive, cats, gone) {
  const w = box(gone ? 'Eliminando' : 'Publicado', [(gone ? 'Se está quitando de la lista de tus compañeros.' : 'Se está mostrando a tus compañeros.') + ' Tarda entre 1 y 2 minutos. No tienes que subir nada.', ...(cats ? ['Categorías que reconocí:\n' + catText(cats) + '\nSi alguna no es correcta, cámbiala en Ajustes: también se publica sola.'] : [])]);
  for (let i = 0; i < 60; i++) {
    try { if (isLive(await seeList())) { w.h.textContent = gone ? '✓ Catálogo eliminado' : '✓ Ya lo ven todos'; w.ps[0].textContent = gone ? 'El catálogo ya no aparece en la lista de tus compañeros.' : 'Tus compañeros ya pueden verlo en “Revisar catálogo”.'; return; } } catch {}
    await new Promise(r => setTimeout(r, 5000));
  }
  w.ps[0].textContent = 'Quedó guardado, pero está tardando más de lo normal en mostrarse. Vuelve a abrir la página en unos minutos.';
}
async function ask(d) {
  const s = store.get('sesion', null) || {}; let x;
  for (let i = 0; i < 2; i++) try {
    return await (await fetch(self.RECIBE, { method: 'POST', body: JSON.stringify({ a: 'publicar', ...d, usuario: s.u, token: s.t }), signal: AbortSignal.timeout(180000) })).json();
  } catch (e) { x = e; }
  throw x;
}
const b64 = u => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(new Blob([u])); });
const say = t => { const m = document.getElementById('uM'), d = document.getElementById('dUp'); if (m && d && d.open) m.textContent = t; else { const o = document.getElementById('toast'); if (o) o.textContent = t; } };
// Devuelve '' si quedó publicado, o el motivo por el que hay que subirlo a mano.
async function publish(id, cat, parts) {
  if (!self.RECIBE) return ' ';
  const why = j => j.e === 'llave' || j.e === 'datos' ? 'La publicación automática todavía no está activada.' : j.e === 'sesion' ? 'Tu sesión terminó. Entra otra vez para que se publique solo.' : j.n === 401 ? 'La llave de GitHub venció o cambió. Hay que poner una nueva.' : 'No se pudo publicar solo' + (j.n ? ' (GitHub ' + j.n + ')' : '') + '.';
  try {
    let j = await ask({ paso: 'listo' }); if (!j.ok) return why(j);
    const shas = [];
    for (const p of parts || []) { say(`Publicando para todos: archivo ${shas.length + 1} de ${parts.length}`); j = await ask({ paso: 'parte', datos: await b64(p) }); if (!j.ok) return why(j); shas.push(j.sha); }
    say('Publicando para todos…'); j = await ask({ paso: 'lista', id, cat, partes: shas });
    return j.ok ? '' : j.e === 'datos' ? 'No se pudo publicar solo.' : why(j);
  } catch { return 'No se pudo publicar solo: falló la conexión.'; }
}
// Quien está revisando ve los catálogos nuevos sin volver a cargar la página.
if (!admin) setInterval(async () => {
  if (document.visibilityState !== 'visible' || !ready || document.querySelector('dialog[open]')) return;
  try { const l = await seeList(); if (Array.isArray(l) && JSON.stringify(l) !== JSON.stringify(list) && !document.querySelector('dialog[open]')) { list = l; fire(); } } catch {}
}, 60000);
// Base de datos: catálogos desde los archivos; observaciones y estados en este navegador.
const rows = c => c === 'catalogs' ? list.map(({ id, ...d }) => [id, d]) : admin ? Object.entries(store.get('db:' + c, {})) : [];
const snap = (id, d) => ({ id, exists: d !== undefined, data: () => d, metadata: { fromCache: false } });
const fire = () => subs.forEach(f => f());
const query = (c, w) => ({
  where: (f, _o, v) => query(c, [f, v]),
  onSnapshot(cb) { const f = () => cb({ docs: rows(c).filter(([, d]) => !w || d[w[0]] === w[1]).map(([i, d]) => snap(i, d)), metadata: { fromCache: false } }); subs.push(f); setTimeout(f); return () => { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }
});
const drafts = {};
function doc(path) {
  const s = path.split('/'), [c, id] = s;
  if (s.length === 4) return {   // páginas de un catálogo
    async get() { return snap(s[3], { pages: await loadCatalog(id) }) },
    async set(d) { (drafts[id] = drafts[id] || []).push(...d.pages) },
    async delete() {}
  };
  const put = async d => {
    if (!admin) throw { code: 'invalid_argument' };
    if (c !== 'catalogs') { const t = store.get('db:' + c, {}); t[id] = d; store.set('db:' + c, t); return fire(); }
    const old = list.find(x => x.id === id), files = ['catalogos.json']; let bins;
    if (!old) {
      const ps = drafts[id], bl = ps.map(p => blobs.get(p.u.slice(7))), parts = await pack(ps, bl);
      live.set(id, ps.map((p, i) => ({ ...p, u: URL.createObjectURL(bl[i]) })));
      d = { ...d, parts: 1, files: parts.length, size: parts.reduce((n, p) => n + p.length, 0) };
      bins = parts;

      list = [...list, { id, ...d }]; delete drafts[id]; blobs.clear();
    } else list = list.map(x => x.id === id ? { id, ...d } : x);
    const why = await publish(id, d, bins); fire();
    if (!why) return void tellLive(l => { const c = l.find(c => c.id === id); return c && c.name === d.name && JSON.stringify(c.cats.map(k => [k.name, k.from, k.to])) === JSON.stringify(d.cats.map(k => [k.name, k.from, k.to])); }, old ? null : d.cats);
    (bins || []).forEach((p, i) => { const n = `${id}.${i}.bin`; files.push(n); give(n, p); });
    await giveList(); tell(files, old ? null : d.cats, why.trim());
  };
  return {
    async get() { const r = rows(c).find(r => r[0] === id); return snap(id, r && r[1]) },
    set: put,
    async update(d) { const r = rows(c).find(r => r[0] === id); return put({ ...(r ? r[1] : {}), ...d }) },
    async delete() {
      if (!admin) throw { code: 'invalid_argument' };
      if (c === 'catalogs') {
        const why = await publish(id, null); list = list.filter(x => x.id !== id);
        if (!why) tellLive(l => !l.some(c => c.id === id), null, true); else { await giveList(); tell(['catalogos.json'], null, why.trim()); }
      }
      else { const t = store.get('db:' + c, {}); delete t[id]; store.set('db:' + c, t); }
      fire();
    }
  };
}
let ready, n = 0;
const caps = {
  db: { collection: c => query(c), doc },
  user: { id: async () => null, isOwner: async () => admin, can: async () => admin },
  downloads: { save: async f => give(f.filename, f.data) },
  assets: { upload: async b => { const id = 'b' + ++n; blobs.set(id, b); return { id } }, delete: async () => {} }
};
self.claude = { use: async k => { await (ready = ready || begin()); return caps[k] || null } };
self.Nube = { pack };
}
