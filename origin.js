/* 라이트닝 라이트 — 원본 모양으로 내기 (작가 요청 2026-12-29 「원본 모양이 그대로 나와야 편집 모드에서 저장하는 게 의미가 있지」)
   번역본이나, 불러와 고친 원고를 원본 책의 모양으로 다시 만든다.
   - EPUB: 원본 파일을 틀로 두고 바뀐 문단의 글자만 갈아 끼운다. 표지·그림·CSS·글꼴·각주 연결은 원본 그대로,
     차례 이름·책 제목·언어는 새 글에 맞춘다. 빠진 장은 파일과 차례에서도 뺀다.
   - PDF → EPUB: 원본에서 제목 크기와 자리·정렬·들여쓰기·띄운 간격·줄 간격·새 쪽·그림을 재어(look) 흐르는 전자책에 옮긴다.
     파일을 바로 발행할 때, 번역본을 낼 때, 편집 모드에서 고쳐 낼 때 모두 이 모양을 쓴다.
   원본은 서재(library.js)의 보관함에 둔다: 'src:' + 번역 책 id = 원본 파일, 'org:…' = 원고의 틀(EPUB, 또는 look을 묶은 zip).
   원고에는 lt.org = {key, k: 'epub'|'look', n: 파일 이름}만 적는다.
   window.__orig */
