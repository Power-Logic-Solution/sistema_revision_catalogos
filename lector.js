// Lee el texto de cada página de un catálogo PDF y reconoce los artículos.
// Orden habitual: nombre, código, color, tallas y precio (en niños: nombre, color, código + tallas).
(function () {
  const CODE = /(?:^|\s)((?=[0-9A-Z]*\d{5})[0-9A-Z]{7,10})(?=\s|$)/i;
  const SIZE = /EUR\b|^\d{2}\s*-\s*\d{2}$/i;
  const PRICE = /\d\s*Bs|Bs\.?\s*\d|^#N\/D$/i;
  const NOISE = /^(taco|plataforma|\(?para (el|ella)|luces en|la suela|pedir )/i;

  // Une los trozos de texto que están en el mismo renglón.
  function lines(items) {
    const out = [];
    for (const it of items.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      const l = out.find(l => Math.abs(l.y - it.y) <= 2.5 && it.x - (l.x + l.w) < (CODE.test(l.s) ? 16 : 5) && it.x - (l.x + l.w) > -6);
      if (l) {
        l.s += (it.x - (l.x + l.w) > 1 ? ' ' : '') + it.s;
        l.w = it.x + it.w - l.x;
        l.h = Math.max(l.h, it.h);
      } else out.push({ ...it });
    }
    return out.map(l => ({ ...l, s: l.s.replace(/\s+/g, ' ').trim() }));
  }

  // items: [{s, x, y (línea base desde arriba), w, h}]
  function readPage(items, W, H) {
    const ls = lines(items.filter(i => i.s.trim()));
    const used = new Set(), found = [];
    const near = (a, b) => Math.abs(a.x - b.x) <= 14;
    const codes = ls.filter(l => CODE.test(l.s)).sort((a, b) => a.y - b.y);
    const groups = [];
    for (const c of codes) {
      const g = groups.find(g => near(g[g.length - 1], c) && c.y - g[g.length - 1].y < 21);
      if (g) g.push(c); else groups.push([c]);
    }
    groups.forEach(g => g.forEach(c => used.add(c)));
    for (const g of groups) {
      const box = g.slice();
      const above = [];
      let cur = g[0];
      while (above.length < 2) {
        const u = ls.filter(l => !used.has(l) && near(l, cur) && l.y < cur.y && cur.y - l.y <= 19 && !PRICE.test(l.s) && !NOISE.test(l.s)).sort((a, b) => b.y - a.y)[0];
        if (!u) break;
        above.unshift(u); used.add(u); cur = u;
      }
      const below = [];
      cur = g[g.length - 1];
      while (below.length < 8) {
        const d = ls.filter(l => !used.has(l) && near(l, cur) && l.y > cur.y && l.y - cur.y <= 24).sort((a, b) => a.y - b.y)[0];
        if (!d) break;
        below.push(d); used.add(d); cur = d;
        if (PRICE.test(d.s)) break;
      }
      box.push(...above, ...below);
      const cs = g.map(l => l.s.match(CODE)[1]);
      const sz = g.map(l => l.s.replace(CODE, '').trim()).filter(Boolean);
      const price = below.find(l => PRICE.test(l.s));
      const size = below.find(l => l !== price && SIZE.test(l.s));
      const rest = below.filter(l => l !== price && l !== size);
      const x0 = Math.min(...box.map(l => l.x)), y0 = Math.min(...box.map(l => l.y - l.h));
      const x1 = Math.max(...box.map(l => l.x + l.w)), y1 = Math.max(...box.map(l => l.y + 2));
      const r = v => Math.round(v * 1e4) / 1e4;
      found.push({
        p: above[0] ? above[0].s : '',
        c: cs.join(' / '),
        k: above[1] ? above[1].s : rest[0] ? rest[0].s : '',
        t: sz.length ? sz.join(' / ') : size ? size.s : '',
        b: price ? price.s : '',
        r: [r(x0 / W), r(y0 / H), r((x1 - x0) / W), r((y1 - y0) / H)]
      });
    }
    found.sort((a, b) => a.r[1] - b.r[1] || a.r[0] - b.r[0]);
    // Un separador de sección es una página con título muy grande y sin artículos.
    const big = found.length ? '' : ls.filter(l => l.h >= W * 0.055).map(l => l.s).join(' ');
    return { items: found, title: big };
  }

  const KINDS = [
    ['Dama', /DAMA|MUJER|WOMEN/i], ['Varón', /VAR[OÓ]N|HOMBRE|CABALLERO/i], ['Deporte', /DEPORT|SPORT/i],
    ['Niño y niña', /NI[ÑN][OA]|INFANTIL|KIDS|ESCOLAR|BEB[EÉ]/i], ['Accesorios', /ACCESORI|CARE|CUIDADO/i]
  ];
  // Arma los rangos de páginas de cada categoría a partir de los separadores.
  // Si falta el separador, la categoría se deduce: niños por tallas desde 30 o menos; accesorios por códigos 97 y 99.
  function guess(items) {
    if (!items.length) return '';
    if (items.every(a => /^9[79]\d{6}/.test(a.c))) return 'Accesorios';
    if (items.every(a => { const m = a.t.match(/(\d{2})\s*-\s*\d{2}/); return m && +m[1] <= 30; })) return 'Niño y niña';
    return '';
  }
  function categories(titles, pages = []) {
    const cats = [];
    titles.forEach((t, i) => {
      const g = t ? '' : guess((pages[i] || { i: [] }).i);
      const k = t ? KINDS.find(k => k[1].test(t)) : g && [g];
      const last = cats[cats.length - 1];
      if (k && (!last || last.name !== k[0])) cats.push({ name: k[0], from: i + 1, to: i + 1 });
      else if (last) last.to = i + 1;
    });
    return cats.length ? cats : [{ name: 'General', from: 1, to: titles.length }];
  }

  const LIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  let lib;
  function load() {
    return lib = lib || new Promise((ok, no) => {
      if (self.pdfjsLib) return ok();
      const s = document.createElement('script');
      s.src = LIB + 'pdf.min.js'; s.onload = ok;
      s.onerror = () => { lib = null; no(new Error('No se pudo cargar el lector de PDF')); };
      document.head.append(s);
    }).then(() => { pdfjsLib.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.js'; });
  }

  // Convierte un PDF en imágenes y artículos. onPage(n, total, blob) guarda la imagen y devuelve su dirección.
  async function read(data, onPage) {
    await load();
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    const pages = [], titles = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const pg = await pdf.getPage(n), v1 = pg.getViewport({ scale: 1 });
      const v = pg.getViewport({ scale: 1100 / v1.width });
      const c = document.createElement('canvas');
      c.width = Math.round(v.width); c.height = Math.round(v.height);
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      // 'print' evita que la carga se detenga si la pestaña queda en segundo plano.
      await pg.render({ canvasContext: x, viewport: v, intent: 'print' }).promise;
      const tc = await pg.getTextContent();
      const its = tc.items.filter(i => i.str && i.str.trim()).map(i => {
        const [px, py] = v1.convertToViewportPoint(i.transform[4], i.transform[5]);
        return { s: i.str, x: px, y: py, w: i.width, h: i.height || Math.abs(i.transform[3]) || 8 };
      });
      const got = readPage(its, v1.width, v1.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
      c.width = c.height = 0;
      const u = await onPage(n, pdf.numPages, blob);
      pages.push({ u, a: Math.round(v1.height / v1.width * 1e4) / 1e4, i: got.items });
      titles.push(got.title);
      pg.cleanup();
    }
    pdf.destroy();
    return { pages, cats: categories(titles, pages), titles };
  }
  self.Lector = { read, readPage, categories };
})();
