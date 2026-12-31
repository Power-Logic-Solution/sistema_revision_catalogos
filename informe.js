// PDF para quien edita el catálogo: cada página observada con sus artículos numerados y las correcciones al lado.
(function () {
  const SRC = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  let lib;
  const load = () => self.jspdf ? Promise.resolve() : lib = lib || new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = SRC; s.onload = ok;
    s.onerror = () => { lib = null; no(new Error('sin lector')); }; document.head.append(s);
  });
  const INK = [22, 50, 79], TXT = [28, 36, 46], MUTE = [92, 105, 120], RED = [200, 16, 46], OK = [20, 113, 63], LINE = [205, 213, 222];
  // Las letras del PDF no incluyen emojis ni símbolos poco comunes.
  const t = s => String(s ?? '').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...').replace(/•/g, '-').replace(/\t/g, ' ').replace(/[^\n\x20-\x7e\xa0-\xff]/g, '').trim();
  const W = 297, H = 210, M = 10, TOP = 24, BOT = 198;

  // notes: solo lo que hay que corregir. catOf(página) devuelve la categoría.
  async function make({ name, cats, pages, notes, catOf, step }) {
    await load();
    const d = new jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    const font = (size, color, bold) => { d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(size); d.setTextColor(...color); };
    const lh = size => size * .3528 * 1.28;
    const byPage = new Map();
    notes.slice().sort((a, b) => a.page - b.page || a.at - b.at).forEach(o => { if (!byPage.has(o.page)) byPage.set(o.page, []); byPage.get(o.page).push(o); });
    const nums = [...byPage.keys()];

    // Portada con el resumen
    d.setFillColor(...INK); d.rect(0, 0, W, 46, 'F');
    font(26, [255, 255, 255], true); d.text('Correcciones del catálogo', M + 4, 22);
    font(15, [255, 255, 255]); d.text(d.splitTextToSize(t(name), W - 30)[0], M + 4, 34);
    font(12, TXT); let y = 60;
    d.text(`${notes.length} ${notes.length === 1 ? 'corrección' : 'correcciones'} en ${nums.length} ${nums.length === 1 ? 'página' : 'páginas'}. Generado el ${new Date().toLocaleDateString('es')}.`, M + 4, y); y += 7;
    font(10.5, MUTE); d.text('El número de cada recuadro rojo corresponde a la corrección escrita al lado. La casilla sirve para marcar lo ya corregido.', M + 4, y); y += 14;
    const cols = [M + 4, 80, 112, 144];
    font(10, MUTE, true); ['Categoría', 'Correcciones', 'Quitar', 'Páginas por corregir'].forEach((s, i) => d.text(s, cols[i], y));
    y += 3; d.setDrawColor(...INK); d.setLineWidth(.5); d.line(M + 4, y, W - M - 4, y); y += 7;
    const groups = cats.map(c => [c.name, c.id]); if (notes.some(o => !catOf(o.page))) groups.push(['Sin categoría', undefined]);
    for (const [nm, id] of groups) {
      const l = notes.filter(o => (catOf(o.page) || {}).id === id);
      font(11, TXT); const ps = d.splitTextToSize([...new Set(l.map(o => o.page))].sort((a, b) => a - b).join(', ') || 'Ninguna', W - M - 4 - cols[3]);
      if (y + ps.length * 5 > BOT) { d.addPage(); y = 20; }
      font(11, TXT, true); d.text(d.splitTextToSize(t(nm), 62)[0] || '', cols[0], y);
      font(11, TXT); d.text(String(l.length), cols[1], y); d.text(String(new Set(l.filter(o => o.dec === 'no' || (o.tip || []).includes('Quitar')).map(o => o.page + '|' + o.code)).size), cols[2], y);
      for (const s of ps) { if (y > BOT) { d.addPage(); y = 20; } d.text(s, cols[3], y); y += 5; }
      d.setDrawColor(...LINE); d.setLineWidth(.2); d.line(M + 4, y - 1, W - M - 4, y - 1); y += 5;
    }

    for (let k = 0; k < nums.length; k++) {
      const n = nums[k], p = pages[n - 1], l = byPage.get(n);
      step && step(k + 1, nums.length);
      const img = new Uint8Array(await (await fetch(p.u)).arrayBuffer());
      const a = +p.a || 1.45, ih = Math.min(BOT - TOP, 135 * a), iw = ih / a, cx = M + iw + 9, cw = W - M - cx;
      // Varias observaciones del mismo artículo llevan un solo número.
      const items = []; l.forEach(o => { let i = items.find(i => i.code === (o.code || '')); if (!i) items.push(i = { code: o.code || '', o, l: [] }); i.l.push(o); });
      const pos = i => { const x = p.i.find(x => x.c === i.code); return i.code && x ? +x.r[1] * 1000 + +x.r[0] : -1; };
      items.sort((x, y) => pos(x) - pos(y));
      let first = true;
      const sheet = () => {
        d.addPage();
        font(16, INK, true); d.text('Página ' + n + (first ? '' : ' (continuación)'), M, 15);
        const w = d.getTextWidth('Página ' + n + (first ? '' : ' (continuación)')); font(12, MUTE); d.text(t((catOf(n) || {}).name), M + w + 5, 15);
        d.text(t(name).slice(0, 70), W - M, 15, { align: 'right' });
        d.setDrawColor(...INK); d.setLineWidth(.5); d.line(M, 19, W - M, 19);
        d.addImage(img, 'JPEG', M, TOP, iw, ih, 'p' + n, 'NONE');
        d.setDrawColor(...LINE); d.setLineWidth(.2); d.rect(M, TOP, iw, ih);
        items.forEach((i, j) => {
          if (!i.code) return;
          p.i.filter(x => x.c === i.code).forEach(x => {
            const [rx, ry, rw, rh] = x.r.map(Number), X = M + Math.max(0, rx - .012) * iw, Y = TOP + Math.max(0, ry - .008) * ih;
            d.setDrawColor(...RED); d.setLineWidth(.6); d.roundedRect(X, Y, Math.min(M + iw - X, (rw + .024) * iw), Math.min(TOP + ih - Y, (rh + .016) * ih), .8, .8);
            badge(Math.max(M + 2.8, X), Math.max(TOP + 2.8, Y), j + 1);
          });
        });
        first = false; y = TOP + 1;
      };
      const badge = (x, y, s) => { d.setFillColor(...RED); d.setDrawColor(255, 255, 255); d.setLineWidth(.3); d.circle(x, y, 2.8, 'FD'); font(8.5, [255, 255, 255], true); d.text(String(s), x, y + 1.05, { align: 'center' }); };
      const put = (s, size, color, bold, x = cx + 9, w = cw - 9) => {
        s = t(s); if (!s) return;
        font(size, color, bold);
        for (const q of d.splitTextToSize(s, w)) { if (y + lh(size) > BOT) { sheet(); font(size, color, bold); } y += lh(size); d.text(q, x, y - lh(size) * .25); }
      };
      sheet();
      items.forEach((i, j) => {
        const o = i.o;
        if (y > TOP + 2) { y += 2; d.setDrawColor(...LINE); d.setLineWidth(.2); if (y < BOT) d.line(cx, y, W - M, y); y += 3; }
        if (y + 26 > BOT) sheet();
        badge(cx + 3, y + 3, j + 1);
        d.setDrawColor(...MUTE); d.setLineWidth(.35); d.rect(W - M - 5, y + .6, 4.6, 4.6);
        put(i.code ? o.name || i.code : 'Toda la página', 12, INK, true, cx + 9, cw - 17);
        if (i.code) put([o.code, o.color, o.sizes, o.price].filter(Boolean).join(', '), 9, MUTE);
        i.l.forEach(o => {
          y += 1.2;
          if (o.dec === 'mal') put('Hay que mejorar cómo se ve', 11, RED, true);
          if (o.dec === 'no') put('No entra en el catálogo', 11, RED, true);
          if ((o.tip || []).length) put('Corregir: ' + o.tip.join(', '), 10.5, RED, true);
          put(o.text, 10.5, TXT);
          if (o.fix) put('Cómo subsanar: ' + o.fix, 10.5, OK, true);
          put('Observado por ' + o.who, 8.5, MUTE);
        });
      });
    }
    const T = d.getNumberOfPages();
    for (let i = 2; i <= T; i++) { d.setPage(i); font(8.5, MUTE); d.text(`Hoja ${i} de ${T}`, W - M, 205, { align: 'right' }); }
    return d.output('blob');
  }
  self.Informe = { make };
})();
