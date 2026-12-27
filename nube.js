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
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.has('admin')) store.set('admin', true);
const admin = store.get('admin', false);

if (location.hash) history.replaceState(null, '', location.pathname + location.search);
async function begin() {
  const r = await fetch('catalogos.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('No se encontró catalogos.json');
  list = await r.json();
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
function tell(files, cats) {
  const d = document.createElement('dialog');
  d.innerHTML = '<div class="in"><h2>Falta subirlo a GitHub</h2><p id="tC" style="white-space:pre-line" hidden></p><p id="tF"></p><p>En tu repositorio usa Add file, Upload files, arrastra los archivos y pulsa Commit changes. En un par de minutos tus compañeros verán el cambio.</p><div class="end"><button class="main">Entendido</button></div></div>';
  if (cats) { const c = d.querySelector('#tC'); c.hidden = false; c.textContent = 'Primero revisa las categorías que reconocí:\n' + cats.map(c => c.name + ': páginas ' + c.from + ' a ' + c.to).join('\n') + '\nSi alguna no es correcta, cámbiala en Ajustes y sube el último catalogos.json.'; }
  d.querySelector('#tF').textContent = 'Se descargaron estos archivos: ' + files.join(', ') + '.';
  d.querySelector('button').onclick = () => { d.close(); d.remove(); }; document.body.append(d); d.showModal();
}

// Base de datos: catálogos desde los archivos; observaciones y estados en este navegador.
const rows = c => c === 'catalogs' ? list.map(({ id, ...d }) => [id, d]) : Object.entries(store.get('db:' + c, {}));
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
    const old = list.find(x => x.id === id), files = ['catalogos.json'];
    if (!old) {
      const ps = drafts[id], bl = ps.map(p => blobs.get(p.u.slice(7))), parts = await pack(ps, bl);
      live.set(id, ps.map((p, i) => ({ ...p, u: URL.createObjectURL(bl[i]) })));
      d = { ...d, parts: 1, files: parts.length, size: parts.reduce((n, p) => n + p.length, 0) };
      parts.forEach((p, i) => { const n = `${id}.${i}.bin`; files.push(n); give(n, p); });
      list = [...list, { id, ...d }]; delete drafts[id]; blobs.clear();
    } else list = list.map(x => x.id === id ? { id, ...d } : x);
    await giveList(); fire(); tell(files, old ? null : d.cats);
  };
  return {
    async get() { const r = rows(c).find(r => r[0] === id); return snap(id, r && r[1]) },
    set: put,
    async update(d) { const r = rows(c).find(r => r[0] === id); return put({ ...(r ? r[1] : {}), ...d }) },
    async delete() {
      if (!admin) throw { code: 'invalid_argument' };
      if (c === 'catalogs') { list = list.filter(x => x.id !== id); await giveList(); tell(['catalogos.json']); }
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
