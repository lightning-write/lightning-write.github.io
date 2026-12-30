/* 라이트닝 라이트 — 원본 모양 그대로 전자책으로 (불러오기 → 변환 → 「원본 모양」)
   - EPUB: 원본 파일을 그대로 두고 책 제목과 표지만 새로 정한다. 본문·그림·CSS·글꼴·차례는 건드리지 않는다
   - PDF → EPUB: 원본에서 제목 크기와 자리·정렬·들여쓰기·띄운 간격·줄 간격·새 쪽·그림을 재어(look) 흐르는 전자책에 옮긴다
   window.__orig = {epubMaker, lookMaker, lookOf, epubCover, loadImg} */
(() => {
'use strict';
const W = window.__wongo, B = window.__books;
if(!W || !B || typeof document === 'undefined') return;
const X = B._, paraText = B.paraText;
const DC = 'http://purl.org/dc/elements/1.1/', OPF = 'http://www.idpf.org/2007/opf';
const esc = X.esc, squash = t => String(t).replace(/[\s\u00a0]+/g, ' ').trim();

/* ================= EPUB: 제목과 표지만 새로 ================= */
/* f: 원본 파일, opt: {title, cover(캔버스: 새 표지. 없으면 원본 표지 그대로)} */
async function epubRemake(f, opt){
  const pkg = await X.epubPkg(f), {z, opf, opfPath} = pkg, title = opt.title || pkg.title, extra = [];
  const md = opf.getElementsByTagNameNS('*', 'metadata')[0], sp = opf.getElementsByTagNameNS('*', 'spine')[0], v3 = /^3/.test(opf.documentElement.getAttribute('version') || '');
  const t0 = [...md.getElementsByTagNameNS('*', 'title')].find(e => e.namespaceURI === DC || /^dc:/.test(e.nodeName));
  if(t0 && title !== squash(t0.textContent)){
    t0.textContent = title; t0.removeAttribute('opf:file-as'); const id = t0.getAttribute('id');
    if(id) for(const m of [...md.getElementsByTagNameNS('*', 'meta')]) if(m.getAttribute('refines') === '#' + id && /file-as|alternate-script/.test(m.getAttribute('property'))) m.remove();
  }
  if(v3){ const m = [...md.getElementsByTagNameNS('*', 'meta')].find(e => e.getAttribute('property') === 'dcterms:modified'); if(m) m.textContent = new Date().toISOString().replace(/\.\d+Z$/, 'Z'); }
  if(opt.cover){
    const c = await coverItem(pkg), type = c && /^image\/(jpeg|png)$/.test(c.type) ? c.type : null;
    const bytes = async t => new Uint8Array(await (await new Promise(ok => opt.cover.toBlob(ok, t, .92))).arrayBuffer());
    if(type) extra.push({name: c.href, data: await bytes(type), store: true});
    else {
      const dir = opfPath.includes('/') ? opfPath.replace(/[^/]*$/, '') : '', mf = opf.getElementsByTagNameNS('*', 'manifest')[0], add = (id, href, mt, pr) => { const e = opf.createElementNS(OPF, 'item'); e.setAttribute('id', id); e.setAttribute('href', href); e.setAttribute('media-type', mt); if(pr && v3) e.setAttribute('properties', pr); mf.appendChild(e); };
      for(const it of opf.getElementsByTagNameNS('*', 'item')) if(/\bcover-image\b/.test(it.getAttribute('properties') || '')){ const v = it.getAttribute('properties').replace(/\s*\bcover-image\b/, '').trim(); if(v) it.setAttribute('properties', v); else it.removeAttribute('properties'); }
      add('lw-cover-img', 'lw-cover.jpg', 'image/jpeg', 'cover-image'); add('lw-cover', 'lw-cover.xhtml', 'application/xhtml+xml', 'svg');
      for(const m of [...md.getElementsByTagNameNS('*', 'meta')]) if(m.getAttribute('name') === 'cover') m.remove();
      const m = opf.createElementNS(OPF, 'meta'); m.setAttribute('name', 'cover'); m.setAttribute('content', 'lw-cover-img'); md.appendChild(m);
      const r = opf.createElementNS(OPF, 'itemref'); r.setAttribute('idref', 'lw-cover'); sp.insertBefore(r, sp.firstChild);
      extra.push({name: dir + 'lw-cover.jpg', data: await bytes('image/jpeg'), store: true}, {name: dir + 'lw-cover.xhtml', data: new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ko"><head><title>' + esc(title) + '</title><style type="text/css">body{margin:0;padding:0;text-align:center}</style></head><body><div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100%" height="100%" viewBox="0 0 1200 1600" preserveAspectRatio="xMidYMid meet"><image width="1200" height="1600" xlink:href="lw-cover.jpg"/></svg></div></body></html>\n')});
    }
  }
  // 묶기: 책 정보와 표지만 새로 쓰고 나머지는 원본 그대로
  const u8 = s => new TextEncoder().encode(s), xml = new XMLSerializer().serializeToString(opf).replace(/^\s*<\?xml[^>]*\?>\s*/, '');
  const over = new Map(extra.map(x => [x.name, x])), out = [{name: 'mimetype', data: u8('application/epub+zip'), store: true}];
  for(const n of z.names){
    if(n === 'mimetype' || n.endsWith('/') || n === 'META-INF/signatures.xml') continue;
    if(over.has(n)){ out.push(over.get(n)); over.delete(n); continue; }
    out.push({name: n, data: n === opfPath ? u8('<?xml version="1.0" encoding="UTF-8"?>\n' + xml + '\n') : await z.get(n), store: /\.(jpe?g|png|gif|webp|mp3|m4a|mp4|woff2?)$/i.test(n)});
  }
  out.push(...over.values());
  return new Blob([await Hangul.zip(out)], {type: 'application/epub+zip'});
}
/* 원본 표지 그림: EPUB3 cover-image → EPUB2 meta cover → 표지 쪽의 첫 그림 → 그림만 있는 첫 파일 */
async function coverItem(pkg){
  const {opf, items, z, opfPath, XP, spine} = pkg, isPic = it => it && /^image\//.test(it.type) && z.names.includes(it.href);
  let it = [...items.values()].find(x => /\bcover-image\b/.test(x.props)); if(isPic(it)) return it;
  const m = [...opf.getElementsByTagNameNS('*', 'meta')].find(e => e.getAttribute('name') === 'cover'); it = m && items.get(m.getAttribute('content')); if(isPic(it)) return it;
  const g = [...opf.getElementsByTagNameNS('*', 'reference')].find(e => /cover/i.test(e.getAttribute('type') || '')), page = g ? X.resolvePath(opfPath, g.getAttribute('href')) : spine[0] && spine[0].it.href, t = page && await z.text(page); if(!t) return null;
  const body = X.spineDoc(XP, t), pics = [...body.querySelectorAll('img,image')]; if(!pics.length || (!g && (pics.length > 1 || body.textContent.trim().length > 60))) return null;
  const src = pics[0].getAttribute('src') || pics[0].getAttribute('xlink:href') || pics[0].getAttributeNS('http://www.w3.org/1999/xlink', 'href') || pics[0].getAttribute('href'), href = X.resolvePath(page, src);
  it = [...items.values()].find(x => x.href === href); return isPic(it) ? it : null;
}
const loadImg = blob => new Promise(ok => { const u = URL.createObjectURL(blob), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => { URL.revokeObjectURL(u); ok(null); }; im.src = u; });
async function epubCover(f){ try{ const pkg = await X.epubPkg(f), it = await coverItem(pkg); return it ? await loadImg(new Blob([await pkg.z.get(it.href)], {type: it.type})) : null; }catch(e){ return null; } }


/* ================= PDF의 모양 재기 =================
   ps: books.js pdfBook(…, lay)의 문단(ln: 원본의 줄). 넘긴 차례대로 본다(숨긴 문단은 빼고 넘긴다).
   → {geom, items}: items는 문단마다 {sz 본문 대비 글자 크기, al 정렬, ml·mr 들임, fi 첫 줄 들여쓰기, sb 앞 간격, pb 새 쪽, top 새 쪽에서 내려온 높이, b·i},
     그림은 {img:{data,w,h}, wr 단 폭 대비 너비}. 길이는 모두 pt */
const pct = (a, q) => { if(!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
const med = a => pct(a, 0.5);
const mode = (a, f) => { const m = new Map(); for(const v of a){ const k = f ? f(v) : v; m.set(k, (m.get(k) || 0) + 1); } let b = null, n = 0; for(const [k, c] of m) if(c > n){ n = c; b = k; } return b; };
function lookOf(ps, lay){
  const body = lay.body, P = lay.pages, near = l => Math.abs(l.size - body) < body * 0.15;
  const W0 = mode(P.map(p => Math.round(p.w * 10) / 10));
  const onPage = P.map(() => []); for(const p of ps) for(const x of p.ln) onPage[x.pi].push(x.l);
  const upY = l => l.y + l.size * 0.8, dnY = l => l.y - l.size * 0.2, side = [{L: [], R: []}, {L: [], R: []}], tops = [], bots = [], stat = [];
  onPage.forEach((ls, pi) => {
    const x0 = P[pi].x, bl = ls.filter(near); stat[pi] = null;
    if(bl.length >= 5){ const L = mode(bl.map(l => l.x), v => Math.round(v)), R = pct(bl.map(l => l.end), 0.9); stat[pi] = {L, R}; side[pi % 2].L.push(L - x0); side[pi % 2].R.push(R - x0); }
    if(ls.length >= 8){ tops.push(Math.max(...ls.map(upY)) - P[pi].y); bots.push(Math.min(...ls.map(dnY)) - P[pi].y); }
  });
  if(!tops.length) onPage.forEach((ls, pi) => { if(ls.length){ tops.push(Math.max(...ls.map(upY)) - P[pi].y); bots.push(Math.min(...ls.map(dnY)) - P[pi].y); } });
  const S = side.map((s, k) => ({L: med(s.L.length ? s.L : side[1 - k].L), R: med(s.R.length ? s.R : side[1 - k].R)}));
  if(!S[0].R || S[0].R - S[0].L < W0 * 0.2){ const a = [].concat(...onPage); S[0] = S[1] = {L: Math.min(W0 * 0.2, ...a.map(l => l.x)), R: Math.max(W0 * 0.8, ...a.map(l => l.end))}; }
  if(Math.abs(S[0].L - S[1].L) < 3 && Math.abs(S[0].R - S[1].R) < 6) S[1] = S[0];
  const T = pct(tops, 0.8), Bt = pct(bots, 0.2);
  // 줄 간격·첫 줄 들여쓰기·오른쪽 끝을 맞췄는지
  const lead = [], inds = []; let multi = 0, full = 0, inner = 0;
  for(const pi in stat){ const s = stat[pi], m = S[pi % 2], x0 = P[pi].x; if(s && (s.L > m.L + x0 + body * 0.9 || s.R < m.R + x0 - body * 1.2)) stat[pi] = null; }   // 쪽 전체를 들여 넣은 쪽
  const page = pi => stat[pi] || {L: S[pi % 2].L + P[pi].x, R: S[pi % 2].R + P[pi].x};
  for(const p of ps){
    const q = p.ln.filter(x => near(x.l)); for(let k = 1; k < q.length; k++) if(q[k].pi === q[k - 1].pi){ const d = q[k - 1].l.y - q[k].l.y; if(d > body * 0.8 && d < body * 4) lead.push(d); }
    if(p.chap || q.length < 2) continue;
    const {L} = page(q[0].pi); if(q[1].pi === q[0].pi && Math.abs(q[1].l.x - L) < body * 0.6){ multi++; const d = q[0].l.x - q[1].l.x; if(d > body * 0.6 && d < body * 6) inds.push(d); }
    for(const x of q.slice(0, -1)){ inner++; if(Math.abs(x.l.end - (x.l.R == null ? page(x.pi).R : x.l.R)) < body * 0.6) full++; }
  }
  const leading = med(lead) || body * 1.6, ind = multi && inds.length / multi >= 0.2 ? med(inds) : 0;
  const geom = {col: S[0].R - S[0].L, body, leading, ind, rag: inner >= 10 && full / inner < 0.5};
  // 그림을 문단 사이에 끼운다: 그 그림보다 위에서 시작한 마지막 문단 뒤로
  const seq = ps.map(p => ({p, a: p.ln[0], z: p.ln[p.ln.length - 1]}));
  const pics = []; P.forEach((g, pi) => { for(const c of g.pics.slice().sort((x, y) => y.y1 - x.y1)) pics.push({pic: c, pi}); });
  const flow = []; let k = 0;
  for(const c of pics){ while(k < seq.length && (seq[k].a.pi < c.pi || seq[k].a.pi === c.pi && seq[k].a.l.y > c.pic.y1)) flow.push(seq[k++]); flow.push(c); }
  while(k < seq.length) flow.push(seq[k++]);
  const box = x => x.pic ? {pa: x.pi, pz: x.pi, up: x.pic.y1, dn: x.pic.y0, sz: body} : {pa: x.a.pi, pz: x.z.pi, up: upY(x.a.l), dn: dnY(x.z.l), sz: x.a.l.size, y: x.a.l.y, yz: x.z.l.y, szz: x.z.l.size};
  const base = (() => { const c = [0, 0, 0, 0]; for(const p of ps) if(!p.chap) for(const x of p.ln) for(const v of x.l.fl || []) c[v]++; return c.indexOf(Math.max(...c)); })();
  const items = []; let prev = null;
  for(const x of flow){
    const b = box(x), it = x.pic ? {img: {data: x.pic.im.data, w: x.pic.im.w, h: x.pic.im.h}, full: x.pic.cover > 0.6, cover: x.pi === 0 && x.pic.cover > 0.5} : {};
    const {L, R} = page(b.pa);
    if(x.pic){ it.wr = Math.min(1, (x.pic.x1 - x.pic.x0) / (R - L)); it.hp = x.pic.y1 - x.pic.y0; }
    else {
      const p = x.p, ls = p.ln.map(y => y.l), sz = ls.reduce((s, l) => s + l.size * l.text.length, 0) / ls.reduce((s, l) => s + l.text.length, 0) / body;
      it.p = p; it.sz = Math.abs(sz - 1) < 0.07 ? 1 : Math.round(sz * 20) / 20;
      const LR = y => y.l.L == null ? page(y.pi) : {L: y.l.L, R: y.l.R}, far = p.chap ? body * 1.2 : Math.max(body * 3, ind * 1.5);
      const mids = p.ln.every(y => { const g = LR(y), m = (y.l.x + y.l.end) / 2; return Math.abs(m - (g.L + g.R) / 2) < body * 1.2 && y.l.x > g.L + far && y.l.end < g.R - far; });
      const rgt = p.ln.every(y => { const g = LR(y); return Math.abs(y.l.end - g.R) < body * 0.8 && y.l.x > g.L + (g.R - g.L) * 0.35; });
      it.al = p.al || (mids ? 'c' : rgt ? 'r' : '');
      if(!it.al){
        const off = p.ln.map(y => y.l.x - page(y.pi).L), rest = off.slice(1), blk = p.ln.every(y => y.l.L != null);
        if(blk){ const l0 = ls[0]; it.ml = Math.round(l0.L - L); it.fi = l0.x - l0.L > body * 0.5 ? 1 : 0; }
        else if(rest.length){ it.fi = off[0] - Math.min(...rest) > body * 0.5 ? 1 : 0; it.ml = Math.min(...rest) > body * 0.9 ? Math.round(Math.min(...rest)) : 0; }
        else { it.fi = ind && Math.abs(off[0] - ind) < body * 0.6 ? 1 : 0; it.ml = !it.fi && off[0] > body * 0.9 ? Math.round(off[0]) : 0; }
        if(p.chap) it.fi = 0;
      } else if(ls[0].L != null) it.ml = it.al === 'c' ? 0 : Math.round(ls[0].L - L);
      if(ls[0].L != null && R - ls[0].R > body * 1.2) it.mr = Math.round(R - ls[0].R);
      if(!lay.rich){ const n = ls.reduce((s, l) => s + l.text.length, 0), c = [1, 2].map(m => ls.reduce((s, l) => s + (l.fl || []).filter(v => (v & ~base) & m).length, 0) / n); if(c[0] > 0.8) it.b = 1; if(c[1] > 0.8) it.i = 1; }
      else if(p.chap){ const l = ls[0]; if((l.fl || []).filter(v => (v & ~base) & 1).length > l.text.length * 0.8) it.b = 1; if((l.fl || []).filter(v => (v & ~base) & 2).length > l.text.length * 0.8) it.i = 1; }
    }
    const py = P[b.pa].y;
    if(!prev || prev.pz !== b.pa){
      const gap = T - (b.up - py), left = prev ? prev.dn - P[prev.pz].y - Bt : 0;
      it.first = 1; it.top = gap > leading * 0.8 ? Math.round(gap) : 0;
      const room = x.pic ? Math.max(leading * 3, it.hp + leading * 4) : leading * 3;   // 자리가 모자라 다음 쪽으로 넘어간 그림은 새 쪽으로 치지 않는다
      if(prev && (left > room || gap > leading * 2 && !x.pic || it.full || prev.full || (x.p && x.p.chap && left > leading * 1.2))) it.pb = 1;
    } else {
      const want = x.pic || prev.pic ? leading * 0.6 : 0, d = x.pic || prev.pic ? prev.dn - b.up : (prev.yz - b.y) - leading * Math.max(1, (prev.szz + b.sz) / 2 / body);
      it.sb = d - want > leading * 0.2 ? Math.round((d - want) * 10) / 10 : 0;
    }
    items.push(it); prev = Object.assign(b, {full: it.full, pic: !!x.pic});
  }
  const ch = items.filter((t, i) => t.p && t.p.chap && !(items[i - 1] && items[i - 1].p && items[i - 1].p.chap)), all = ch.filter(t => t.first).length;
  if(ch.length >= 2 && all >= ch.length * 0.8) for(const t of ch) if(t.first && t !== items[0]) t.pb = 1;   // 장마다 새 쪽에서 시작하는 책
  if(!ch.length) for(const t of items) if(t.pb && t.p && t.top > leading * 2 && squash(paraText(t.p)).length <= 40) t.hd = 1;   // 큰 글자 제목이 없는 책: 새 쪽에서 내려와 시작하는 짧은 줄을 차례에
  return {geom, items};
}
/* ---- 모양 → EPUB: 크레마가 여백 CSS를 지우는 일이 있어 띄움은 빈 줄로 넣는다(books.js 조판과 같은 까닭) ---- */
async function lookEpub(look, title, cover){
  const g = look.geom, em = v => Math.round(v / g.body * 100) / 100, col = g.col, lh = Math.max(1.5, Math.min(2, g.leading / g.body));
  const css = '@charset "UTF-8";\nhtml, body { margin: 0; padding: 0; }\nbody { line-height: ' + Math.round(lh * 100) / 100 + '; text-align: ' + (g.rag ? 'left' : 'justify') + '; overflow-wrap: break-word; line-break: strict; }\np { margin: 0; text-indent: 0; }\np.in { text-indent: ' + (em(g.ind) || 1) + 'em; }\nh2, h3 { margin: 0; text-indent: 0; font-weight: normal; line-height: 1.4; font-size: 1em; }\ndiv.sep, div.blank { margin: 0 !important; text-indent: 0 !important; }\n.sep-mark { display: table; margin: 0 auto; text-indent: 0; }\n.cover-page { margin: 0; padding: 0; text-align: center; }\n.cover-page svg { width: 100%; height: 100%; }\n';
  const secs = [], imgs = []; let cur = null, was = null;
  for(const t of look.items){
    if(t.cover) continue;   // 표지로 들어간 첫 쪽 그림
    if(!cur || (t.pb && cur.html.length)){ cur = {html: [], hs: [], n: 0}; secs.push(cur); was = null; }
    const gap = Math.min(cur.html.length ? 6 : 8, Math.round((cur.html.length ? t.sb || 0 : t.top || 0) / g.leading)); for(let k = 0; k < gap; k++) cur.html.push(X.BLANK);
    if(t.img){ t.img.name = 'f' + (imgs.push(t.img)) + '.jpg'; cur.html.push('<div class="fig" style="text-align:center;text-indent:0;margin:0.8em 0;"><img src="images/' + t.img.name + '" alt="" style="width:' + Math.round(Math.max(0.1, t.wr) * 100) + '%;"/></div>'); was = null; continue; }
    const p = t.p;
    if(p.sep){ cur.html.push(X.paraHtml({runs: [{t: '* * *'}]})); was = null; continue; }
    const st = []; if(t.al) st.push('text-align:' + (t.al === 'c' ? 'center' : 'right')); else if(p.chap) st.push('text-align:left'); if(t.sz && t.sz !== 1) st.push('font-size:' + t.sz + 'em'); if(t.ml) st.push('margin-left:' + Math.round(t.ml / col * 100) + '%'); if(t.mr) st.push('margin-right:' + Math.round(t.mr / col * 100) + '%');
    const inner = p.runs.map(r => { let s = esc(r.t); if(r.i || t.i) s = '<i>' + s + '</i>'; if(r.b || t.b) s = '<b>' + s + '</b>'; return s; }).join(''), a = st.length ? ' style="' + st.join(';') + '"' : '';
    if(p.chap || t.hd){ const first = was !== 'h', id = 'h' + (++cur.n); cur.html.push((first ? '<h2 id="' + id + '"' : '<h3 id="' + id + '"') + a + '>' + inner + (first ? '</h2>' : '</h3>')); const tx = squash(paraText(p)); if(first) cur.hs.push({id, t: tx}); else cur.hs[cur.hs.length - 1].t += ' ' + tx; was = 'h'; }
    else { cur.html.push('<p' + (t.fi && !t.al ? ' class="in"' : '') + a + '>' + inner + '</p>'); was = null; }
  }
  const body = secs.filter(s => s.html.some(h => h !== X.BLANK)), files = body.map((s, i) => ({name: 's' + (i + 1) + '.xhtml', title: s.hs[0] ? s.hs[0].t : title, xhtml: X.head(s.hs[0] ? s.hs[0].t : title) + '<body epub:type="bodymatter">\n<section>\n' + s.html.join('\n') + '\n</section>\n</body>\n</html>\n'}));
  const toc = []; body.forEach((s, i) => s.hs.forEach((h, k) => toc.push({title: h.t.slice(0, 120), href: 's' + (i + 1) + '.xhtml' + (k || s.html[0].indexOf('<h2') ? '#' + h.id : '')})));
  if(!toc.length || toc[0].href.split('#')[0] !== 's1.xhtml') toc.unshift({title, href: 's1.xhtml'});
  return X.packEpub(title, '', cover, files, toc, {body: 's1.xhtml', imgs, css});
}

/* ================= 발행 창이 쓰는 것 =================
   maker = {cover() → 원본 표지 그림|null, epub({title, cover: 새 표지 캔버스|null, canvas: 표지로 보인 캔버스}) → Blob} */
const epubMaker = f => ({cover: () => epubCover(f), epub: o => epubRemake(f, {title: o.title, cover: o.cover})});
const lookMaker = look => ({async cover(){ return look.cover ? loadImg(new Blob([look.cover.data], {type: 'image/jpeg'})) : null; }, epub: async o => lookEpub(look, o.title, await X.toJpeg(o.canvas))});

window.__orig = {epubMaker, lookMaker, lookOf, epubCover, loadImg};
})();