(() => {
'use strict';
const W = window.__wongo, B = window.__books, L = window.__lib;
if(!W || !B || !L || typeof document === 'undefined') return;
const X = B._, paraText = B.paraText;
const NS = 'http://www.w3.org/1999/xhtml', XNS = 'http://www.w3.org/XML/1998/namespace', DC = 'http://purl.org/dc/elements/1.1/', OPF = 'http://www.idpf.org/2007/opf';
const MEDIA = 'img,svg,image,math,video,audio,object,table,input,iframe';
const esc = X.esc, norm = t => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const squash = t => String(t).replace(/[\s\u00a0]+/g, ' ').trim();

/* ================= 원본 EPUB의 한 문단 고치기 ================= */
const own = e => { const t = e.localName.toLowerCase(); return {i: /^(i|em|cite|dfn|var)$/.test(t), b: /^(b|strong)$/.test(t)}; };
const blockOf = n => { let e = n.nodeType === 1 ? n : n.parentNode; while(e.parentNode && e.parentNode.nodeType === 1 && !X.BLOCK.has(e.localName.toLowerCase())) e = e.parentNode; return e; };
const blank = e => !e.textContent.replace(/[\s\u00a0]+/g, '') && !(e.matches && e.matches(MEDIA)) && !e.querySelector(MEDIA);
const idsIn = e => [e, ...e.querySelectorAll('*')].map(x => x.getAttribute('id') || (x.localName === 'a' && x.getAttribute('name'))).filter(Boolean);
/* 글이 빠져 빈 줄 안 요소를 걷어 낸다. 다른 곳에서 가리키는 자리(id)는 빈 채로 남긴다 */
function pruneInline(e, stop){
  while(e && e !== stop && e.nodeType === 1 && blank(e) && !e.querySelector('br,hr')){
    if(idsIn(e).length){ e.removeAttribute('class'); e.removeAttribute('style'); return; }
    const p = e.parentNode; e.remove(); e = p;
  }
}
/* 빈 덩어리(문단·구획)를 위로 올라가며 걷어 낸다. 가리키는 자리는 옆 문단으로 옮긴다 */
function pruneBlock(e){
  while(e && e.parentNode && e.parentNode.nodeType === 1 && !/^(body|td|th|html)$/i.test(e.localName) && blank(e) && !e.querySelector('hr')){
    const ids = idsIn(e), to = [e.nextElementSibling, e.previousElementSibling].find(x => x && X.BLOCK.has(x.localName.toLowerCase()) && !/^(table|tbody|thead|tr|ul|ol|dl)$/i.test(x.localName)), p = e.parentNode;
    if(to) for(const id of ids){ if(!to.getAttribute('id')) to.setAttribute('id', id); else { const s = to.ownerDocument.createElementNS(NS, 'span'); s.setAttribute('id', id); to.insertBefore(s, to.firstChild); } }
    e.remove(); e = p;
  }
}
/* 글 조각 하나를 마디로: 줄 나눔(\n)은 br, 원본 자리에서 이미 기울거나 굵으면 겹쳐 씌우지 않는다 */
function emit(doc, to, text, r, base){
  text.split('\n').forEach((t, k) => {
    if(k) to.appendChild(doc.createElementNS(NS, 'br'));
    if(!t) return;
    let n = doc.createTextNode(t);
    const wrap = (tag, st) => { const e = doc.createElementNS(NS, tag); if(st) e.setAttribute('style', st); e.appendChild(n); n = e; };
    if(r.i && !base.i) wrap('i');
    if(r.b && !base.b) wrap('b');
    if(r.r && r.r !== 1) wrap('span', 'font-size:' + r.r + 'em');
    to.appendChild(n);
  });
}
const NOTE = /^[\[(]?(?:\d{1,4}|[*†‡§¶＊]{1,3}|[a-z]|[ivxl]{1,5})[\])]?$/i;
/* 번역문·고친 글에서 각주 번호 같은 연결 글이 있는 자리. 본문의 같은 숫자와 헷갈리지 않게 원문에서의 자리(비율)와 앞뒤 글자를 본다 */
function findMark(T, tx, from, exp){
  let best = -1, bs = 9;
  for(let k = T.indexOf(tx, from); k >= 0; k = T.indexOf(tx, k + 1)){
    const a = T[k - 1] || ' ', b = T[k + tx.length] || ' ';
    if(/\d/.test(tx) && (/[\d.,]/.test(a) && /\d/.test(T[k - 2] || '') || /\d/.test(a) || /\d/.test(b))) continue;
    if(/^[a-z]+$/i.test(tx) && (/[a-z]/i.test(a) || /[a-z]/i.test(b))) continue;
    const s = Math.abs(k / Math.max(1, T.length) - exp) + (/\s/.test(a) ? 0.25 : 0) + (/[\uAC00-\uD7A3]/.test(b) ? 0.35 : 0);
    if(s < bs){ bs = s; best = k; }
  }
  return best;
}
/* 문단의 글을 runs로 바꾼다. 문단 안의 그림·각주 연결·가리키는 자리(id)는 남긴다 */
function setPara(p, runs, skips){
  if(p.el){   // 별표 줄(hr)을 글로 고친 경우
    const d = p.el.ownerDocument, e = d.createElementNS(NS, 'p'); e.setAttribute('style', 'text-align:center;text-indent:0;margin:1em 0');
    runs.forEach(r => emit(d, e, r.t, r, {})); p.el.replaceWith(e); return;
  }
  const doc = p.nodes[0].ownerDocument, solid = p.nodes.filter(n => n.nodeValue.trim()), block = blockOf(solid[0]);
  let at = solid[0].parentNode; while(!solid.every(n => at.contains(n))) at = at.parentNode;
  const ink = runs.filter(r => r.t.trim()), allI = ink.every(r => r.i), allB = ink.every(r => r.b);
  for(let e = at, cut = null; ; e = e.parentNode){ if(e === block || !e || e.nodeType !== 1){ if(cut) at = cut.parentNode; break; } const o = own(e); if(o.i && !allI || o.b && !allB) cut = e; }
  const base = {i: false, b: false}; for(let e = at; e && e !== block; e = e.parentNode){ const o = own(e); base.i = base.i || o.i; base.b = base.b || o.b; }
  let rs = runs.map(r => Object.assign({}, r)), T = rs.map(r => r.t).join('');
  // 두 줄로 나뉜 장 제목(CHAPTER I ↵ The Boy)은 새 제목도 두 줄로
  if(p.brs && p.brs.length === 1 && !T.includes('\n')){
    const m = T.match(/^(?:제\s*\S+\s*[장부막편화권]|프롤로그|에필로그|chapter\s+\S+)[.:]?(\s+)\S/i);
    if(m){ const k = m[0].length - 1 - m[1].length; let o = 0; for(const r of rs){ if(k >= o && k < o + r.t.length){ r.t = r.t.slice(0, k - o) + '\n' + r.t.slice(k - o).replace(/^\s+/, ''); break; } o += r.t.length; } T = rs.map(r => r.t).join(''); }
  }
  // 각주·링크: 원본의 연결 요소를 새 글의 같은 표시 자리로 옮긴다. 표시를 못 찾은 각주는 문단 끝에
  const tops = [], olen = solid.reduce((s, n) => s + n.nodeValue.length, 0); let off = 0;
  for(const n of solid){
    let a = n.parentNode; while(a && a !== at && !(a.localName === 'a' && a.getAttribute('href'))) a = a.parentNode;
    if(a && a !== at && at.contains(a)){
      const tx = squash(a.textContent); let top = a;
      while(top.parentNode !== at && squash(top.parentNode.textContent) === tx) top = top.parentNode;
      if(!tops.some(x => x.top === top)) tops.push({top, tx, exp: off / Math.max(1, olen), note: NOTE.test(tx) || /noteref/.test(a.getAttribute('epub:type') || a.getAttribute('role') || '')});
    }
    off += n.nodeValue.length;
  }
  const spans = []; let from = 0;
  for(const x of tops){ const k = findMark(T, x.tx, from, x.exp); if(k >= 0){ spans.push({a: k, b: k + x.tx.length, top: x.top}); from = k + x.tx.length; } else if(x.note) spans.push({a: T.length, b: T.length, top: x.top}); }
  const kept = n => spans.some(s => s.top.contains(n));
  // 첫 글자만 크게 한 문단(드롭 캡)
  let cap = null, skip = 0; const f0 = solid[0], fp = f0.parentNode;
  if(!p.chap && fp !== at && !kept(f0) && f0.nodeValue.trim().length <= 2 && squash(fp.textContent) === f0.nodeValue.trim() && !/^(i|em|b|strong|a|sup|sub)$/i.test(fp.localName) && solid[1] && !/^\s/.test(solid[1].nodeValue) && !/\s$/.test(f0.nodeValue)){
    const m = T.match(/^[^\s“”‘’"'〈《「『(\[]/); if(m && !(spans[0] && spans[0].a === 0)){ cap = f0; skip = m[0].length; f0.nodeValue = m[0]; }
  }
  const top0 = n => { while(n.parentNode !== at) n = n.parentNode; return n; };
  const mark = doc.createComment('w'); at.insertBefore(mark, cap ? top0(cap).nextSibling : top0(solid[0]));
  const frag = doc.createDocumentFragment(); let o = 0;
  const stops = [...spans];
  for(const r of rs){
    let k = Math.max(0, skip - o); const end = o + r.t.length;
    while(stops.length && stops[0].a < end){
      const s = stops[0]; if(s.a >= o) emit(doc, frag, r.t.slice(k, s.a - o), r, base);
      if(!s.done){ frag.appendChild(s.top); s.done = true; }
      if(s.b > end){ k = r.t.length; break; }
      k = s.b - o; stops.shift();
    }
    emit(doc, frag, r.t.slice(k), r, base); o = end;
  }
  for(const s of stops) if(!s.done) frag.appendChild(s.top);
  mark.replaceWith(frag);
  for(const n of p.nodes){
    if(n === cap || kept(n) || !n.parentNode) continue;
    for(let e = n.parentNode; e && e !== at; e = e.parentNode) if(e.localName === 'ruby') e.querySelectorAll('rt,rp').forEach(x => x.remove());
    const par = n.parentNode; n.remove(); pruneInline(par, at);
  }
  for(const b of p.brs || []) if(b.parentNode) b.remove();
  for(const x of skips || []) if(block.contains(x)) x.textContent = '';
}
function delPara(p){
  if(p.el){ const b = p.el.parentNode; p.el.remove(); if(b && b.nodeType === 1) pruneBlock(b); return; }
  const live = p.nodes.filter(n => n.parentNode); if(!live.length) return;
  const block = blockOf(live[0]);
  for(const n of live){ const par = n.parentNode; n.remove(); pruneInline(par, block); }
  for(const b of p.brs || []) if(b.parentNode) b.remove();
  if(p.endBr && p.endBr.parentNode) p.endBr.remove();
  else for(let e = block.lastChild; e; e = block.lastChild){ if(e.nodeType === 3 && !e.nodeValue.trim() || e.localName === 'br') e.remove(); else break; }   // 마지막 줄을 뺐으면 앞줄 끝의 br도
  if(blank(block)) pruneBlock(block);
}
/* 원고에서 새로 쓴 문단을 p 뒤(before면 앞)에 넣는다. 모양은 이웃한 같은 종류의 문단에서 빌린다 */
function addPara(ps, k, it, share, before){
  const p = ps[k], anchor0 = p.el || blockOf(p.nodes.find(n => n.parentNode) || p.nodes[0]), doc = anchor0.ownerDocument;
  const alone = q => q && !q.el && q.nodes[0].parentNode && share.get(blockOf(q.nodes[0])) === 1;
  if(!p.el && share.get(anchor0) > 1 && !it.chap && !it.sep){   // br로 줄을 나눈 문단(시 등): 같은 덩어리 안에 한 줄
    const last = [...p.nodes].reverse().find(n => n.parentNode); let ref = last; while(ref.parentNode !== anchor0) ref = ref.parentNode;
    const fr = doc.createDocumentFragment(), br = doc.createElementNS(NS, 'br');
    if(!before) fr.appendChild(br); it.runs.forEach(r => emit(doc, fr, r.t, r, {})); if(before) fr.appendChild(br);
    anchor0.insertBefore(fr, before ? ref : ref.nextSibling); return;
  }
  let anchor = anchor0; while(anchor.parentNode && /^(header|hgroup)$/i.test(anchor.parentNode.localName) && !it.chap) anchor = anchor.parentNode;
  let el;
  if(it.sep){
    const hr = ps.find(q => q.el && q.el.parentNode && q.el.localName === 'hr');
    if(hr) el = doc.importNode(hr.el, false); else { el = doc.createElementNS(NS, 'p'); el.setAttribute('style', 'text-align:center;text-indent:0;margin:1em 0'); el.textContent = paraText(it).trim(); }
  } else {
    const ok = q => alone(q) && !!q.chap === !!it.chap;
    let q = null;
    if(!it.chap){ const n = ps[k + 1]; if(ok(p)) q = n && ok(n) && ps[k - 1] && ps[k - 1].chap && blockOf(n.nodes[0]).parentNode === anchor0.parentNode ? n : p; }
    for(let d = 1; !q && d < ps.length; d++) q = ok(ps[k - d]) ? ps[k - d] : ok(ps[k + d]) ? ps[k + d] : null;
    el = q ? doc.importNode(blockOf(q.nodes[0]), false) : doc.createElementNS(NS, it.chap ? 'h2' : 'p');
    if(/^(td|th|dt|dd|figcaption|caption|body|section|article)$/i.test(el.localName) || (el.localName === 'li' && !/^(ul|ol)$/i.test(anchor.parentNode.localName))) el = doc.createElementNS(NS, 'p');
    if(it.blank) el.textContent = '\u00a0'; else it.runs.forEach(r => emit(doc, el, r.t, r, {}));
  }
  el.removeAttribute('id');
  if(/^(td|th|li|body)$/i.test(anchor.localName) && !(anchor.localName === 'li' && el.localName === 'li')){ if(before) anchor.insertBefore(el, anchor.firstChild); else anchor.appendChild(el); }
  else anchor.parentNode.insertBefore(el, before ? anchor : anchor.nextSibling);
}

/* ================= 차례 이름 ================= */
const WORDS = [[/^(front )?cover( page| image)?$/i, '표지'], [/^(half )?title ?page$/i, '속표지'], [/^copyright( page| notice)?$/i, '판권'], [/^(table of )?contents$/i, '차례'], [/^dedication$/i, '헌사'], [/^epigraph$/i, '제사'],
  [/^acknowledge?ments?$/i, '감사의 말'], [/^(end ?|foot ?)?notes$/i, '주석'], [/^about the author$/i, '지은이 소개'], [/^preface$/i, '서문'], [/^foreword$/i, '머리말'], [/^introduction$/i, '들어가는 말'],
  [/^prologue$/i, '프롤로그'], [/^epilogue$/i, '에필로그'], [/^afterword$/i, '후기'], [/^appendix$/i, '부록'], [/^bibliography$/i, '참고 문헌'], [/^index$/i, '찾아보기'], [/^(start of content|body ?matter|begin reading|text)$/i, '본문'], [/^list of illustrations$/i, '그림 차례'], [/^landmarks$/i, '주요 위치'], [/^guide$/i, '안내']];
const word = t => { t = squash(t).replace(/[.:]$/, ''); const w = WORDS.find(x => x[0].test(t)); return w ? w[1] : null; };
const chapNo = t => { const m = squash(t).match(/^(chapter|part|book)?\s*(\d{1,3}|[ivxlc]{1,7})[.:]?$/i); if(!m || (!m[1] && !/^\d/.test(m[2]))) return null; const R = {i: 1, v: 5, x: 10, l: 50, c: 100}; let n = +m[2]; if(!n){ n = 0; const s = m[2].toLowerCase(); for(let k = 0; k < s.length; k++) n += R[s[k]] < (R[s[k + 1]] || 0) ? -R[s[k]] : R[s[k]]; } return '제' + n + (/part/i.test(m[1] || '') ? '부' : '장'); };

/* ================= EPUB 다시 묶기 =================
   bk: books.js epubBook(f, true). plan: 문단 → {runs}(글 바꿈) · {del: 1}(뺌) · {gone: 1}(앞 문단에 합쳤거나 숨긴 것) · {src: 1}(원문 그대로) · {after: [문단]} · {before: [문단]}
   opt: {title, tr(번역본), isHead(p), cover(캔버스: 새 표지. 없으면 원본 표지)} */
async function epubRemake(bk, plan, opt){
  const {pkg, all, files, toc, skips} = bk, {z, opf, opfPath, items, XP} = pkg, tr = !!opt.tr, lang = (bk.lang || 'en').toLowerCase().slice(0, 2);
  const act = p => plan.get(p) || {}, gone = p => !!(act(p).del || act(p).gone);
  const isHead = opt.isHead || (p => !!(p.chap || p.h));
  const byFile = new Map(files.map(f => [f.href, all.filter(p => p.file === f.href)]));
  // 빠지는 문단 사이에 낀 그림도 함께 뺀다(번역한 장만 실을 때, 원고에서 장을 통째로 지웠을 때)
  const orphan = [];
  for(const f of files){
    const at = new Map(); for(const p of byFile.get(f.href)) for(const n of p.el ? [p.el] : p.nodes) at.set(n, p);
    const w = f.body.ownerDocument.createTreeWalker(f.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); let prev = null, wait = [];
    for(let n = w.nextNode(); n; n = w.nextNode()){
      const p = at.get(n);
      if(p && !act(p).gone){ if(act(p).del) orphan.push(...wait.filter(x => !x.prev || act(x.prev).del).map(x => x.n)); wait = []; prev = p; }
      else if(n.nodeType === 1 && /^(img|svg|image)$/i.test(n.localName) && !(n.localName === 'image' && n.parentNode.localName === 'svg')) wait.push({n, prev});
    }
    if(prev && act(prev).del) orphan.push(...wait.filter(x => x.prev).map(x => x.n));
  }
  // 새 글: 차례 이름을 짓는 데 쓰므로 문서를 고치기 전에 읽어 둔다
  const newT = new Map(all.map(p => [p, gone(p) ? null : act(p).runs ? squash(paraText(act(p))) : squash(paraText(p))])), oldT = new Map(all.map(p => [p, squash(paraText(p))]));
  const share = new Map(); for(const p of all) if(!p.el && p.nodes.length){ const b = blockOf(p.nodes[0]); share.set(b, (share.get(b) || 0) + 1); }
  // 넣기 → 바꾸기 → 빼기 (넣을 자리를 이웃 문단으로 찾으므로 빼기는 맨 나중)
  all.forEach((p, k) => { const a = act(p); for(const it of [...(a.after || [])].reverse()) addPara(all, k, it, share); for(const it of a.before || []) addPara(all, k, it, share, true); });
  for(const p of all){ const a = act(p); if(a.runs && !gone(p)) setPara(p, a.runs, skips); }
  for(const p of all) if(gone(p)) delPara(p);
  for(const n of orphan) if(n.parentNode){ const b = blockOf(n.parentNode); n.remove(); if(blank(b)) pruneBlock(b); }
  if(tr) for(const x of skips){ x.textContent = ''; x.removeAttribute('class'); }   // 종이책 쪽 번호
  // 원문으로 남긴 문단에는 언어를 적어 둔다
  if(tr) for(const p of all) if(act(p).src && p.nodes.length && p.nodes[0].parentNode){ const b = blockOf(p.nodes[0]); if(b.localName !== 'body' && share.get(b) === 1) b.setAttribute('data-lw-src', '1'); }

  const drop = new Set(files.filter(f => byFile.get(f.href).some(p => act(p).del) && !byFile.get(f.href).some(p => !gone(p)) && !f.body.textContent.replace(/[\s\u00a0]+/g, '')).map(f => f.href));
  const live = files.filter(f => !drop.has(f.href)), changed = new Map(), title = opt.title || pkg.title;
  const relang = root => { for(const e of [root, ...root.querySelectorAll('*')]) for(const a of [...e.attributes]) if((a.name === 'lang' || a.name === 'xml:lang') && (a.value.toLowerCase().slice(0, 2) === lang || e === root)) a.value = 'ko'; };
  for(const f of live){
    const doc = f.body.ownerDocument, root = doc.documentElement;
    if(!tr && !byFile.get(f.href).some(p => plan.has(p))) continue;
    if(tr){
      relang(root); if(!root.getAttribute('lang') && !root.getAttribute('xml:lang')) root.setAttributeNS(XNS, 'xml:lang', 'ko');
      f.body.querySelectorAll('[data-lw-src]').forEach(e => { e.removeAttribute('data-lw-src'); e.setAttribute('lang', lang); e.setAttributeNS(XNS, 'xml:lang', lang); });
      const t = doc.getElementsByTagNameNS('*', 'title')[0]; if(t) t.textContent = title;
    }
    changed.set(f.href, doc);
  }
  // 차례(nav·NCX): 항목이 닿는 문단의 새 제목으로. 빠진 장의 항목은 뺀다
  const idx = new Map(all.map((p, i) => [p, i])), land = new Map();
  for(const e of toc) if(e.at) land.set(e.file + '#' + (e.frag || ''), e.at);
  const landing = (file, frag) => land.get(file + '#' + (frag || '')) || (!frag && (byFile.get(file) || [])[0]) || null;
  const marks = new Set([...land.values()]);
  const run = p => { const out = []; for(let i = idx.get(p); i < all.length; i++){ if(i > idx.get(p) && marks.has(all[i])) break; out.push(all[i]); } return out; };
  const cut = p => { const r = run(p).filter(q => !act(q).gone); return r.length > 0 && r.every(q => act(q).del); };
  function label(text, p){
    const old = squash(text); if(!p) return tr ? word(old) || old : old;
    const hs = []; for(const q of run(p)){ if(gone(q)) continue; if(!isHead(q) || q.el) break; hs.push(q); }
    if(!tr){   // 고친 제목만 차례에도
      const ch = hs.filter(q => newT.get(q) !== oldT.get(q)); if(!ch.length) return old;
      let t = old, hit = false; for(const q of ch) if(oldT.get(q) && t.includes(oldT.get(q))){ t = t.replace(oldT.get(q), () => newT.get(q)); hit = true; }
      return hit ? t : hs.map(q => newT.get(q)).join(' ').slice(0, 120);
    }
    const join = hs.map(q => newT.get(q)).filter(Boolean).join(' ').slice(0, 120), L0 = norm(old);
    if(join && (hs.some(q => norm(oldT.get(q)) && L0.includes(norm(oldT.get(q)))) || /^(chapter|part|book|section)\b|^[\divxlc]+[.:]?(\s|$)/i.test(old))) return join;
    return word(old) || join || chapNo(old) || old;
  }
  const split = (base, href) => { const file = X.resolvePath(base, href); let frag = String(href || '').split('#')[1] || ''; try{ frag = decodeURIComponent(frag); }catch(e){} return {file, frag}; };
  const nav = [...items.values()].find(it => /\bnav\b/.test(it.props)), navT = nav && await z.text(nav.href), inSpine = nav && changed.has(nav.href);
  const firstLive = () => (live.find(f => byFile.get(f.href).length) || live[0] || files[0]).href;
  if(navT && !inSpine){
    const body = X.spineDoc(XP, navT), doc = body.ownerDocument;
    for(const n of doc.getElementsByTagNameNS('*', 'nav')){
      const type = n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || n.getAttribute('epub:type') || 'toc';
      for(const a of [...n.getElementsByTagNameNS('*', 'a')].reverse()){
        const {file, frag} = split(nav.href, a.getAttribute('href')), p = landing(file, frag), li = a.closest('li') || a.parentNode;
        if(drop.has(file) || (/\btoc\b/.test(type) && p && cut(p))){
          const kids = [...li.childNodes].find(c => c.nodeType === 1 && /^(ol|ul)$/.test(c.localName) && c.querySelector('li'));
          if(kids){ const s = doc.createElementNS(NS, 'span'); s.textContent = label(a.textContent, null); a.replaceWith(s); }
          else { const ol = li.parentNode; li.remove(); if(ol && /^(ol|ul)$/.test(ol.localName) && !ol.querySelector('li') && ol.parentNode && ol.parentNode.localName === 'li') ol.remove(); }
          continue;
        }
        if(/page-list/.test(type)) continue;
        const t = label(a.textContent, /\btoc\b/.test(type) ? p : null); if(t !== squash(a.textContent)) a.textContent = t;
      }
      if(/\btoc\b/.test(type) && !n.querySelector('li')){ const ol = n.querySelector('ol') || n.appendChild(doc.createElementNS(NS, 'ol')), li = ol.appendChild(doc.createElementNS(NS, 'li')), a = li.appendChild(doc.createElementNS(NS, 'a')); a.setAttribute('href', relTo(nav.href, firstLive())); a.textContent = title; }
      else if(!n.querySelector('li')) n.remove();
    }
    if(tr){ relang(doc.documentElement); for(const h of body.querySelectorAll('h1,h2,h3,h4,h5,h6')){ const w = word(h.textContent); if(w) h.textContent = w; } const t = doc.getElementsByTagNameNS('*', 'title')[0]; if(t) t.textContent = title; }
    changed.set(nav.href, doc);
  }
  const sp = opf.getElementsByTagNameNS('*', 'spine')[0], tid = sp.getAttribute('toc'), ncx = (tid && items.get(tid)) || [...items.values()].find(it => /dtbncx/.test(it.type)), ncxT = ncx && await z.text(ncx.href);
  const newId = tr && !z.names.includes('META-INF/encryption.xml') ? await X.bookId(title, (X.uid(opf) || {}).textContent || '') : null;   // 글꼴을 가린 책은 책 번호가 글꼴 열쇠라 그대로 둔다
  if(ncxT){
    const doc = XP.parseFromString(ncxT, 'application/xml'), kid = (e, name) => [...e.childNodes].find(c => c.localName === name);
    if(!doc.getElementsByTagName('parsererror').length){
      for(const np of [...doc.getElementsByTagNameNS('*', 'navPoint')].reverse()){
        const c = kid(np, 'content'), lb = kid(np, 'navLabel'), tx = lb && kid(lb, 'text'); if(!c || !tx) continue;
        const {file, frag} = split(ncx.href, c.getAttribute('src')), p = landing(file, frag);
        if(drop.has(file) || (p && cut(p))){ const k = kid(np, 'navPoint'); if(k) c.setAttribute('src', kid(k, 'content').getAttribute('src')); else { np.remove(); continue; } }
        const t = label(tx.textContent, p); if(t !== squash(tx.textContent)) tx.textContent = t;
      }
      const map = doc.getElementsByTagNameNS('*', 'navMap')[0];
      if(map && !map.getElementsByTagNameNS('*', 'navPoint').length){ const N = doc.documentElement.namespaceURI, mk = (p, n) => p.appendChild(doc.createElementNS(N, n)), np = mk(map, 'navPoint'); np.setAttribute('id', 'lw1'); np.setAttribute('playOrder', '1'); mk(mk(np, 'navLabel'), 'text').textContent = title; mk(np, 'content').setAttribute('src', relTo(ncx.href, firstLive())); }
      if(tr){ const dt = doc.getElementsByTagNameNS('*', 'docTitle')[0], tx = dt && kid(dt, 'text'); if(tx) tx.textContent = title; if(doc.documentElement.getAttribute('xml:lang')) doc.documentElement.setAttributeNS(XNS, 'xml:lang', 'ko'); }
      if(newId) for(const m of doc.getElementsByTagNameNS('*', 'meta')) if(m.getAttribute('name') === 'dtb:uid') m.setAttribute('content', newId);
      changed.set(ncx.href, doc);
    }
  }
  // 없어진 자리를 가리키는 연결 풀기
  const ids = new Map(live.map(f => [f.href, new Set(idsIn(f.body.ownerDocument.documentElement))]));
  for(const [href, doc] of [...changed]){
    const attr = href === (ncx && ncx.href) ? 'src' : 'href';
    for(const a of doc.getElementsByTagNameNS('*', attr === 'src' ? 'content' : 'a')){
      const h = a.getAttribute(attr); if(!h || /^[a-z]+:/i.test(h)) continue;
      const {file, frag} = split(h[0] === '#' ? '' : href, h[0] === '#' ? '' : h), to = h[0] === '#' ? href : file, fr = h[0] === '#' ? decodeURIComponent(h.slice(1)) : frag;
      if(drop.has(to)) a.removeAttribute(attr);
      else if(fr && ids.has(to) && !ids.get(to).has(fr)){ if(h[0] === '#') a.removeAttribute(attr); else a.setAttribute(attr, h.split('#')[0]); }
    }
  }
  // 책 정보(OPF)
  const root = opf.documentElement, md = opf.getElementsByTagNameNS('*', 'metadata')[0], dcs = n => [...md.getElementsByTagNameNS('*', n)].filter(e => e.namespaceURI === DC || /^dc:/.test(e.nodeName));
  const v3 = /^3/.test(root.getAttribute('version') || ''), refs = id => id ? [...md.getElementsByTagNameNS('*', 'meta')].filter(m => m.getAttribute('refines') === '#' + id) : [];
  const [t0, ...ts] = dcs('title');
  if(t0 && title !== squash(t0.textContent)){ t0.textContent = title; refs(t0.getAttribute('id')).forEach(m => { if(/file-as|alternate-script/.test(m.getAttribute('property'))) m.remove(); }); t0.removeAttribute('opf:file-as'); if(tr) ts.forEach(e => { refs(e.getAttribute('id')).forEach(m => m.remove()); e.remove(); }); }
  if(tr){
    const [l0, ...ls] = dcs('language'); if(l0) l0.textContent = 'ko'; ls.forEach(e => e.remove());
    if(root.getAttribute('xml:lang')) root.setAttributeNS(XNS, 'xml:lang', 'ko');
    if(newId){ const u = X.uid(opf); if(u) u.textContent = newId; }
  }
  if(v3){ const m = [...md.getElementsByTagNameNS('*', 'meta')].find(e => e.getAttribute('property') === 'dcterms:modified'); if(m) m.textContent = new Date().toISOString().replace(/\.\d+Z$/, 'Z'); }
  const byHref = h => [...opf.getElementsByTagNameNS('*', 'item')].find(e => X.resolvePath(opfPath, e.getAttribute('href')) === h);
  for(const h of drop){ const it = byHref(h); if(!it) continue; for(const r of [...opf.getElementsByTagNameNS('*', 'itemref')]) if(r.getAttribute('idref') === it.getAttribute('id')) r.remove(); it.remove(); }
  for(const r of [...opf.getElementsByTagNameNS('*', 'reference')]){ if(drop.has(X.resolvePath(opfPath, r.getAttribute('href')))) r.remove(); else if(tr){ const w = word(r.getAttribute('title') || ''); if(w) r.setAttribute('title', w); } }
  // 표지: 새 표지를 골랐거나 원본에 표지가 없을 때만
  const extra = [];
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
  // 묶기: 고친 파일만 새로 쓰고 나머지는 원본 그대로
  const u8 = s => new TextEncoder().encode(s), ser = d => { let s = new XMLSerializer().serializeToString(d); s = s.replace(/^\s*<\?xml[^>]*\?>\s*/, ''); return u8('<?xml version="1.0" encoding="UTF-8"?>\n' + s + '\n'); };
  const over = new Map(extra.map(x => [x.name, x]));
  const out = [{name: 'mimetype', data: u8('application/epub+zip'), store: true}];
  for(const n of z.names){
    if(n === 'mimetype' || n.endsWith('/') || drop.has(n) || n === 'META-INF/signatures.xml') continue;
    if(over.has(n)){ out.push(over.get(n)); over.delete(n); continue; }
    const pic = /\.(jpe?g|png|gif|webp|mp3|m4a|mp4|woff2?)$/i.test(n);
    out.push({name: n, data: n === opfPath ? ser(opf) : changed.has(n) ? ser(changed.get(n)) : await z.get(n), store: pic});
  }
  out.push(...over.values());
  return new Blob([await Hangul.zip(out)], {type: 'application/epub+zip'});
}
function relTo(base, to){ const a = base.split('/').slice(0, -1), b = to.split('/'); let k = 0; while(k < a.length && k < b.length - 1 && a[k] === b[k]) k++; return '../'.repeat(a.length - k) + b.slice(k).map(encodeURIComponent).join('/'); }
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

/* ================= 고친 원고 ↔ 원본 문단 맞추기 =================
   A: 원본, B: 원고 [{t(글), s(별표 줄), c(장 제목)}] → B마다 짝인 A의 번호(없으면 -1). 순서는 바뀌지 않는다.
   같은 글을 먼저 맞추고(앞뒤 → 한 번씩만 나오는 문단), 그 사이는 글이 비슷한 것끼리, 남은 것은 차례로 */
function align(A, Bs){
  const out = new Array(Bs.length).fill(-1), same = (a, b) => A[a].t === Bs[b].t && !!A[a].s === !!Bs[b].s;
  const grams = t => { const s = t.replace(/\s/g, ''), m = new Map(); for(let k = 0; k < s.length - 1; k++){ const g = s.substr(k, 2); m.set(g, (m.get(g) || 0) + 1); } return {m, n: Math.max(1, s.length - 1)}; };
  const dice = (x, y) => { let c = 0; const [a, b] = x.m.size < y.m.size ? [x, y] : [y, x]; for(const [g, n] of a.m) c += Math.min(n, b.m.get(g) || 0); return 2 * c / (x.n + y.n); };
  function order(a0, a1, b0, b1){ for(let a = a0, b = b0; a < a1 && b < b1;){ if(!!A[a].s !== !!Bs[b].s){ if(a1 - a > b1 - b) a++; else b++; continue; } out[b++] = a++; } }
  (function rec(a0, a1, b0, b1){
    while(a0 < a1 && b0 < b1 && same(a0, b0)) out[b0++] = a0++;
    while(a0 < a1 && b0 < b1 && same(a1 - 1, b1 - 1)) out[--b1] = --a1;
    if(a0 >= a1 || b0 >= b1) return;
    const ca = new Map(), cb = new Map();
    for(let k = a0; k < a1; k++) ca.set(A[k].t, ca.has(A[k].t) ? -1 : k);
    for(let k = b0; k < b1; k++) cb.set(Bs[k].t, cb.has(Bs[k].t) ? -1 : k);
    const an = []; for(const [t, b] of cb){ const a = ca.get(t); if(b >= 0 && a >= 0 && same(a, b)) an.push([b, a]); }
    if(an.length){   // 가장 긴 늘어나는 차례
      an.sort((x, y) => x[0] - y[0]); const tail = [], back = new Array(an.length).fill(-1);
      an.forEach(([, a], i) => { let lo = 0, hi = tail.length; while(lo < hi){ const m = (lo + hi) >> 1; if(an[tail[m]][1] < a) lo = m + 1; else hi = m; } if(lo) back[i] = tail[lo - 1]; tail[lo] = i; });
      const seq = []; for(let i = tail[tail.length - 1]; i >= 0; i = back[i]) seq.push(an[i]);
      seq.reverse(); let pa = a0, pb = b0; for(const [b, a] of seq){ rec(pa, a, pb, b); out[b] = a; pa = a + 1; pb = b + 1; } rec(pa, a1, pb, b1); return;
    }
    const n = a1 - a0, m = b1 - b0;
    if(n * m > 60000){ order(a0, a1, b0, b1); return; }
    const ga = [], gb = []; for(let k = a0; k < a1; k++) ga.push(grams(A[k].t)); for(let k = b0; k < b1; k++) gb.push(grams(Bs[k].t));
    const S = new Float32Array((n + 1) * (m + 1)), P = new Float32Array(n * m);
    for(let i = n - 1; i >= 0; i--) for(let j = m - 1; j >= 0; j--){
      let s = 0; if(!!A[a0 + i].s === !!Bs[b0 + j].s){ s = A[a0 + i].s ? 0.5 : dice(ga[i], gb[j]); if(s < 0.3) s = 0; else if(!!A[a0 + i].c === !!Bs[b0 + j].c) s += 0.05; } P[i * m + j] = s;
      S[i * (m + 1) + j] = Math.max(S[(i + 1) * (m + 1) + j], S[i * (m + 1) + j + 1], s ? s + S[(i + 1) * (m + 1) + j + 1] : 0);
    }
    let i = 0, j = 0, pa = a0, pb = b0;
    while(i < n && j < m){
      const v = S[i * (m + 1) + j], s = P[i * m + j];
      if(s && Math.abs(v - s - S[(i + 1) * (m + 1) + j + 1]) < 1e-4){ order(pa, a0 + i, pb, b0 + j); out[b0 + j] = a0 + i; i++; j++; pa = a0 + i; pb = b0 + j; }
      else if(Math.abs(v - S[(i + 1) * (m + 1) + j]) < 1e-6) i++; else j++;
    }
    order(pa, a1, pb, b1);
  })(0, A.length, 0, Bs.length);
  return out;
}
const sepText = t => W.sceneRe.test(t) && !!t.trim();
const sig = runs => { let s = ''; for(const r of runs){ const k = (r.b ? 'b' : '') + (r.i ? 'i' : '') + (r.r && r.r !== 1 ? r.r : ''); for(const c of r.t.replace(/[\s\u00a0]+/g, '')) s += c + k; } return s; };
const cell = (p, sep) => ({t: squash(paraText(p)), s: sep, c: !!p.chap});
/* 원고 문단(ms)으로 원본 문단(ps)의 plan을 짠다. 그대로인 문단은 건드리지 않는다 */
function planOf(ps, ms, isSep){
  const plan = new Map(), get = p => { if(!plan.has(p)) plan.set(p, {}); return plan.get(p); };
  const list = ms.map(p => { const t = paraText(p); return t.trim() ? p : Object.assign({}, p, {blank: true}); });
  while(list.length && list[0].blank) list.shift(); while(list.length && list[list.length - 1].blank) list.pop();
  const Bs = list.filter(p => !p.blank), pair = align(ps.map(p => cell(p, isSep(p))), Bs.map(p => cell(p, sepText(paraText(p)))));
  const at = new Map(Bs.map((p, i) => [p, pair[i]])), used = new Set(pair.filter(k => k >= 0));
  let prev = null, early = [];
  for(const b of list){
    const k = b.blank ? -1 : at.get(b);
    if(k >= 0){
      const p = ps[k]; if(sig(p.runs) !== sig(b.runs)) get(p).runs = b.runs;
      if(early.length){ get(p).before = early; early = []; } prev = p; continue;
    }
    const it = {runs: b.runs, chap: !!b.chap, sep: !b.blank && sepText(paraText(b)), blank: !!b.blank, al: b.al};
    if(prev) (get(prev).after || (get(prev).after = [])).push(it); else early.push(it);
  }
  ps.forEach((p, k) => { if(!used.has(k)) get(p).del = 1; });
  return plan;
}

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
/* 잰 모양에 새 글을 입힌다. act(p) → null(뺌) | {gone: 1}(숨긴 것) | {runs, chap, sep}. 앞뒤에 넣을 문단은 after·before.
   앞뒤 문단이 모두 빠진 그림도 뺀다(번역한 장만 실을 때, 장을 통째로 지웠을 때).
   모양의 문단 참조(p)는 여기서 글로 바뀌어, 결과는 그대로 저장할 수 있다 */
function dress(look, act){
  const out = []; let carry = null;
  const plainItem = {sz: 1, al: '', fi: look.geom.ind ? 1 : 0};
  const mold = it => it.sep ? {al: 'c'} : it.chap ? Object.assign({}, look.items.find(t => t.p && t.p.chap) || {sz: 1.3, b: 1}, {p: null}) : Object.assign({}, plainItem);
  const put = (style, r) => { const o = Object.assign({}, style, {runs: r.runs, chap: r.chap ? 1 : 0, sep: r.sep ? 1 : 0}); delete o.p; if(r.blank) o.blank = 1; if(carry){ if(carry.pb) o.pb = 1; if(carry.top && !o.top) o.top = carry.top; carry = null; } out.push(o); };
  const acts = look.items.map(t => t.p ? act(t.p) : {gone: 1}), near = (i, d) => { for(i += d; i >= 0 && i < acts.length; i += d) if(!(acts[i] && acts[i].gone)) return acts[i] ? 1 : 0; return -1; };
  for(const [i, it] of look.items.entries()){
    if(it.img){ const a = near(i, -1), b = near(i, 1); if(a !== 1 && b !== 1 && !(a < 0 && b < 0) && !it.cover) continue; out.push(Object.assign({}, it)); continue; }
    const r = acts[i]; if(!r || r.gone){ if(it.pb) carry = {pb: 1, top: it.top}; continue; }
    for(const x of r.before || []) put(mold(x), x);
    put(it, r);
    for(const x of r.after || []) put(x.chap || x.sep ? mold(x) : Object.assign(mold(x), it.p.chap ? {} : {al: it.al, ml: it.ml, mr: it.mr, sz: it.sz, fi: it.fi}), x);
  }
  return {geom: look.geom, items: out, cover: look.cover || null};
}
/* look ↔ 파일 하나(zip): look.json + 그림. 보관함과 드라이브로 오간다 */
async function packLook(look){
  const pics = [], add = im => { pics.push({name: 'i' + pics.length + '.jpg', data: im.data, store: true}); return {n: pics[pics.length - 1].name, w: im.w, h: im.h}; };
  const j = {v: 1, geom: look.geom, items: look.items.map(t => t.img ? Object.assign({}, t, {img: add(t.img)}) : t), cover: look.cover ? add(look.cover) : null};
  return new Blob([await Hangul.zip([{name: 'look.json', data: new TextEncoder().encode(JSON.stringify(j))}, ...pics])], {type: 'application/zip'});
}
async function openLook(blob){
  const z = await Hangul.unzip(await blob.arrayBuffer()), j = JSON.parse(await z.text('look.json')), get = async im => ({data: await z.get(im.n), w: im.w, h: im.h});
  for(const t of j.items) if(t.img) t.img = await get(t.img); if(j.cover) j.cover = await get(j.cover);
  return j;
}
/* 저장한 look을 다시 고칠 수 있는 꼴로: 문단이 곧 원본 문단 */
const relook = j => ({geom: j.geom, cover: j.cover, items: j.items.map(t => t.img ? t : Object.assign({}, t, {p: {runs: t.runs, chap: !!t.chap, sep: !!t.sep}}))});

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
    if(t.blank){ cur.html.push(X.BLANK); continue; }
    if(t.sep){ cur.html.push(X.paraHtml({runs: [{t: '* * *'}]})); was = null; continue; }
    const st = []; if(t.al) st.push('text-align:' + (t.al === 'c' ? 'center' : 'right')); else if(t.chap) st.push('text-align:left'); if(t.sz && t.sz !== 1) st.push('font-size:' + t.sz + 'em'); if(t.ml) st.push('margin-left:' + Math.round(t.ml / col * 100) + '%'); if(t.mr) st.push('margin-right:' + Math.round(t.mr / col * 100) + '%');
    const inner = t.runs.map(r => { let s = esc(r.t); if(r.i || t.i) s = '<i>' + s + '</i>'; if(r.b || t.b) s = '<b>' + s + '</b>'; return s; }).join(''), a = st.length ? ' style="' + st.join(';') + '"' : '';
    if(t.chap || t.hd){ const first = was !== 'h', id = 'h' + (++cur.n); cur.html.push((first ? '<h2 id="' + id + '"' : '<h3 id="' + id + '"') + a + '>' + inner + (first ? '</h2>' : '</h3>')); const tx = squash(paraText(t)); if(first) cur.hs.push({id, t: tx}); else cur.hs[cur.hs.length - 1].t += ' ' + tx; was = 'h'; }
    else { cur.html.push('<p' + (t.fi && !t.al ? ' class="in"' : '') + a + '>' + inner + '</p>'); was = null; }
  }
  const body = secs.filter(s => s.html.some(h => h !== X.BLANK)), files = body.map((s, i) => ({name: 's' + (i + 1) + '.xhtml', title: s.hs[0] ? s.hs[0].t : title, xhtml: X.head(s.hs[0] ? s.hs[0].t : title) + '<body epub:type="bodymatter">\n<section>\n' + s.html.join('\n') + '\n</section>\n</body>\n</html>\n'}));
  const toc = []; body.forEach((s, i) => s.hs.forEach((h, k) => toc.push({title: h.t.slice(0, 120), href: 's' + (i + 1) + '.xhtml' + (k || s.html[0].indexOf('<h2') ? '#' + h.id : '')})));
  if(!toc.length || toc[0].href.split('#')[0] !== 's1.xhtml') toc.unshift({title, href: 's1.xhtml'});
  return X.packEpub(title, '', cover, files, toc, {body: 's1.xhtml', imgs, css});
}

/* ================= 보관함의 원본 → 발행 창이 쓰는 것 =================
   maker = {k: 'epub'|'look', cover() → 원본 표지 그림|null, epub({title, cover: 새 표지 캔버스|null, canvas: 표지로 보인 캔버스}) → Blob} */
/* 원고(고친 것) */
async function msMaker(org, paras){
  const rec = await L.orgGet(org.key); if(!rec) return null;
  if(org.k === 'epub'){
    const f = new File([rec.blob], org.n || 'book.epub');
    return {k: 'epub', cover: () => epubCover(f), async epub(o){ const bk = await B.epubBook(f, true); return epubRemake(bk, planOf(bk.paras, paras(), p => !!p.el), {title: o.title, cover: o.cover}); }};
  }
  const look = relook(await openLook(rec.blob)), src = look.items.filter(t => t.p).map(t => t.p);
  const done = () => { const plan = planOf(src, paras(), p => p.sep); return dress(look, p => { const a = plan.get(p) || {}; return a.del ? null : Object.assign({runs: a.runs || p.runs, chap: p.chap, sep: p.sep && !a.runs}, {after: a.after, before: a.before}); }); };
  return {k: 'look', cover: lookMaker(look).cover, epub: async o => lookEpub(done(), o.title, await X.toJpeg(o.canvas))};
}
/* 새 원고에 붙일 틀을 보관함에 넣고, 원고에 적을 표시를 돌려준다 */
async function keep(blob, k, name){
  const key = 'org:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  try{ await L.orgPut(key, blob, {n: name}); }catch(e){ return null; }   // 저장 공간이 모자라면 글만
  return {key, k, n: name};
}
/* 파일에서 바로 발행: 글은 바꾸지 않는다. EPUB은 제목·표지만 새로, PDF는 모양을 입힌다 */
function epubMaker(f){ return {k: 'epub', cover: () => epubCover(f), epub: async o => epubRemake(await B.epubBook(f, true), new Map(), {title: o.title, cover: o.cover})}; }
function lookMaker(look){ return {k: 'look', async cover(){ return look.cover ? loadImg(new Blob([look.cover.data], {type: 'image/jpeg'})) : null; }, epub: async o => lookEpub(dress(look, p => p), o.title, await X.toJpeg(o.canvas))}; }

/* 원고가 지워졌는데 남은 틀을 치운다(앱을 연 뒤 한 번) */
setTimeout(async () => { try{ const all = await W.DB.all(), on = new Set(all.filter(r => !r.deleted && r.lt && r.lt.org).map(r => r.lt.org.key)); await L.orgSweep(k => k.startsWith('org:') && !on.has(k)); }catch(e){} }, 8000);

window.__orig = {epubRemake, epubCover, planOf, align, lookOf, dress, packLook, openLook, relook, lookEpub, msMaker, lookMaker, epubMaker, keep, loadImg, squash, findMark};
})();
