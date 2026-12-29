// Busca en la imagen de la página la foto que corresponde a cada artículo. Trabaja en el navegador y sirve para cualquier catálogo.
(function () {
  const W = 300, done = new WeakMap();
  const gap = (a, b) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

  // Zonas con dibujo: junta los bordes cercanos y devuelve el rectángulo de cada una.
  function blobs(px, w, h, labels, EDGE) {
    const m = new Uint8Array(w * h), at = (x, y) => (y * w + x) * 4;
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const i = at(x, y), r = i + 4, d = i + w * 4; let g = 0;
      for (let k = 0; k < 3; k++) g = Math.max(g, Math.abs(px[i + k] - px[r + k]), Math.abs(px[i + k] - px[d + k]));
      if (g > EDGE) m[y * w + x] = 1;
    }
    for (const l of labels) for (let y = Math.max(0, l.y0 - 2 | 0); y < Math.min(h, l.y1 + 3); y++) for (let x = Math.max(0, l.x0 - 2 | 0); x < Math.min(w, l.x1 + 3); x++) m[y * w + x] = 0;
    const seen = new Uint8Array(w * h), out = [], q = [];
    for (let s = 0; s < m.length; s++) {
      if (!m[s] || seen[s]) continue;
      const b = { x0: w, y0: h, x1: 0, y1: 0, n: 0 }; q.length = 0; q.push(s); seen[s] = 1;
      while (q.length) {
        const c = q.pop(), x = c % w, y = c / w | 0; b.n++;
        b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
        for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const X = x + u, Y = y + v, j = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && m[j] && !seen[j]) { seen[j] = 1; q.push(j); } }
      }
      out.push(b);
    }
    return out;
  }

  // Reparte las fotos entre los textos para que la suma de distancias sea la menor.
  function match(labels, fs) {
    const cost = labels.map(l => fs.map(f => gap(l, f) + 0.15 * Math.hypot((l.x0 + l.x1 - f.x0 - f.x1) / 2, (l.y0 + l.y1 - f.y0 - f.y1) / 2)));
    let best = Infinity, ans = labels.map(() => -1); const cur = [], used = new Set(), MISS = 160;
    let steps = 0;
    (function go(i, s) {
      if (s >= best || ++steps > 200000) return; if (i === labels.length) { best = s; ans = cur.slice(); return; }
      fs.map((_, j) => j).filter(j => !used.has(j)).sort((a, b) => cost[i][a] - cost[i][b]).slice(0, 6).forEach(j => { used.add(j); cur[i] = j; go(i + 1, s + cost[i][j]); used.delete(j); });
      cur[i] = -1; go(i + 1, s + MISS);
    })(0, 0);
    return ans;
  }

  // El recorte lleva la foto y, al lado, los datos del artículo tal como salen en el catálogo.
  function find(px, w, h, items) {
    return shots(px, w, h, items).map((f, i) => {
      const [x, y, c, d] = items[i].r.map(Number), m = .02, n = m * w / h;
      const x0 = Math.max(0, Math.min(f.x, x - m)), y0 = Math.max(0, Math.min(f.y, y - n)), x1 = Math.min(1, Math.max(f.x + f.w, x + c + m)), y1 = Math.min(1, Math.max(f.y + f.h, y + d + n));
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, ok: f.ok };
    });
  }
  function shots(px, w, h, items) {
    const a = cut(px, w, h, items, 14);
    const over = (p, q) => Math.max(0, Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y)) / Math.min(p.w * p.h, q.w * q.h);
    const b = cut(px, w, h, items, 6); 
    // Los zapatos claros sobre fondo claro casi no tienen borde: la segunda lectura completa lo que falta.
    return a.map((f, i) => {
      const s = b[i]; if (!s.ok) return f; if (!f.ok) return a.some(g => g.ok && over(g, s) > .3) ? f : s;
      const x = Math.min(f.x, s.x), y = Math.min(f.y, s.y), u = { x, y, w: Math.max(f.x + f.w, s.x + s.w) - x, h: Math.max(f.y + f.h, s.y + s.h) - y, ok: true };
      return over(f, s) > .5 && u.w * u.h < 3 * f.w * f.h && !a.some((g, j) => j !== i && g.ok && over(g, u) > Math.max(.12, over(g, f))) ? u : f;
    });
  }
  function cut(px, w, h, items, EDGE) {
    const labels = items.map(a => { const [x, y, c, d] = a.r.map(Number); return { x0: x * w, y0: y * h, x1: (x + c) * w, y1: (y + d) * h }; });
    let bs = blobs(px, w, h, labels, EDGE).filter(b => !(b.x1 - b.x0 > w * .85 && b.y1 - b.y0 > h * .6));
    const big = b => (b.x1 - b.x0) * (b.y1 - b.y0) > w * h * .012 && b.x1 - b.x0 > w * .08 && b.y1 - b.y0 > h * .035;
    const fs = bs.filter(big), ans = match(labels, fs);
    return labels.map((l, i) => {
      const f = ans[i] >= 0 ? { ...fs[ans[i]] } : null;
      let ok = !!f && f.x1 - f.x0 < w * .8 && f.y1 - f.y0 < h * .55 && gap(l, f) < w * .3, b = f;
      if (ok) bs.forEach(s => { if (!fs.includes(s) && s.n > 6 && gap(s, f) < 8) { b.x0 = Math.min(b.x0, s.x0); b.x1 = Math.max(b.x1, s.x1); b.y0 = Math.min(b.y0, s.y0); b.y1 = Math.max(b.y1, s.y1); } });
      else {   // Fotos de ambiente: no se puede separar el zapato, así que se acerca la zona del texto.
        const cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2, k = items.length > 1 ? 1 : 1.5, W2 = Math.min(w, w * .9 * k), H2 = Math.min(h, h * .42 * k);
        const x0 = Math.min(Math.max(0, cx - W2 / 2), w - W2), y0 = Math.min(Math.max(0, cy - H2 / 2), h - H2); b = { x0, y0, x1: x0 + W2, y1: y0 + H2 };
      }
      const p = ok ? w * .025 : 0, x0 = Math.max(0, b.x0 - p), y0 = Math.max(0, b.y0 - p), x1 = Math.min(w, b.x1 + p + 1), y1 = Math.min(h, b.y1 + p + 1);
      return { x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h, ok };
    });
  }

  // Devuelve el recorte de cada artículo de la página, en fracciones del ancho y del alto.
  function page(p) {
    if (!done.has(p)) done.set(p, (async () => {
      const im = new Image(); im.src = p.u; await im.decode();
      const w = W, h = Math.round(W * im.naturalHeight / im.naturalWidth), c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, h);
      return find(x.getImageData(0, 0, w, h).data, w, h, p.i);
    })().catch(e => { done.delete(p); throw e; }));
    return done.get(p);
  }
  self.Foto = { page, find };
})();
