// Hace funcionar la página fuera de claude.ai (GitHub Pages).
// Los catálogos están cifrados: solo se abren con la clave. Las observaciones quedan en el navegador de cada persona.
{
const enc = new TextEncoder(), dec = new TextDecoder();
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)) }
};
const b64 = u => { let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s) };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const PART = 8 * 1024 * 1024;   // GitHub acepta hasta 25 MB por archivo desde el navegador

async function makeKey(pass, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pass.trim()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return o;
}
const open = async (key, b) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)));

// Un catálogo: largo del índice (4 bytes), índice en JSON y las imágenes seguidas.
async function pack(key, pages, blobs) {
  const imgs = []; let at = 0;
  for (const b of blobs) { const u = new Uint8Array(await b.arrayBuffer()); imgs.push([at, u]); at += u.length; }
  const head = enc.encode(JSON.stringify(pages.map((p, n) => ({ a: p.a, i: p.i, o: imgs[n][0], l: imgs[n][1].length }))));
  const all = new Uint8Array(4 + head.length + at);
  new DataView(all.buffer).setUint32(0, head.length); all.set(head, 4);
  for (const [o, u] of imgs) all.set(u, 4 + head.length + o);
  const s = await seal(key, all), out = [];
  for (let i = 0; i < s.length; i += PART) out.push(s.slice(i, i + PART));
  return out;
}
async function sealList(key, salt, list) { return JSON.stringify({ salt: b64(salt), datos: b64(await seal(key, enc.encode(JSON.stringify(list)))) }); }

let key, salt, list = [];
const live = new Map(), blobs = new Map(), subs = [];
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.has('admin')) store.set('admin', true);
const admin = store.get('admin', false);

async function unlock() {
  const r = await fetch('catalogos.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('No se encontró catalogos.json');
  const f = await r.json(); salt = un64(f.salt);
  const attempt = async p => { const k = await makeKey(p, salt); list = JSON.parse(dec.decode(await open(k, un64(f.datos)))); key = k; store.set('clave', p); };
  const saved = hash.get('clave') || store.get('clave', '');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (saved) try { return await attempt(saved); } catch {}
  const d = document.createElement('dialog');
  d.innerHTML = '<form><h2>Clave de acceso</h2><label>Escribe la clave que te enviaron<input id="claveIn" autocomplete="off" autocapitalize="off" spellcheck="false"></label><p class="alert" id="claveE" hidden></p><div class="end"><button class="main">Entrar</button></div></form>';
  document.body.append(d); d.oncancel = e => e.preventDefault(); d.showModal();
  await new Promise(ok => d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const b = d.querySelector('button'), m = d.querySelector('#claveE'); b.disabled = true; m.hidden = true;
    try { await attempt(d.querySelector('#claveIn').value); d.close(); d.remove(); ok(); } catch { m.textContent = 'La clave no es correcta.'; m.hidden = false; }
    b.disabled = false;
  });
}

async function loadCatalog(id) {
  if (live.has(id)) return live.get(id);
  const c = list.find(c => c.id === id), got = []; let done = 0;
  const say = document.getElementById('eP');
  for (let i = 0; i < c.files; i++) {
    const r = await fetch(`${id}.${i}.bin`); if (!r.ok) throw new Error('Falta un archivo del catálogo');
    const rd = r.body.getReader();
    for (;;) { const { done: end, value } = await rd.read(); if (end) break; got.push(value); done += value.length; say.textContent = `Descargando ${Math.min(100, Math.round(done / c.size * 100))} %`; }
  }
  const all = new Uint8Array(done); let at = 0; for (const g of got) { all.set(g, at); at += g.length; }
  const u = await open(key, all), n = new DataView(u.buffer).getUint32(0), head = JSON.parse(dec.decode(u.subarray(4, 4 + n)));
  const pages = head.map(p => ({ a: p.a, i: p.i, u: URL.createObjectURL(new Blob([u.subarray(4 + n + p.o, 4 + n + p.o + p.l)], { type: 'image/jpeg' })) }));
  live.set(id, pages); return pages;
}

function give(name, data) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const giveList = async () => give('catalogos.json', await sealList(key, salt, list));
function tell(files) {
  const d = document.createElement('dialog');
  d.innerHTML = '<div class="in"><h2>Falta subirlo a GitHub</h2><p></p><p>En tu repositorio usa Add file, Upload files, arrastra los archivos y pulsa Commit changes. En un par de minutos tus compañeros verán el cambio.</p><div class="end"><button class="main">Entendido</button></div></div>';
  d.querySelector('p').textContent = 'Se descargaron estos archivos: ' + files.join(', ') + '.';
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
      const ps = drafts[id], bl = ps.map(p => blobs.get(p.u.slice(7))), parts = await pack(key, ps, bl);
      live.set(id, ps.map((p, i) => ({ ...p, u: URL.createObjectURL(bl[i]) })));
      d = { ...d, parts: 1, files: parts.length, size: parts.reduce((n, p) => n + p.length, 0) };
      parts.forEach((p, i) => { const n = `${id}.${i}.bin`; files.push(n); give(n, p); });
      list = [...list, { id, ...d }]; delete drafts[id]; blobs.clear();
    } else list = list.map(x => x.id === id ? { id, ...d } : x);
    await giveList(); fire(); tell(files);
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
self.claude = { use: async k => { await (ready = ready || unlock()); return caps[k] || null } };
self.Nube = { makeKey, pack, sealList };
}
