/* 라이트닝 라이트 — 읽기 모드 · EPUB 만들기 · 변환 · EPUB·PDF를 원고로 · PDF 저장
   읽기 모드: HWP·HWPX·DOCX·TXT·PDF·EPUB을 열어 보기만 한다. 연 파일과 읽던 자리는 서재(library.js)에 두어
   「이어 읽기」로 다시 열고, 드라이브에 연결돼 있으면 다른 기기에서도 같은 자리부터 읽는다.
   EPUB·PDF → 원고: 편집에서 EPUB·PDF를 고르면 자동편집(autoedit.js)을 거쳐 장 제목과 문단만 남은 원고로 연다. epubBook·pdfBook은 번역(translate.js)도 쓴다.
   변환: 파일 하나를 바로 전자책으로. 깔끔하게(자동편집) · 원본 모양(origin.js) · 쪽 그대로.
   EPUB: 크레마샤인(흑백 전자잉크)용 조판. 본문은 한 글자도 고치지 않는다. 표지는 제목·작가 이름으로 그린다.
   PDF: 본문 서식 그대로 인쇄 창을 띄운다('PDF로 저장'). */
(() => {
'use strict';
const W = window.__wongo;
if(!W || typeof document === 'undefined') return;
const $ = s => document.querySelector(s);
const paper = $('#paper');
const esc = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toast = W.toast, narrow = W.narrow;
const stemOf = name => String(name || '').replace(/\.[^.]+$/, '');
const extOf = name => ((String(name || '').match(/\.([^.]+)$/) || [])[1] || '').toLowerCase();
const paraText = p => p.runs.map(r => r.t).join('');
const sceneRe = W.sceneRe;
const isSep = t => !!t.trim() && sceneRe.test(t);
/* 장 제목: 편집기에서 장으로 표시했거나, '제1장 …'·'1. …'처럼 시작하는 짧은 줄(문장으로 끝나지 않는 것) */
const isChap = p => { if(p.chap) return true; const t = paraText(p).trim(); return W.chapRe.test(t) && t.length <= 30 && !/[.?!。…⋯”"’'」』]$/.test(t); };

/* ================= 문서 읽기: 파일 → 문단 모델 [{runs:[{t,b,i}], chap}] ================= */
const ERR = Object.assign({}, W.importErrors, {
  doc_old: '옛 워드 형식(.doc)은 열 수 없습니다. 워드에서 「다른 이름으로 저장 → Word 문서(.docx)」로 바꿔 주세요',
  docx_empty: '워드 문서에서 본문을 찾지 못했습니다',
  epub_drm: '잠금(DRM)이 걸린 전자책은 열 수 없습니다',
  epub_bad: '전자책 파일을 읽지 못했습니다',
  pdf_password: '암호가 걸린 PDF는 열 수 없습니다',
  pdf_bad: 'PDF 파일을 읽지 못했습니다',
  pdf_scan: '글자가 들어 있지 않은 PDF(스캔한 그림)라 글을 뽑을 수 없습니다',
  pdf_lib: 'PDF를 읽는 부품을 받지 못했습니다. 인터넷에 연결한 뒤 한 번 열면 그 뒤로는 오프라인에서도 됩니다',
  unsupported: '이 형식은 열 수 없습니다',
  empty: '문서에 글이 없습니다'
});
const errText = e => ERR[e && e.message] || '이 파일을 읽지 못했습니다';
async function sniff(f){
  const h = new Uint8Array(await f.slice(0, 8).arrayBuffer());
  if(h[0] === 0x25 && h[1] === 0x50 && h[2] === 0x44 && h[3] === 0x46) return 'pdf';
  if(h[0] === 0x50 && h[1] === 0x4B) return 'zip';
  if(h[0] === 0xD0 && h[1] === 0xCF) return 'ole';
  return 'text';
}
async function readTxt(f){
  const buf = await f.arrayBuffer(); let text;
  try{ text = new TextDecoder('utf-8', {fatal: true}).decode(buf); }catch(e){ text = new TextDecoder('euc-kr').decode(buf); }
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').map(l => ({runs: l ? [{t: l, b: false, i: false}] : [], chap: false}));
}
/* 글자 크기(h)를 가장 많이 쓴 크기 대비 비율(r)로 바꾼다 */
function sizeRatio(paras){
  const w = new Map();
  for(const p of paras) for(const r of p.runs) if(r.h) w.set(r.h, (w.get(r.h) || 0) + r.t.length);
  let base = 0, best = -1; for(const [h, n] of w) if(n > best){ best = n; base = h; }
  for(const p of paras) for(const r of p.runs){
    let q = r.h && base ? Math.round(r.h / base * 100) / 100 : 1;
    if(Math.abs(q - 1) < 0.05) q = 1;
    delete r.h; if(q !== 1) r.r = q;
  }
  return paras;
}
async function readDocx(z){
  const xml = await z.text('word/document.xml'); if(!xml) throw new Error('docx_empty');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const on = el => { if(!el) return false; const v = el.getAttributeNS(NS, 'val') || el.getAttribute('w:val'); return !(v === '0' || v === 'false' || v === 'none'); };
  const kid = (el, name) => { for(const c of el.children) if(c.namespaceURI === NS && c.localName === name) return c; return null; };
  const paras = [];
  for(const p of doc.getElementsByTagNameNS(NS, 'p')){
    const ppr = kid(p, 'pPr'), st = ppr && kid(ppr, 'pStyle');
    const sv = st ? (st.getAttributeNS(NS, 'val') || st.getAttribute('w:val') || '') : '';
    const chap = /^(heading|title|제목)/i.test(sv);
    let cur = {runs: [], chap};
    let hh = 0;
    const push = (t, b, i) => { if(!t) return; const l = cur.runs[cur.runs.length - 1]; if(l && l.b === b && l.i === i && l.h === hh) l.t += t; else cur.runs.push({t, b, i, h: hh}); };
    for(const r of p.getElementsByTagNameNS(NS, 'r')){
      // 글상자 안의 문단은 그 문단 차례에 따로 읽으므로, 이 문단에 바로 속한 글만 읽는다
      let a = r.parentNode; while(a && a !== p && !(a.namespaceURI === NS && a.localName === 'p')) a = a.parentNode;
      if(a !== p) continue;
      const rpr = kid(r, 'rPr'), b = !!rpr && on(kid(rpr, 'b')), i = !!rpr && on(kid(rpr, 'i'));
      const sz = rpr && kid(rpr, 'sz'); hh = sz ? Number(sz.getAttributeNS(NS, 'val') || sz.getAttribute('w:val')) || 0 : 0;
      for(const c of r.children){
        if(c.namespaceURI !== NS) continue;
        if(c.localName === 't') push(c.textContent, b, i);
        else if(c.localName === 'tab') push('\t', b, i);
        else if(c.localName === 'noBreakHyphen') push('-', b, i);
        else if(c.localName === 'br' || c.localName === 'cr'){
          const ty = c.getAttributeNS(NS, 'type') || c.getAttribute('w:type');
          if(ty === 'page' || ty === 'column') continue;
          paras.push(cur); cur = {runs: [], chap: false};
        }
      }
    }
    paras.push(cur);
  }
  if(!paras.some(p => paraText(p).trim())) throw new Error('docx_empty');
  return sizeRatio(paras);
}
/* 글로 된 문서(HWP·HWPX·DOCX·TXT)를 문단 모델로 읽는다 */
async function readTextDoc(f){
  const kind = await sniff(f), ext = extOf(f.name);
  if(kind === 'pdf') throw new Error('unsupported');
  if(kind === 'ole'){
    if(ext === 'doc') throw new Error('doc_old');
    try{ return await Hangul.read(f); }catch(e){ if(e && e.message === 'unknown_format' && ext !== 'hwp') throw new Error('doc_old'); throw e; }
  }
  if(kind === 'zip'){
    const z = await Hangul.unzip(await f.arrayBuffer());
    if(z.names.includes('word/document.xml')) return readDocx(z);
    if(z.names.includes('META-INF/container.xml') && !z.names.some(n => /^Contents\/section/.test(n))) throw new Error('unsupported');
    return Hangul.read(f);
  }
  if(ext && !['txt', 'text', 'md'].includes(ext)) throw new Error(ext === 'doc' ? 'doc_old' : 'unsupported');
  return readTxt(f);
}

/* ================= 읽기 모드 ================= */
const rd = {el: $('#reader'), doc: $('#rdDoc'), scroll: $('#rdScroll'), urls: [], pdf: null, obs: null, token: 0, libId: null, anchors: null, pages: 0, moved: false};
function rdReset(){
  rd.token++;
  clearTimeout(rdPosT); rdPosT = null; rd.libId = null; rd.onPos = null; rd.anchors = null; rd.pages = 0; rd.moved = false;
  pg.cur = 0; pg.n = 1; pg.anchor = null; rd.scroll.scrollLeft = 0;
  if(rd.obs){ rd.obs.disconnect(); rd.obs = null; }
  if(rd.pdf){ pdfFree(rd.pdf); rd.pdf = null; }
  rd.urls.forEach(u => URL.revokeObjectURL(u)); rd.urls = [];
  rd.doc.textContent = ''; rd.doc.className = '';
  rd.scroll.onscroll = null; $('#rdInfo').textContent = '';
}
/* 읽기 모드 글자 크기: 편집기와 따로 기억(기기마다) */
const RD_MIN = 12, RD_MAX = 44;
const rdFsNow = () => { const v = Number(lsGet('rd-fs')); return v >= RD_MIN && v <= RD_MAX ? v : (parseFloat(paper.style.getPropertyValue('--fs')) || 16); };
function rdFs(v){ v = Math.max(RD_MIN, Math.min(RD_MAX, Math.round(v))); rd.doc.style.setProperty('--fs', v + 'px'); $('#rdSm').disabled = v <= RD_MIN; $('#rdLg').disabled = v >= RD_MAX; return v; }
function rdStep(d){ const v = rdFs(rdFsNow() + d); lsSet('rd-fs', v); rdRelayout(); toast('글자 크기 ' + v, 1200); }
$('#rdSm').onclick = () => rdStep(-1); $('#rdLg').onclick = () => rdStep(1);
/* 전체 화면으로 읽기(번역 모드와 같은 방식): 머리 띠를 숨기고 글만. 글을 누르면 띠가 잠깐 글 위로, 글을 넘기면 들어간다.
   브라우저의 전체 화면은 쓰지 않는다(켤 때마다 「전체 화면을 종료하려면…」 안내가 떠서). F 키로 켜고 끄고, Esc로 끈다 */
function rdSetFull(on){
  on = !!on;
  if(on === rd.el.classList.contains('full')) return;
  const p = rdPosNow();
  rd.el.classList.toggle('full', on); rd.el.classList.remove('peek');
  const b = $('#rdFull');
  b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? '전체 화면 끝내기' : '전체 화면으로 읽기');
  b.title = on ? '전체 화면 끝내기 (F·Esc)' : '전체 화면으로 읽기 (F)';
  if(p) pg.anchor = p.pos;   // 띠가 사라지거나 나와 화면 크기가 바뀌면 rdRelayout이 이 자리로 다시 맞춘다
  rdRelayout();
}
$('#rdFull').onclick = e => { e.stopPropagation(); rdSetFull(!rd.el.classList.contains('full')); };
/* ---- 쪽 넘기기(전자책 리더처럼): 글(EPUB·문서)은 화면 크기의 단(column)으로 한 장씩, PDF는 쪽마다 화면에 맞춰 옆으로 늘어놓는다.
   왼쪽 30%를 누르거나 오른쪽으로 쓸면 앞 쪽, 오른쪽 30%를 누르거나 왼쪽으로 쓸면 다음 쪽, 가운데는 위 띠를 숨기고(전체 화면) 다시 보인다.
   휠·←→·PageUp/Down·Space·Home/End도 쪽을 넘긴다. 지금 쪽은 pg.cur, 화면이 바뀔 때 되돌아갈 자리는 pg.anchor ---- */
const pg = {stride: 0, n: 1, cur: 0, anchor: null};
const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function rdDims(){
  const sw = rd.scroll.clientWidth, sh = rd.scroll.clientHeight, small = sw < 620;
  return {sw, sh, padX: small ? 20 : 48, padY: small ? 22 : 40};
}
function rdFitBox(b){
  const {sw, sh, padX, padY} = rdDims(); if(!sw) return;
  const ar = String(b.style.aspectRatio || '1 / 1.414').split('/').map(Number), ratio = ar[0] && ar[1] ? ar[0] / ar[1] : 0.707;
  const w = Math.floor(Math.min(sw - padX * 2, (sh - padY * 2) * ratio));
  b.style.width = w + 'px'; b.style.maxWidth = 'none'; b.style.margin = '0 ' + (sw - w) / 2 + 'px';
}
const pageOf = x => Math.floor((x - rd.scroll.getBoundingClientRect().left + rd.scroll.scrollLeft) / pg.stride + 0.002);
function rdLayout(){
  const {sw, sh, padX, padY} = rdDims(); if(!sw || !sh) return;
  pg.stride = sw;
  let sp = rd.scroll.querySelector(':scope > .pg-spacer');   // 넘길 수 있는 폭 = 쪽 수 × 화면폭(마지막 쪽이 오른쪽으로 밀리지 않게)
  if(!sp){ sp = document.createElement('div'); sp.className = 'pg-spacer'; sp.setAttribute('aria-hidden', 'true'); rd.scroll.appendChild(sp); }
  sp.style.width = '0px';
  if(rd.pdf){ const bs = rd.doc.querySelectorAll('.pdf-page'); bs.forEach(rdFitBox); pg.n = Math.max(1, bs.length); }
  else {
    const colW = Math.min(720, sw - padX * 2), gap = sw - colW, d = rd.doc.style;
    d.setProperty('--pg-w', colW + 'px'); d.setProperty('--pg-gap', gap + 'px'); d.setProperty('--pg-m', gap / 2 + 'px');
    d.setProperty('--pg-h', Math.max(80, sh - padY * 2) + 'px'); d.setProperty('--pg-t', padY + 'px');
    rd.anchors = null;
    let n = Math.round(rd.scroll.scrollWidth / sw);
    const last = rd.doc.lastElementChild;
    if(last){ const rs = last.getClientRects(); if(rs.length) n = Math.max(n, pageOf(rs[rs.length - 1].left) + 1); }
    pg.n = Math.max(1, n);
  }
  sp.style.width = pg.n * sw + 'px';
  if(pg.cur > pg.n - 1) pg.cur = pg.n - 1;
}
function rdShow(k, smooth){
  pg.cur = Math.max(0, Math.min(pg.n - 1, k));
  const left = pg.cur * pg.stride;
  if(smooth && !reduceMotion()) rd.scroll.scrollTo({left, behavior: 'smooth'}); else rd.scroll.scrollLeft = left;
  if(!rd.el.hidden && (rd.pdf || rd.doc.querySelector(ANCH))) $('#rdInfo').textContent = (pg.cur + 1) + ' / ' + pg.n + '쪽';
}
/* 손으로 넘길 때: 쪽을 옮기고 그 쪽의 맨 앞 글을 기억 */
function rdTurn(k){
  rd.el.classList.remove('peek');
  if(k < 0 || k > pg.n - 1){ rdShow(pg.cur, true); return; }
  rdShow(k, true);
  const p = rdPosNow(); if(p) pg.anchor = p.pos;
}
function rdRelayout(){
  if(rd.el.hidden) return;
  rdLayout();
  if(pg.anchor) rdGoPos(pg.anchor); else rdShow(pg.cur, false);
}
let relayT = null;
const rdRelayoutSoon = () => { clearTimeout(relayT); relayT = setTimeout(rdRelayout, 80); };
new ResizeObserver(() => { if(!rd.el.hidden) rdRelayoutSoon(); }).observe(rd.scroll);
rd.doc.addEventListener('load', e => { if(e.target.tagName === 'IMG') rdRelayoutSoon(); }, true);   // 그림이 들어오면 쪽이 바뀐다
if(document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { if(!rd.el.hidden) rdRelayoutSoon(); });
// 누르기: 왼쪽 30% 앞 쪽, 오른쪽 30% 다음 쪽, 가운데는 띠
rd.scroll.addEventListener('click', e => {
  if(e.target.closest('button, a')) return;
  const sel = getSelection(); if(sel && String(sel).trim()) return;   // 글을 고르는 중이면 그대로
  const r = rd.scroll.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
  if(x < 0.3) rdTurn(pg.cur - 1);
  else if(x > 0.7) rdTurn(pg.cur + 1);
  else if(!rd.el.classList.contains('full')) rdSetFull(true);
  else rd.el.classList.toggle('peek');
});
// 쓸기: 손가락을 따라 옆으로 움직이다가, 충분히 쓸었으면 다음·앞 쪽으로, 아니면 제자리로
let sw0 = null;
rd.scroll.addEventListener('touchstart', e => { if(e.touches.length !== 1){ sw0 = null; return; } const t = e.touches[0]; sw0 = {x: t.clientX, y: t.clientY, t: Date.now(), left: pg.cur * pg.stride, moved: false}; }, {passive: true});
rd.scroll.addEventListener('touchmove', e => {
  if(!sw0 || e.touches.length !== 1) return;
  const t = e.touches[0], dx = t.clientX - sw0.x, dy = t.clientY - sw0.y;
  if(!sw0.moved && Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
  sw0.moved = true;
  if(Math.abs(dx) > Math.abs(dy)) rd.scroll.scrollLeft = sw0.left - dx;
}, {passive: true});
rd.scroll.addEventListener('touchend', e => {
  const s = sw0; sw0 = null; if(!s || !s.moved) return;   // 누르기는 click에서
  const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y, v = Math.abs(dx) / Math.max(1, Date.now() - s.t);
  if(Math.abs(dx) > Math.abs(dy) && (Math.abs(dx) > pg.stride * 0.18 || v > 0.35)) rdTurn(pg.cur + (dx < 0 ? 1 : -1));
  else rdShow(pg.cur, true);
}, {passive: true});
rd.scroll.addEventListener('touchcancel', () => { if(sw0 && sw0.moved) rdShow(pg.cur, true); sw0 = null; }, {passive: true});
// 휠: 한 번 굴리면 한 쪽
let wheelAt = 0;
rd.scroll.addEventListener('wheel', e => {
  if(e.ctrlKey) return;   // 화면 확대는 브라우저에
  e.preventDefault();
  const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX, now = Date.now();
  if(Math.abs(d) < 4 || now - wheelAt < 380) return;
  wheelAt = now; rdTurn(pg.cur + (d > 0 ? 1 : -1));
}, {passive: false});
function rdClose(){
  rdSetFull(false);
  if(rd.onPos) rdSavePos();
  if(rd.libId){ rdSavePos(); const L = window.__lib; if(L) setTimeout(() => L.soon(1500), 300); }
  rdReset(); rd.el.hidden = true; rd.el.classList.remove('over'); if(!narrow()) paper.focus({preventScroll: true});
}
/* ---- 읽던 자리: 기기마다 화면 폭·글자 크기가 달라도 같은 데로 가도록 '몇 번째 문단의 어디쯤', PDF는 '몇 쪽의 어디쯤'으로 적는다 ---- */
const ANCH = 'p,h1,h2,h3,h4,h5,h6,li,pre,dt,dd,td,th,figcaption,img';
let rdPosT = null;
function rdMarks(){ return rd.pdf ? [...rd.doc.querySelectorAll('.pdf-page')] : (rd.anchors || (rd.anchors = [...rd.doc.querySelectorAll(ANCH)])); }
function rdPosNow(){
  const ms = rdMarks(); if(!ms.length || !pg.stride) return null;
  const cur = pg.cur;
  if(rd.pdf) return {pos: {pg: cur + 1, f: 0}, pct: Math.round((cur + 1) / ms.length * 100), pages: ms.length};
  if(cur === 0) return {pos: {a: -1}, pct: 0};
  const lastPage = el => { const rs = el.getClientRects(); return rs.length ? pageOf(rs[rs.length - 1].left) : -1; };
  const lastAt = i => { for(; i >= 0; i--){ const v = lastPage(ms[i]); if(v >= 0) return v; } return -1; };   // 숨긴 문단(쪽 머리글)은 앞 글의 쪽으로
  let lo = 0, hi = ms.length - 1;   // 끝이 지금 쪽이거나 그 뒤인 첫 글 = 이 쪽 맨 위에 보이는 글
  while(lo < hi){ const m = (lo + hi) >> 1; if(lastAt(m) >= cur) hi = m; else lo = m + 1; }
  while(lo < ms.length - 1 && !ms[lo].getClientRects().length) lo++;
  const pages = [...new Set([...ms[lo].getClientRects()].map(r => pageOf(r.left)))].sort((a, b) => a - b);
  const idx = Math.max(0, pages.indexOf(cur));
  return {pos: {a: lo, f: pages.length > 1 ? Math.round(idx / pages.length * 1000) / 1000 : 0}, pct: Math.round(cur / pg.n * 100)};
}
/* 적어 둔 자리로: 글이 여러 쪽에 걸쳐 있으면 f(몇 번째 조각쯤)로 그 쪽을 고른다 */
function rdGoPos(p){
  if(!p) return false;
  if(!pg.stride) rdLayout();
  pg.anchor = p;
  if(rd.pdf){ rdShow((p.pg || 1) - 1, false); return (p.pg || 1) > 1; }
  if(p.a === -1 || p.a == null){ rdShow(0, false); return false; }
  const ms = rdMarks(); let el = ms[p.a]; if(!el){ rdShow(0, false); return false; }
  if(!el.getClientRects().length){ let k = p.a; while(k < ms.length - 1 && !ms[k].getClientRects().length) k++; if(!ms[k].getClientRects().length){ k = p.a; while(k > 0 && !ms[k].getClientRects().length) k--; } el = ms[k]; }   // 숨긴 문단이면 가까운 보이는 글
  const pages = [...new Set([...el.getClientRects()].map(r => pageOf(r.left)))].sort((a, b) => a - b);
  if(!pages.length){ rdShow(0, false); return false; }
  rdShow(pages[Math.min(pages.length - 1, Math.floor((p.f || 0) * pages.length + 0.001))], false);
  return true;
}
function rdSavePos(){
  const L = window.__lib, id = rd.libId; if(!L || !(id || rd.onPos)) return;
  const p = rdPosNow(); if(!p) return;
  if(rd.onPos){ rd.onPos(p.pos); return; }
  L.setPos(id, p.pos, Object.assign({pct: p.pct}, p.pages ? {pages: p.pages} : {})).catch(() => {});
}
rd.scroll.addEventListener('scroll', () => { if(!(rd.libId || rd.onPos) || rdPosT) return; rdPosT = setTimeout(() => { rdPosT = null; rdSavePos(); }, 700); });
for(const ev of ['wheel', 'touchstart', 'keydown', 'mousedown']) rd.scroll.addEventListener(ev, () => { rd.moved = true; }, {passive: true});
/* 서재에 두고, 읽던 자리가 있으면 그 쪽을 연다 */
async function rdRemember(f, token, info){
  const L = window.__lib; if(!L) return;
  try{
    const id = await L.rememberRd(f, info);
    if(rd.token !== token) return;
    rd.libId = id;
    const m = await L.meta(id);
    if(rd.token !== token) return;
    if(!(m && m.pos && !rd.moved && rdGoPos(m.pos))) rdSavePos();   // 그림이 늦게 들어와 쪽이 바뀌면 rdRelayout이 이 자리로 다시 맞춘다
  }catch(e){}
}
$('#rdClose').onclick = rdClose;
function rdOpen(name){
  rdReset(); W.closePops(); $('#toast').hidden = true;
  $('#rdName').textContent = name;
  for(const v of ['--font', '--lh']) rd.doc.style.setProperty(v, paper.style.getPropertyValue(v));
  rdFs(rdFsNow());
  $('#rdSize').hidden = false;
  rd.doc.innerHTML = '<p class="rd-wait">여는 중…</p>';
  rd.el.classList.add('paged');
  rd.el.hidden = false; rd.scroll.scrollTop = 0; rd.scroll.focus({preventScroll: true});
  rdLayout();
  if(narrow()) $('#app').classList.remove('drawer');
  return rd.token;
}
function rdText(paras){
  const frag = document.createDocumentFragment(); let chars = 0;
  for(const p of paras){
    const el = document.createElement('p'); const t = paraText(p);
    chars += t.replace(/\s/g, '').length;
    if(isChap(p)) el.className = 'chap'; else if(isSep(t)) el.className = 'rc'; if(p.pb) el.classList.add('pb');
    if(!p.runs.length) el.appendChild(document.createElement('br'));
    for(const r of p.runs){
      let n = document.createTextNode(r.t.replace(/\t/g, ' '));
      if(r.r && r.r > 0.3 && r.r < 6){ const x = document.createElement('span'); x.style.fontSize = r.r + 'em'; x.appendChild(n); n = x; }
      if(r.i){ const x = document.createElement('i'); x.appendChild(n); n = x; }
      if(r.b){ const x = document.createElement('b'); x.appendChild(n); n = x; }
      el.appendChild(n);
    }
    frag.appendChild(el);
  }
  rd.doc.textContent = ''; rd.doc.classList.toggle('indent', !!W.prefs.indent); rd.doc.appendChild(frag);
  $('#rdInfo').textContent = chars.toLocaleString() + '자';
}
/* ---- EPUB: 차례(spine) 순서대로 글과 그림만 옮긴다. 책의 스타일·스크립트는 쓰지 않는다
   (책 CSS에서 '여기서 새 쪽'(page-break-·break-before/after) 규칙만 읽어 장이 새 쪽에서 시작하게 한다) ---- */
const MIME = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml'};
const DROP = new Set(['script', 'style', 'head', 'link', 'meta', 'iframe', 'object', 'embed', 'audio', 'video', 'form', 'input', 'button', 'select', 'textarea', 'title', 'noscript', 'template', 'canvas']);
const KEEP = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li', 'br', 'hr', 'span', 'em', 'i', 'b', 'strong', 'u', 'sup', 'sub', 'small', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'pre', 'code', 'figure', 'figcaption', 'dl', 'dt', 'dd', 'ruby', 'rt', 'rp']);
const INL = new Set(['br', 'span', 'em', 'i', 'b', 'strong', 'u', 'sup', 'sub', 'small', 'code', 'ruby', 'rt', 'rp', 'img']);
const BRK_V = '(?:always|page|left|right|recto|verso)';
const BRK_B = new RegExp('[;{\\s](?:page-)?break-before\\s*:\\s*' + BRK_V, 'i'), BRK_A = new RegExp('[;{\\s](?:page-)?break-after\\s*:\\s*' + BRK_V, 'i');
/* CSS 글에서 새 쪽 규칙의 선택자만: {b: 앞에서 나눔, a: 뒤에서 나눔}. @import는 따라가고 @media 안 규칙도 읽는다 */
async function cssBreaks(z, text, base, memo, depth){
  const out = {b: [], a: []};
  text = String(text || '').replace(/\/\*[\s\S]*?\*\//g, '');
  if(depth < 3) for(const m of text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)){
    const r = await cssFile(z, resolvePath(base, m[1]), memo, depth + 1); out.b.push(...r.b); out.a.push(...r.a);
  }
  text = text.replace(/@(?:import|charset|namespace)[^;{}]*;/gi, '')
    .replace(/@media([^{]*)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/gi, (m, q, body) => /print/i.test(q) && !/screen|all|handheld|amzn/i.test(q) ? '' : body);   // 인쇄용 규칙은 뺀다
  for(const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
    const sel = m[1].trim(), d = ';' + m[2]; if(!sel || sel[0] === '@') continue;
    if(BRK_B.test(d)) out.b.push(sel);
    if(BRK_A.test(d)) out.a.push(sel);
  }
  return out;
}
function cssFile(z, path, memo, depth){
  if(!path) return Promise.resolve({b: [], a: []});
  if(!memo.has(path)) memo.set(path, z.text(path).then(t => t == null ? {b: [], a: []} : cssBreaks(z, t, path, memo, depth)));
  return memo.get(path);
}
async function fileBreaks(z, body, href, memo){
  const dom = body.ownerDocument, rules = [], brk = {b: new Set(), a: new Set()};
  for(const l of dom.getElementsByTagNameNS('*', 'link')) if(/stylesheet/i.test(l.getAttribute('rel') || '') && !/alternate/i.test(l.getAttribute('rel'))) rules.push(cssFile(z, resolvePath(href, l.getAttribute('href')), memo, 0));
  for(const st of dom.getElementsByTagNameNS('*', 'style')) rules.push(cssBreaks(z, st.textContent, href, memo, 0));
  for(const r of await Promise.all(rules)) for(const k of ['b', 'a']) for(const sel of r[k]){ try{ for(const e of body.querySelectorAll(sel)) brk[k].add(e); }catch(e){} }
  return brk;
}
/* 나눔이 둘 겹치거나 앞뒤에 글이 없으면 빈 쪽이 생기므로, 글·그림 사이에 있는 나눔만 남긴다 */
function tidyBreaks(root){
  let seen = false, pend = null, lastB = null; const open = [];
  const endOf = e => { if(seen && !pend){ pend = e; } else e.classList.remove('pa'); };
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for(let n = w.nextNode(); n; n = w.nextNode()){
    while(open.length && !open[open.length - 1].contains(n)) endOf(open.pop());
    if(n.nodeType === 3 || n.localName === 'img'){
      if(n.nodeType === 3 && (!n.nodeValue.trim() || (n.parentElement && n.parentElement.closest('.rd-x')))) continue;   // 숨긴 쪽 머리글은 글로 치지 않는다
      seen = true; pend = null; lastB = null; continue;
    }
    if(n.classList.contains('pb')){
      if(pend){ pend.classList.remove('pa'); pend = null; seen = false; lastB = n; }
      else if(seen){ seen = false; lastB = n; }
      else n.classList.remove('pb');
    }
    if(n.classList.contains('pa')) open.push(n);
  }
  while(open.length) endOf(open.pop());
  if(pend) pend.classList.remove('pa');
  if(lastB) lastB.classList.remove('pb');
}
/* 책에 새 쪽 규칙이 하나도 없을 때: 두 번 넘게 나오는 가장 큰 제목 단계를 장 제목으로 보고, 그 앞에 글이 있으면 새 쪽 */
function headBreaks(parts){
  const cnt = [0, 0, 0, 0, 0, 0, 0];
  for(const p of parts) for(const h of p.querySelectorAll('h1,h2,h3,h4,h5,h6')) cnt[+h.localName[1]]++;
  const L = cnt.findIndex((c, i) => i > 0 && c >= 2); if(L < 1) return;
  for(const p of parts){
    let seen = false; const w = document.createTreeWalker(p, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for(let n = w.nextNode(); n; n = w.nextNode()){
      if(n.nodeType === 3){ if(n.nodeValue.trim() && !n.parentNode.closest('h1,h2,h3,h4,h5,h6')) seen = true; }
      else if(n.localName === 'img') seen = true;
      else if(/^h[1-6]$/.test(n.localName) && +n.localName[1] <= L){ if(seen) n.classList.add('pb'); seen = false; }
    }
  }
}
function resolvePath(base, href){
  href = String(href || '').split('#')[0].split('?')[0];
  try{ href = decodeURIComponent(href); }catch(e){}
  if(/^[a-z]+:/i.test(href)) return null;
  const parts = href.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for(const seg of href.split('/')){ if(seg === '..') parts.pop(); else if(seg && seg !== '.') parts.push(seg); }
  return parts.join('/');
}
/* ---- 쪽 머리글·쪽에서 끊긴 문단 (번역 모드·읽기 모드가 같이 쓴다) ----
   종이책 판(PDF·워드)을 바꾼 전자책에는 쪽이 바뀌던 자리마다 「MIA BALLARD 5」 같은 쪽 머리글과 구분선이 문단으로 끼어 있고,
   그 자리에서 한 문장이 두 문단으로 끊겨 있다. 문단은 그대로 두고 표시만 단다. ps: [{c, h, hw, s, k}], textOf(p): 그 문단의 글
   x: 숨기고 번역하지 않는 문단(쪽 머리글, 그 옆의 구분선, 장 제목 밑 구분선)
   j: 앞 문단에서 끊겨 이어지는 조각 — 앞 문단과 한 문단으로 보인다(번역 모드는 둘 다 아직이면 한 문단으로 번역)
   hw: 「ONE」「TWENTY-TWO」처럼 숫자를 말로 쓴 장 제목(1부터 차례대로 셋 넘게 나올 때)과, 그 제목들과 같은 구분선을 밑에 둔 짧은 줄(PROLOGUE 등) */
const NUMS = {one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19};
const TENS = {twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90};
function wordNum(t){   // 'TWENTY-ONE' → 21, 'Chapter Three' → 3
  const m = t.toLowerCase().replace(/^chapter\s+/, '').replace(/[.:]$/, '').match(/^([a-z]+)(?:[\s-]+([a-z]+))?$/); if(!m) return 0;
  if(!m[2]) return NUMS[m[1]] || TENS[m[1]] || 0;
  return TENS[m[1]] && NUMS[m[2]] < 10 ? TENS[m[1]] + NUMS[m[2]] : 0;
}
const spaced = s => String(s).replace(/[\s\u00a0\u2000-\u200b\u3000]+/g, ' ').trim();
const RULE_LINE = /^[\s_\-\u2010-\u2015~=·•.]{3,}$/;   // 글자 없이 줄표·밑줄만
const openEnd = s => !/[.!?…⋯:;"”’'»」』)\]\-\u2010-\u2015。！？]$/.test(s);   // 문장이 맺어지지 않은 채 끝남
const LOWER = /^\p{Ll}/u;
const HEADER_RE = /^(\D{1,60}?)[\s|·•:,\-\u2010-\u2015]*(\d{1,4})$|^(\d{1,4})[\s|·•:,\-\u2010-\u2015]*(\D{1,60})$/;
const NOT_HEADER = /^(chapter|part|book|section|volume|vol|page|day|week|month|year|room|act|scene|letter|step|level|no|number|track|episode)\b/;
const isHead = p => !p.nc && !!(p.c || p.h || p.hw);   // nc: 제목 낱말로 시작할 뿐 문장인 줄(번역 책)
function pageMarks(ps, title, author, textOf){
  for(const p of ps){ delete p.x; delete p.j; delete p.hw; }
  const T = ps.map(p => p.s ? '' : spaced(textOf(p)));
  const norm = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // 1. 쪽 머리글: 「글 + 쪽 번호」·「쪽 번호 + 글」 줄. 작가 이름·책 제목이면 세 번, 아니면 번호를 늘려 가며 여덟 번 넘게 나올 때
  const seen = new Map();
  T.forEach((t, i) => {
    if(!t || t.length > 70 || isHead(ps[i])) return;
    const m = t.match(HEADER_RE); if(!m) return;
    const lb = norm(m[1] || m[4]); if(!/\p{L}/u.test(lb)) return;
    if(!seen.has(lb)) seen.set(lb, []);
    seen.get(lb).push([i, +(m[2] || m[3])]);
  });
  const names = new Set([norm(title || ''), norm(author || '')].filter(Boolean));
  for(const [lb, hits] of seen){
    const nums = hits.map(h => h[1]); let up = 0;
    for(let k = 1; k < nums.length; k++) if(nums[k] >= nums[k - 1]) up++;
    const ok = names.has(lb) ? hits.length >= 3
      : hits.length >= 8 && new Set(nums).size >= hits.length * 0.8 && up >= (nums.length - 1) * 0.8 && !NOT_HEADER.test(lb);
    if(ok) for(const [i] of hits) ps[i].x = 1;
  }
  // 2. 숫자를 말로 쓴 장 제목(대문자 또는 Chapter …), 1부터 하나씩 늘어 가는 것만
  const hw = []; let last = 0;
  T.forEach((t, i) => {
    if(!t || t.length > 30 || ps[i].x || isHead(ps[i])) return;
    if(!(/^chapter\s/i.test(t) || (t === t.toUpperCase() && /\p{L}/u.test(t)))) return;
    const v = wordNum(t);
    if(v && (v === last + 1 || (v === 1 && last >= 2))){ hw.push(i); last = v; }
  });
  if(hw.length >= 3){
    for(const i of hw) ps[i].hw = 1;
    const under = new Set(hw.map(i => T[i + 1]).filter(t => t && RULE_LINE.test(t)));
    if(under.size) T.forEach((t, i) => { if(t && t.length <= 40 && !ps[i].x && !isHead(ps[i]) && !RULE_LINE.test(t) && openEnd(t) && under.has(T[i + 1])) ps[i].hw = 1; });
  }
  // 3. 구분선: 쪽 머리글 바로 앞뒤, 장 제목 바로 밑
  const hdr = i => i >= 0 && i < ps.length && ps[i].x && !RULE_LINE.test(T[i]);
  T.forEach((t, i) => { if(t && RULE_LINE.test(t) && !isHead(ps[i]) && (hdr(i - 1) || hdr(i + 1) || (i > 0 && isHead(ps[i - 1])))) ps[i].x = 1; });
  // 4. 끊긴 문단: 쪽 머리글을 사이에 두고 앞 문단이 맺어지지 않았거나 뒤 조각이 소문자로 시작하면 잇는다.
  //    머리글이 없어도 긴 문단이 맺어지지 않은 채 끝나고 다음이 소문자로 시작하면 잇는다(시 같은 짧은 줄은 그대로)
  let prev = -1, junk = false;
  ps.forEach((p, i) => {
    if(p.x || p.cut){ junk = true; return; }
    const t = T[i], pt = prev >= 0 ? T[prev] : '';
    if(t && pt && !p.s && !p.k && !isHead(p) && !isHead(ps[prev])){
      if(junk ? openEnd(pt) || LOWER.test(t) : openEnd(pt) && LOWER.test(t) && pt.length >= 40) p.j = 1;
    }
    prev = i; junk = false;
  });
}
/* EPUB 꾸러미 열기: 차례(spine)·책 정보(OPF). 잠긴 책(DRM)은 여기서 막는다 */
async function epubPkg(f){
  let z;
  try{ z = await Hangul.unzip(await f.arrayBuffer()); }catch(e){ throw new Error('epub_bad'); }
  const cont = await z.text('META-INF/container.xml'); if(!cont) throw new Error('epub_bad');
  const XP = new DOMParser();
  const rf = XP.parseFromString(cont, 'application/xml').getElementsByTagNameNS('*', 'rootfile')[0];
  const opfPath = rf && rf.getAttribute('full-path'); const opfText = opfPath && await z.text(opfPath);
  if(!opfText) throw new Error('epub_bad');
  const opf = XP.parseFromString(opfText, 'application/xml');
  const items = new Map();
  for(const it of opf.getElementsByTagNameNS('*', 'item')) items.set(it.getAttribute('id'), {href: resolvePath(opfPath, it.getAttribute('href')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || ''});
  const spine = [...opf.getElementsByTagNameNS('*', 'itemref')].map(r => ({it: items.get(r.getAttribute('idref')), linear: r.getAttribute('linear') !== 'no'})).filter(x => x.it && x.it.href);
  if(!spine.length) throw new Error('epub_bad');
  // 잠금: 본문 파일이 암호화 목록에 있으면 DRM (글꼴만 가린 책은 괜찮다)
  if(z.names.includes('META-INF/rights.xml')) throw new Error('epub_drm');
  const encX = await z.text('META-INF/encryption.xml');
  if(encX){
    const locked = new Set([...XP.parseFromString(encX, 'application/xml').getElementsByTagNameNS('*', 'CipherReference')].map(c => resolvePath('', c.getAttribute('URI'))));
    if(spine.some(s => locked.has(s.it.href))) throw new Error('epub_drm');
  }
  const meta = tag => { const e = opf.getElementsByTagNameNS('*', tag)[0]; return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  return {z, XP, spine, opf, opfPath, items, title: meta('title'), author: meta('creator'), lang: meta('language')};
}
/* 책의 차례(목차): EPUB3 nav(epub:type="toc")가 둘 넘게 가리키면 그것, 아니면 EPUB2 NCX → [{file, frag, label}] 읽는 순서대로 */
async function epubToc(pkg){
  const {z, XP, opf, items} = pkg, out = [];
  const push = (base, href, label) => {
    if(!href) return; const file = resolvePath(base, href); if(!file) return;
    let frag = String(href).split('#')[1] || ''; try{ frag = decodeURIComponent(frag); }catch(e){}
    out.push({file, frag, label: String(label || '').replace(/\s+/g, ' ').trim()});
  };
  try{
    const nav = [...items.values()].find(it => /\bnav\b/.test(it.props)), t = nav && await z.text(nav.href);
    if(t){
      const d = spineDoc(XP, t).ownerDocument, navs = [...d.getElementsByTagNameNS('*', 'nav')];
      const toc = navs.find(n => /\btoc\b/.test(n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || n.getAttribute('epub:type') || '')) || navs[0];
      if(toc) for(const a of toc.getElementsByTagNameNS('*', 'a')) push(nav.href, a.getAttribute('href'), a.textContent);
    }
    if(out.length < 2){
      out.length = 0;
      const sp = opf.getElementsByTagNameNS('*', 'spine')[0], tid = sp && sp.getAttribute('toc');
      const ncx = (tid && items.get(tid)) || [...items.values()].find(it => /dtbncx/.test(it.type)), x = ncx && await z.text(ncx.href);
      if(x) for(const np of XP.parseFromString(x, 'application/xml').getElementsByTagNameNS('*', 'navPoint')){
        const kid = name => [...np.childNodes].find(c => c.localName === name);
        const lab = kid('navLabel'), con = kid('content');
        push(ncx.href, con && con.getAttribute('src'), lab && lab.textContent);
      }
    }
  }catch(e){ return []; }
  return out;
}
const spineDoc = (XP, text) => {
  let d = XP.parseFromString(text, 'application/xhtml+xml');
  if(d.getElementsByTagName('parsererror').length) d = XP.parseFromString(text, 'text/html');
  return d.getElementsByTagNameNS('*', 'body')[0] || d.documentElement;
};
/* 읽기 모드: 쪽 머리글과 그 옆 구분선은 숨기고, 쪽에서 끊긴 문단은 앞 문단 끝에 옮겨 붙인다. 숫자 말 장 제목(ONE …)은 새 쪽.
   읽던 자리가 '몇 번째 문단'이라 요소는 지우지 않고 숨긴다(rd-x). → 쪽 머리글이나 끊긴 조각으로 시작하는 파일(앞 쪽에 이어 붙일 것)들 */
function rdTidyPages(frag, parts, title, author){
  const LEAF = 'p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre,dt,dd,figcaption,hr,img,table', items = [], cont = new Set();
  for(const e of frag.querySelectorAll(LEAF)){
    const t = e.localName;
    if(e.parentElement && e.parentElement.closest('table')) continue;   // 표는 통째로 하나
    if(t === 'hr' || t === 'img' || t === 'table'){ items.push({e, s: 1}); continue; }
    if(e.querySelector(LEAF)) continue;   // 글을 담은 맨 안쪽 덩어리만
    items.push({e, c: /^h[1-6]$/.test(t) ? 1 : 0, s: 0});
  }
  if(items.length < 3) return cont;
  pageMarks(items, title, author, it => it.e.textContent);
  let head = null; const seen = new Set();
  for(const it of items){
    const part = it.e.closest('.rd-part');
    if(part && !seen.has(part)){ seen.add(part); if(it.x || it.j) cont.add(part); }
    if(it.x){ it.e.classList.add('rd-x'); continue; }
    if(it.hw) it.e.classList.add('chap', 'pb');
    if(it.j && head){ head.appendChild(document.createTextNode(' ')); while(it.e.firstChild) head.appendChild(it.e.firstChild); it.e.classList.add('rd-x'); continue; }
    head = it.e;
  }
  return cont;
}
async function rdEpub(f, token){
  const {z, XP, spine, title, author} = await epubPkg(f);
  const blobUrl = new Map();
  async function img(path){
    if(!path) return null;
    if(blobUrl.has(path)) return blobUrl.get(path);
    const data = await z.get(path); if(!data) return null;
    const u = URL.createObjectURL(new Blob([data], {type: MIME[extOf(path)] || 'application/octet-stream'}));
    rd.urls.push(u); blobUrl.set(path, u); return u;
  }
  function styleClass(el){
    const st = (el.getAttribute('style') || '').replace(/\s+/g, '').toLowerCase(), c = [];
    if(/text-align:center/.test(st) || el.getAttribute('align') === 'center') c.push('rc');
    else if(/text-align:right/.test(st)) c.push('rr');
    if(/display:table/.test(st) && /margin:0auto/.test(st)) c.push('rt');
    return c.join(' ');
  }
  let brk = {b: new Set(), a: new Set()}; const memo = new Map();
  async function clean(src, out, base){
    for(const n of src.childNodes){
      if(n.nodeType === 3){ out.appendChild(document.createTextNode(n.nodeValue)); continue; }
      if(n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase();
      if(DROP.has(tag)) continue;
      if(tag === 'img' || tag === 'image'){
        const u = await img(resolvePath(base, n.getAttribute('src') || n.getAttribute('xlink:href') || n.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || n.getAttribute('href')));
        if(u){ const e = document.createElement('img'); e.src = u; e.alt = n.getAttribute('alt') || ''; out.appendChild(e); }
        continue;
      }
      if(tag === 'svg'){ await clean(n, out, base); continue; }
      const e = document.createElement(KEEP.has(tag) ? tag : (tag === 'a' ? 'span' : 'div'));
      let c = styleClass(n);
      if(!INL.has(e.localName)){
        const st = ';' + (n.getAttribute('style') || '');
        if(brk.b.has(n) || BRK_B.test(st)) c += ' pb';
        if(brk.a.has(n) || BRK_A.test(st)) c += ' pa';
      }
      c = c.trim(); if(c) e.className = c;
      await clean(n, e, base);
      if(KEEP.has(tag) || e.childNodes.length) out.appendChild(e);
    }
  }
  const frag = document.createDocumentFragment(), parts = [];
  for(const s of spine){
    if(!s.linear || /\bnav\b/.test(s.it.props)) continue;
    const text = await z.text(s.it.href); if(text == null) continue;
    const body = spineDoc(XP, text);
    brk = await fileBreaks(z, body, s.it.href, memo);   // 이 파일에 걸린 책 CSS(link·style)의 새 쪽 규칙을 원래 요소에 표시해 둔다
    const part = document.createElement('div'); part.className = 'rd-part';
    await clean(body, part, s.it.href);
    if(rd.token !== token) return;
    if(part.textContent.trim() || part.querySelector('img')){ frag.appendChild(part); parts.push(part); }
  }
  if(!parts.length) throw new Error('empty');
  // 장 나눔: 책 규칙이 없으면 제목으로 짐작, 파일마다 새 쪽(쪽 머리글·끊긴 문장으로 시작하는 파일은 앞 쪽에 이어서), 빈 쪽이 생기는 나눔은 뺌
  if(!frag.querySelector('.pb,.pa')) headBreaks(parts);
  const cont = rdTidyPages(frag, parts, title, author);
  parts.forEach((p, i) => { if(i && !cont.has(p)) p.classList.add('pb'); });
  tidyBreaks(frag);
  rd.doc.textContent = ''; rd.doc.classList.add('indent'); rd.doc.appendChild(frag);
  return title;
}
/* ---- EPUB → 문단 모델: 원고로 바꾸기·번역 모드가 쓴다 ----
   차례 순서대로 글만 문단으로 옮긴다. 제목 태그(h1~h6)는 장 제목(chap), <hr>는 별표 줄(sep), 그림·표 모양·스타일은 버린다.
   기울임·굵게는 살린다. 구텐베르크 책 앞뒤의 안내·약관 글에는 pg를 붙여 둔다(번역 모드는 건너뛴다).
   → {title, author, lang, paras: [{runs:[{t,b,i}], chap, lv, sep, pg}]} */
const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'dt', 'dd', 'td', 'th', 'figcaption', 'caption', 'section', 'article', 'header', 'footer', 'aside', 'nav', 'table', 'tbody', 'thead', 'tfoot', 'tr', 'ul', 'ol', 'dl', 'figure', 'center', 'address', 'body', 'main', 'hgroup']);
const SKIP = new Set(['img', 'image', 'svg', 'math', 'rt', 'rp']);
const PG_START = /\*{3}\s*START OF (THE|THIS) PROJECT GUTENBERG/i, PG_END = /\*{3}\s*END OF (THE|THIS) PROJECT GUTENBERG/i;
/* 자동편집(autoedit.js)이 보는 표시: fl 파일 번호, nr 각주를 가리키는 번호의 자리([시작, 길이]), fn 각주 문단, gp 앞에 빈 줄 */
const NOTE_TX = /^[\[(]?(?:\d{1,4}|[*†‡§¶＊]{1,3}|[a-z]|[ivxl]{1,5})[\])]?$/i, FN_CLS = /\b(?:foot|end)-?notes?\b/i, FN_TYPE = /\b(?:doc-)?(?:foot|end|rear)notes?\b/;
const epType = n => (n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '') + ' ' + (n.getAttribute('role') || '');
function isNoteRef(n){
  if(/noteref/.test(epType(n))) return true;
  const h = n.getAttribute('href') || '', t = n.textContent.replace(/\s+/g, ''); if(!h.includes('#') || !NOTE_TX.test(t)) return false;
  return /^[\[(*†‡§¶＊]/.test(t) || /fnanchor|note/i.test(n.getAttribute('class') || '') || !!n.querySelector('sup') || !!(n.closest && n.closest('sup')) || /(fn|note|ftn|foot|end)[^/]*$/i.test(h);
}
async function epubBook(f){
  const pkg = await epubPkg(f), paras = []; let fl = 0, gap = false;
  // 장 시작(k): 책 차례가 가리키는 자리. 쓸 만한 차례가 없으면 파일 첫머리와 책 CSS의 새 쪽 규칙.
  // 문단을 나누는 방식·글은 바꾸지 않는다(번역 모드의 책 번호가 글로 정해지므로)
  const lin = new Set(pkg.spine.filter(s => s.linear && !/\bnav\b/.test(s.it.props)).map(s => s.it.href));
  const toc = (await epubToc(pkg)).filter(e => lin.has(e.file)), useToc = toc.length >= 2, memo = new Map();
  let pend = null, tg = null, brkB = null;
  const mark = lab => { if(!pend) pend = []; if(lab && !pend.includes(lab)) pend.push(lab); };
  let cur = null;
  const end = () => {
    if(!cur) return;
    const rs = cur.runs;
    if(rs.length){ rs[0].t = rs[0].t.replace(/^\s+/, ''); rs[rs.length - 1].t = rs[rs.length - 1].t.replace(/\s+$/, ''); }
    cur.runs = rs.filter(r => r.t);
    if(cur.runs.some(r => r.t.trim())) paras.push(cur);
    cur = null;
  };
  const add = (t, c) => {
    if(!cur){
      if(!t.trim()) return;
      cur = {runs: [], chap: !!c.h, lv: c.h || 0, sep: false, pg: c.pg, fl}; t = t.replace(/^\s+/, '');
      if(c.fn) cur.fn = 1; if(gap){ cur.gp = 1; gap = false; }
      if(pend){ cur.k = 1; if(pend.length) cur.kt = pend.join(' ').slice(0, 120); pend = null; }
    }
    if(c.nt && t.trim()){ const at = cur.runs.reduce((s, r) => s + r.t.length, 0), z = cur.nr && cur.nr[cur.nr.length - 1]; if(z && z[0] + z[1] === at) z[1] += t.length; else (cur.nr || (cur.nr = [])).push([at, t.length]); }
    const l = cur.runs[cur.runs.length - 1];
    if(l && l.b === c.b && l.i === c.i) l.t += t; else cur.runs.push({t, b: c.b, i: c.i});
  };
  function walk(node, c){
    for(const n of [...node.childNodes]){
      if(n.nodeType === 3){
        if(c.pre){ n.nodeValue.split('\n').forEach((ln, k) => { if(k) end(); add(ln.replace(/\t/g, ' '), c); }); }
        else add(n.nodeValue.replace(/[ \t\n\r\f]+/g, ' '), c);
        continue;
      }
      if(n.nodeType !== 1) continue;
      const tag = n.localName.toLowerCase();
      if(DROP.has(tag) || SKIP.has(tag)) continue;
      if(tag === 'br'){ if(c.h) add(' ', c); else end(); continue; }
      if(tag === 'hr'){ end(); paras.push({runs: [{t: '* * *', b: false, i: false}], chap: false, lv: 0, sep: true, pg: c.pg, fl}); gap = false; continue; }
      const id = n.getAttribute('id') || '', cls = n.getAttribute('class') || '';
      if(tg){ const ls = (id && tg.get(id)) || (n.getAttribute('name') && tg.get(n.getAttribute('name'))); if(ls) ls.forEach(mark); }
      if(brkB && (brkB.has(n) || BRK_B.test(';' + (n.getAttribute('style') || '')))) mark('');
      const k = Object.assign({}, c);
      if(/\b(pagenum|pageno|page-?number)\b/i.test(cls)) continue;   // 종이책 쪽 번호 표시는 버린다
      if(/^pg-(header|footer)/i.test(id) || /\bpg-boilerplate\b/i.test(cls)) k.pg = true;
      if(/^h[1-6]$/.test(tag)) k.h = +tag[1];
      if(tag === 'i' || tag === 'em' || tag === 'cite' || tag === 'dfn' || tag === 'var') k.i = true;
      if(tag === 'b' || tag === 'strong') k.b = true;
      if(tag === 'pre') k.pre = true;
      if(tag === 'a' && isNoteRef(n)) k.nt = true;
      if(BLOCK.has(tag)){
        if(FN_TYPE.test(epType(n)) || FN_CLS.test(cls)) k.fn = true;
        if((tag === 'p' || tag === 'div') && !n.textContent.trim() && (n.textContent.includes('\u00a0') || n.querySelector('br')) && !n.querySelector('img,svg,hr')) gap = true;   // 빈 줄로 둔 문단
        end(); walk(n, k); end();
      } else walk(n, k);
    }
  }
  for(const s of pkg.spine){
    if(!s.linear || /\bnav\b/.test(s.it.props)) continue;
    const text = await pkg.z.text(s.it.href); if(text == null) continue;
    const body = spineDoc(pkg.XP, text); fl++; gap = false;
    if(useToc){
      tg = new Map();
      for(const e of toc) if(e.file === s.it.href){
        if(!e.frag || e.frag === body.getAttribute('id')) mark(e.label);
        else { if(!tg.has(e.frag)) tg.set(e.frag, []); tg.get(e.frag).push(e.label); }
      }
    } else { mark(''); brkB = (await fileBreaks(pkg.z, body, s.it.href, memo)).b; }
    walk(body, {b: false, i: false, h: 0, pre: false, pg: false});
    end();
  }
  // 옛 구텐베르크 책: '*** START OF …' 앞과 '*** END OF …' 뒤가 안내·약관 글
  const si = paras.findIndex(p => PG_START.test(paraText(p))), ei = paras.findIndex(p => PG_END.test(paraText(p)));
  if(si >= 0) for(let k = 0; k <= si; k++) paras[k].pg = true;
  if(ei >= 0) for(let k = ei; k < paras.length; k++) paras[k].pg = true;
  // 별표 줄 정리: 처음·끝, 잇달아 나온 것, 장 제목 바로 앞뒤의 것은 뺀다
  const out = [];
  for(let k = 0; k < paras.length; k++){
    const p = paras[k];
    if(p.sep){
      const prev = out[out.length - 1], next = paras.slice(k + 1).find(x => !x.sep);
      if(!prev || prev.sep || prev.chap || !next || next.chap || !!next.pg !== !!p.pg) continue;
    }
    out.push(p);
  }
  if(!out.length) throw new Error('empty');
  if(!useToc){
    // 차례 없이 파일·CSS로 짐작한 장: 제목 태그로 장이 나뉘는 책은 그것만 쓰고(파일 경계가 장 중간일 수 있다),
    // 아니면 장 첫 문단이 짧고 문장 같지 않으면(끝에 마침표·따옴표 없음) 장 제목으로
    if(out.some(p => p.chap)) out.forEach(p => { delete p.k; });
    else out.forEach(p => { if(!p.k || p.sep) return; const t = paraText(p).trim(); if(t.length <= 50 && !/[.!?,;:…⋯”"’)\]]$/.test(t) && !/^[“"‘'(\[]/.test(t)) p.h = 1; });
  }
  // 차례 이름과 글이 같은 짧은 문단(제목 태그가 아닌 장 제목, 「CHAPTER I.」 + 「Down the Rabbit-Hole」처럼 둘로 나뉜 것도)은 h
  const norm = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  out.forEach((p, i) => {
    if(!p.k || !p.kt) return;
    let rest = norm(p.kt);
    for(let j = i; j < out.length && j < i + 3; j++){
      const q = out[j]; if(j > i && q.k) break;
      const raw = paraText(q).trim(), t = norm(raw);
      if(q.sep || !t || raw.length > 120 || !rest.includes(t)) break;
      q.h = 1; rest = rest.replace(t, '');
    }
  });
  return {title: pkg.title || stemOf(f.name), author: pkg.author, lang: pkg.lang, paras: out};
}
async function isEpubFile(f){
  const kind = await sniff(f);
  return kind === 'zip' && (extOf(f.name) === 'epub' || await isEpub(f));
}
/* 편집 가능 문서로 바꿀 책: EPUB과 PDF */
async function isBookFile(f){ return (await sniff(f)) === 'pdf' || await isEpubFile(f); }

/* ---- PDF → 문단 모델: 글이 들어 있는 PDF에서 글을 뽑아 문단을 다시 세운다(편집 가능 문서·번역 모드) ----
   같은 높이의 글 조각을 한 줄로 모으고, 줄을 문단으로 잇는다. 새 문단: 줄 간격이 벌어짐 · 들여 쓴 줄 · 앞줄이 짧게 끝남.
   쪽마다 같은 자리에 되풀이되는 머리글·꼬리글과 쪽 번호는 뺀다. 본문보다 15% 넘게 큰 짧은 줄은 장 제목.
   줄을 이을 때: 영어 줄 끝 하이픈은 붙이고, 한글은 문서 전체의 줄 끝 글자를 보고 어절에서 끊긴 문서(띄어 이음)인지
   글자에서 끊긴 문서(붙여 이음)인지 가린다. 굵게·기울임은 살리지 못한다. 스캔한 PDF는 글이 없어 pdf_scan. */
const HANGUL = /[\uAC00-\uD7A3]/;
const WORD_END = new Set('다고를을은는이가의에서도로며면지게만와과요네니까죠야해던한할된될인들께며나라랑데듯처럼고요라서여'.split(''));
// 글자에서 끊긴 문서라도 줄 끝이 이 조사·어미면 낱말이 끝난 자리로 보고 띄어 잇는다(PDF에 띄어쓰기가 안 남은 줄바꿈)
const SURE_END = new Set('는를을은의에로와과도께며면듯서고'.split(''));
function pdfLines(items, flagOf){   // flagOf(조각): 굵게 1 + 기울임 2. 줄마다 글자 수만큼의 표시(fl)를 함께 만든다
  const lines = []; let cur = null;
  const push = () => {
    if(!cur) return;
    const raw = cur.text, text = raw.replace(/\s+/g, ' ').trim();
    if(text){
      const l = {x: cur.x, y: cur.y, end: cur.end, size: cur.n ? cur.sz / cur.n : cur.size, text, sp: /\s$/.test(raw)};
      if(flagOf){ const fl = []; let sp = true; for(let k = 0; k < raw.length; k++){ if(/\s/.test(raw[k])){ if(!sp) fl.push(cur.fl[k]); sp = true; } else { fl.push(cur.fl[k]); sp = false; } } l.fl = fl.slice(0, text.length); }
      lines.push(l);
    }
    cur = null;
  };
  for(const it of items){
    if(typeof it.str !== 'string') continue;
    const t = it.transform, x = t[4], y = t[5], size = Math.hypot(t[2], t[3]) || it.height || 10;
    if(it.str){
      if(cur && Math.abs(y - cur.y) > Math.max(size, cur.size) * 0.5) push();
      if(!cur) cur = {x, y, end: x, size, text: '', sz: 0, n: 0, fl: []};
      else {
        const gap = x - cur.end;
        if(gap > size * 0.2 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
        if(x < cur.x) cur.x = x;
      }
      if(flagOf){ const v = flagOf(it); while(cur.fl.length < cur.text.length) cur.fl.push(cur.fl[cur.fl.length - 1] || 0); for(let k = 0; k < it.str.length; k++) cur.fl.push(v); }
      cur.text += it.str; cur.end = Math.max(cur.end, x + (it.width || 0));
      const len = it.str.trim().length; cur.sz += size * len; cur.n += len;
    }
    if(it.hasEOL) push();
  }
  push();
  return lines;
}
const median = a => { if(!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
const PAGE_NO = /^[\s\-–—·|()[\]]*(\d{1,4}|[ivxlcdm]{1,7})[\s\-–—·|()[\]]*$/i;
/* 쪽 안의 그림 자리(PDF 좌표). 글꼴 조각처럼 작은 것과, 여러 쪽이 함께 쓰는 무늬·로고(g_ 번호)는 뺀다 */
function pdfPics(lib, ops, view){
  const O = lib.OPS, mul = lib.Util.transform, out = [], stack = [], W0 = view[2] - view[0], H0 = view[3] - view[1];
  let m = [1, 0, 0, 1, 0, 0];
  for(let k = 0; k < ops.fnArray.length; k++){
    const fn = ops.fnArray[k], a = ops.argsArray[k];
    if(fn === O.save) stack.push(m);
    else if(fn === O.restore || fn === O.paintFormXObjectEnd) m = stack.pop() || m;
    else if(fn === O.transform) m = mul(m, a);
    else if(fn === O.paintFormXObjectBegin){ stack.push(m); if(a && a[0]) m = mul(m, a[0]); }
    else if(fn === O.paintImageXObject || fn === O.paintInlineImageXObject){
      if(typeof a[0] === 'string' && a[0].startsWith('g_')) continue;
      const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
      out.push([Math.max(view[0], Math.min(...xs)), Math.max(view[1], Math.min(...ys)), Math.min(view[2], Math.max(...xs)), Math.min(view[3], Math.max(...ys))]);
    }
  }
  for(let k = 0; k < out.length; k++) for(let j = k + 1; j < out.length; j++){   // 띠로 잘려 들어간 그림은 하나로
    const p = out[k], q = out[j];
    if(p[0] <= q[2] + 1 && q[0] <= p[2] + 1 && p[1] <= q[3] + 1 && q[1] <= p[3] + 1){ out[k] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]; out.splice(j, 1); k = -1; break; }
  }
  return out.filter(p => p[2] - p[0] > W0 * 0.1 && p[3] - p[1] > H0 * 0.04).map(p => ({x0: p[0], y0: p[1], x1: p[2], y1: p[3], cover: (p[2] - p[0]) * (p[3] - p[1]) / (W0 * H0)}));
}
async function pdfShot(page, boxes, long, q){   // 쪽을 한 번 그려 자리마다 JPEG로. boxes가 없으면 쪽 전체
  const v = page.getViewport({scale: 1}), all = boxes || [null];
  const rect = (p, vp) => { if(!p) return [0, 0, vp.width, vp.height]; const t = vp.transform, at = (x, y) => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]], r = [...at(p.x0, p.y0), ...at(p.x1, p.y1)]; return [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.abs(r[2] - r[0]), Math.abs(r[3] - r[1])]; };
  const big = Math.max(...all.map(p => { const r = rect(p, v); return Math.max(r[2], r[3]); }));
  const vp = page.getViewport({scale: Math.min(long / big, 3200 / Math.max(v.width, v.height))}), cv = document.createElement('canvas');
  cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
  const c0 = cv.getContext('2d'); c0.fillStyle = '#fff'; c0.fillRect(0, 0, cv.width, cv.height);
  await page.render({canvasContext: c0, viewport: vp, canvas: cv}).promise;
  const out = [];
  for(const p of all){
    let c = cv;
    if(p){ const r = rect(p, vp); c = document.createElement('canvas'); c.width = Math.max(1, Math.round(r[2])); c.height = Math.max(1, Math.round(r[3])); c.getContext('2d').drawImage(cv, -Math.round(r[0]), -Math.round(r[1])); }
    const bl = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q)); if(!bl) throw new Error('pdf_bad');
    out.push({data: new Uint8Array(await bl.arrayBuffer()), w: c.width, h: c.height}); if(p) c.width = 0;
  }
  cv.width = 0;
  return out;
}
async function openPdf(f){
  const {lib, at} = await loadPdfLib();
  try{ return await lib.getDocument({data: new Uint8Array(await f.arrayBuffer()), cMapUrl: at('cmaps/'), cMapPacked: true, standardFontDataUrl: at('standard_fonts/'), wasmUrl: at('wasm/')}).promise; }
  catch(e){ throw new Error(e && e.name === 'PasswordException' ? 'pdf_password' : 'pdf_bad'); }
}
/* 「쪽 그대로」(그래픽노블·스캔한 책): 쪽마다 그림 한 장. only를 주면 앞에서 그만큼만 */
async function pdfPages(f, onProgress, only){
  const pdf = await openPdf(f), out = [];
  try{
    const n = only || pdf.numPages;
    for(let i = 1; i <= n; i++){ const page = await pdf.getPage(i); out.push((await pdfShot(page, null, 1800, .85))[0]); page.cleanup(); if(onProgress) onProgress(i, n); }
  }finally{ pdfFree(pdf); }
  return out;
}
const CH_NO = /^(제?\s*\d+\s*[장부막편화권]?|(chapter|part|book)\s+[\w-]+|[ivxlc]+|프롤로그|에필로그)[.:]?$/i;   // 장 번호만 있는 제목 줄
/* rich: 굵게·기울임, 가운데·오른쪽 줄, 그림도 살리고, 장 이름 머리글·들여 넣은 덩어리(편지·인용)·두 줄 제목을 가려 읽는다.
   번역 모드는 새로 여는 책에만 쓴다 — 번역 책 번호가 문단 글에서 나와, 문단 나눔이 바뀌면 옮기던 책이 끊긴다. 그래서 rich가 아닌 쪽의 나눔은 손대지 않는다.
   rich.pages: 쪽이 거의 다 그림인 책이면 pdf_pages로 알린다
   lay(원본 모양으로 내기, origin.js): 빈 객체를 주면 쪽 크기·그림·뺀 머리글(lay.pages)·본문 크기(lay.body)와 문단마다 원본의 줄(p.ln)을 담아 준다.
   문단을 나누는 방식은 lay가 있든 없든 같다 */
async function pdfBook(f, onProgress, rich, lay){
  const {lib, at} = await loadPdfLib();
  let pdf;
  try{ pdf = await lib.getDocument({data: new Uint8Array(await f.arrayBuffer()), cMapUrl: at('cmaps/'), cMapPacked: true, standardFontDataUrl: at('standard_fonts/'), wasmUrl: at('wasm/')}).promise; }
  catch(e){ throw new Error(e && e.name === 'PasswordException' ? 'pdf_password' : 'pdf_bad'); }
  let title = '', pages = [], drawn = 0;
  try{
    try{ const md = await pdf.getMetadata(); title = String((md && md.info && md.info.Title) || '').trim(); }catch(e){}
    for(let i = 1; i <= pdf.numPages; i++){
      const page = await pdf.getPage(i), info = lay && {w: page.view[2] - page.view[0], h: page.view[3] - page.view[1], x: page.view[0], y: page.view[1], pics: [], cut: []};
      if(lay) (lay.pages || (lay.pages = [])).push(info);
      if(rich || lay){
        const ops = await page.getOperatorList(), tc = await page.getTextContent(), memo = new Map();
        const flagOf = it => {
          if(!memo.has(it.fontName)){
            let v = 0; try{ const o = page.commonObjs.get(it.fontName), nm = (o && o.name) || ''; v = (o && (o.bold || o.black) || /bold|black|heavy/i.test(nm) ? 1 : 0) | (o && o.italic || /ital|obliq/i.test(nm) ? 2 : 0); }catch(e){}
            memo.set(it.fontName, v);
          }
          const t = it.transform; return memo.get(it.fontName) | (Math.abs(t[1]) < 0.01 && t[2] > Math.abs(t[3]) * 0.1 ? 2 : 0);
        };
        const raw = pdfLines(tc.items, flagOf), ls = [];
        if(!rich) ls.push(...raw.sort((a, b) => b.y - a.y || a.x - b.x));
        else for(const l of raw.sort((a, b) => Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.3 ? a.x - b.x : b.y - a.y)){   // 글꼴이 바뀌며 한 줄이 토막 났으면 다시 잇는다
          const o = ls[ls.length - 1], gap = o ? l.x - o.end : 0;
          if(o && Math.abs(o.y - l.y) < Math.min(o.size, l.size) * 0.3 && gap > -o.size * 0.5 && gap < o.size * 2){
            const sp = o.sp || gap > o.size * 0.2;
            o.size = (o.size * o.text.length + l.size * l.text.length) / (o.text.length + l.text.length);
            o.text += (sp ? ' ' : '') + l.text; o.fl.push(...(sp ? [l.fl[0]] : []), ...l.fl); o.end = l.end; o.sp = l.sp;
          } else ls.push(l);
        }
        let pics = pdfPics(lib, ops, page.view);
        if(pics.some(p => p.cover > 0.5)) drawn++;
        if(rich && rich.pages && i === Math.min(12, pdf.numPages) && drawn >= i * 0.7) throw new Error('pdf_pages');
        pics = pics.filter(p => ls.reduce((s, l) => s + (l.x >= p.x0 - 2 && l.end <= p.x1 + 2 && l.y >= p.y0 && l.y <= p.y1 ? l.text.length : 0), 0) < 60);   // 글 뒤에 깔린 바탕 그림은 뺀다
        if(pics.length && (lay || rich.pics)){
          const im = await pdfShot(page, pics, 1400, .88);
          if(lay){ info.pics = pics.map((p, k) => Object.assign({im: im[k]}, p)); if(i === 1 && pics.some(p => p.cover > 0.5)) lay.cover = (await pdfShot(page, null, 1600, .9))[0]; }
          if(rich && rich.pics) im.forEach((x, k) => ls.push({pic: x, y: pics[k].y1, y0: pics[k].y0}));
        }
        pages.push(ls);
      } else pages.push(pdfLines((await page.getTextContent()).items).sort((a, b) => b.y - a.y || a.x - b.x));
      page.cleanup();
      if(onProgress) onProgress(i, pdf.numPages);
    }
  }finally{ pdfFree(pdf); }
  const picsAt = pages.map(ls => ls.filter(l => l.pic));   // 그림은 글 줄 셈에서 빼 두었다가 문단을 세울 때 제자리에
  pages = pages.map(ls => ls.filter(l => !l.pic));
  const chars = pages.reduce((s, ls) => s + ls.reduce((t, l) => t + l.text.length, 0), 0);
  if(chars < Math.max(20, pages.length * 15)) throw new Error('pdf_scan');
  // 머리글·꼬리글: 쪽의 맨 위·맨 아래 두 줄 가운데 여러 쪽에 되풀이되는 것(숫자는 빼고 견줌)과 쪽 번호만 있는 줄
  const key = l => l.text.replace(/\d+/g, '#').replace(/\s+/g, '');
  const edge = ls => new Set([0, 1, ls.length - 2, ls.length - 1].filter(k => k >= 0 && k < ls.length));
  const cnt = new Map();
  pages.forEach(ls => { const seen = new Set(); for(const k of edge(ls)){ const kk = key(ls[k]); if(!seen.has(kk)){ seen.add(kk); cnt.set(kk, (cnt.get(kk) || 0) + 1); } } });
  const rep = Math.max(2, Math.ceil(pages.length * 0.3));
  // rich: 장마다 바뀌는 머리글은 되풀이 횟수로 못 가린다. 여러 쪽의 같은 높이에, 본문과 떨어져(위쪽은 작은 글자여도) 홀로 놓인 맨 위·맨 아래 줄을 머리글로 본다.
  // 본문보다 훨씬 큰 줄(책 제목·장 번호)은 되풀이되는 글이나 숫자여도 빼지 않는다
  const hdr = new Set(); let body0 = 0;
  if(rich){
    const fl = [].concat(...pages), gs = []; body0 = median(fl.filter(l => l.text.length > 8).map(l => l.size)) || 10;
    for(const ls of pages) for(let k = 1; k < ls.length; k++){ const d = ls[k - 1].y - ls[k].y; if(d > body0 * 0.8 && d < body0 * 4) gs.push(d); }
    const g0 = median(gs) || body0 * 1.6;
    for(const low of [false, true]){
      const hit = [];
      for(const ls of pages){
        if(ls.length < 2) continue;
        const y = Math[low ? 'min' : 'max'](...ls.map(l => l.y)), on = ls.filter(l => Math.abs(l.y - y) < 1.5), rest = ls.filter(l => Math.abs(l.y - y) >= 1.5); if(!rest.length) continue;
        const d = low ? Math.min(...rest.map(l => l.y)) - y : y - Math.max(...rest.map(l => l.y));
        if(on.every(l => l.size <= body0 * 1.15 && l.text.length <= 60) && (d > g0 * 1.3 || !low && on.every(l => l.size < body0 * 0.92))) hit.push({y, on});
      }
      for(const h of hit) if(hit.filter(k => Math.abs(k.y - h.y) < 1.5).length >= Math.max(3, pages.length * 0.2)) h.on.forEach(l => hdr.add(l));
    }
  }
  pages = pages.map((ls, pi) => { const e = edge(ls); return ls.filter((l, k) => { const cut = hdr.has(l) || e.has(k) && !(rich && l.size > body0 * 1.3) && (PAGE_NO.test(l.text) || (pages.length >= 2 && cnt.get(key(l)) >= rep)); if(cut && lay) lay.pages[pi].cut.push(l); return !cut; }); });
  const all = [].concat(...pages);
  if(!all.length) throw new Error('pdf_scan');
  const body = median(all.filter(l => l.text.length > 8).map(l => Math.round(l.size * 10) / 10)) || median(all.map(l => l.size)) || 10;
  if(lay) lay.body = body;
  // 한글 줄 끝이 어절에서 끊겼나: 줄 끝 글자가 낱말 끝에 흔한 글자인 비율
  let hk = 0, hEnd = 0;
  for(const l of all){ const c = l.text.slice(-1); if(HANGUL.test(c) && !l.sp){ hk++; if(WORD_END.has(c)) hEnd++; } }
  const tight = hk >= 20 && hEnd / hk < 0.5;
  // rich: 글자에서 끊긴 문서의 줄 끝은, 이 책 안(줄 가운데)에서 붙은 꼴과 따로 쓰인 꼴 가운데 어느 쪽이 나오는지 보고 정한다
  const lex = new Map(), bare = t => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if(rich && tight) for(const l of all) for(const t of l.text.split(' ').slice(1, -1).map(bare)) if(t) lex.set(t, (lex.get(t) || 0) + 1);
  const join = (s, l) => {
    if(!s) return l.text;
    if(rich && tight && !l.prevSp && HANGUL.test(s.slice(-1)) && HANGUL.test(l.text[0])){
      const a = bare(s.slice(s.lastIndexOf(' ') + 1)), b = bare(l.text.split(' ')[0]), one = lex.get(a + b) || 0, two = Math.min(lex.get(a) || 0, lex.get(b) || 0);
      if(one || two) return s + (one >= two ? '' : ' ') + l.text;
    }
    if(/[A-Za-z]-$/.test(s) && /^[a-z]/.test(l.text)) return s.slice(0, -1) + l.text;
    if(tight && HANGUL.test(s.slice(-1)) && /^[\uAC00-\uD7A3]/.test(l.text) && !l.prevSp && (!SURE_END.has(s.slice(-1)) || rich && /^[는은을를](?![\uAC00-\uD7A3])/.test(l.text))) return s + l.text;   // 줄 첫머리의 외톨이 조사는 앞말에 붙인다
    return s + ' ' + l.text;
  };
  if(lay) lay.join = (s, t) => join(s, {text: t});   // 자동편집이 각주에서 끊긴 문단을 이을 때
  const count = [0, 0, 0, 0]; if(rich) for(const l of all) for(const v of l.fl) count[v]++;
  const base = count.indexOf(Math.max(...count));   // 본문 글꼴 이름이 원래 굵은 책이면 본문을 굵게 만들지 않는다
  const runsOf = c => {
    if(!c.fl) return [{t: c.text, b: false, i: false}];
    const rs = []; let last = -1;
    for(let k = 0; k < c.text.length; k++){ const v = (c.fl[k] || 0) & ~base; if(v !== last && !(rs.length && /\s/.test(c.text[k]))){ rs.push({t: '', b: !!(v & 1), i: !!(v & 2)}); last = v; } rs[rs.length - 1].t += c.text[k]; }
    return rs;
  };
  const paras = []; let cur = null, prev = null, late = [];
  const flushPics = () => { for(const im of late) paras.push({runs: [], chap: false, sep: false, img: im}); late = []; };
  const close = () => { if(cur && cur.text) paras.push(Object.assign({runs: runsOf(cur), chap: false, sep: false}, cur.al ? {al: cur.al} : {}, lay ? {ln: cur.ln} : {})); cur = null; flushPics(); };
  const whole = () => !cur || /[.?!。…⋯”"’'」』)\]]\s*$/.test(cur.text);   // 문장이 끝난 자리인가
  // 쪽마다: 본문의 왼쪽·오른쪽 끝과 줄 간격
  const pm = pages.map((ls, pi) => {
    const bl = ls.filter(l => Math.abs(l.size - body) < body * 0.15);
    const xs = new Map(); for(const l of bl){ const k = Math.round(l.x); xs.set(k, (xs.get(k) || 0) + 1); }
    const left = xs.size ? +[...xs.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0] : (ls[0] ? ls[0].x : 0);
    const ends = bl.map(l => l.end).sort((a, b) => a - b), right = ends.length ? ends[Math.floor(ends.length * 0.9)] : 0;
    const gaps = []; for(let k = 1; k < bl.length; k++){ const d = bl[k - 1].y - bl[k].y; if(d > 0 && d < body * 4) gaps.push(d); }
    return {left, right, gap: median(gaps) || body * 1.6};
  });
  // rich: 쪽 전체가 들여 넣은 글(긴 편지 등)이면 그 쪽의 왼쪽 끝이 어긋나므로, 홀수·짝수 쪽의 가운데값에서 크게 벗어난 쪽은 가운데값을 쓴다
  if(rich) for(const odd of [0, 1]){ const g = pm.filter((m, i) => i % 2 === odd && pages[i].length >= 5), ml = median(g.map(m => m.left)), mr = median(g.map(m => m.right)); if(g.length >= 3) pm.forEach((m, i) => { if(i % 2 === odd && m.left > ml + body * 0.9) m.left = ml; if(i % 2 === odd && (m.right < mr - body * 1.2 || !m.right)) m.right = mr; }); }
  pages.forEach((ls, pi) => {
    const {left, right, gap} = pm[pi];
    // rich: 양쪽(또는 왼쪽)을 들여 넣은 덩어리는 그 안의 왼쪽·오른쪽 끝을 기준으로 줄을 잇는다
    if(rich) for(let a = 0; a < ls.length;){
      const inn = l => l.x > left + body * 0.9 && l.size <= body * 1.15; if(!inn(ls[a])){ a++; continue; }
      let z = a; while(z + 1 < ls.length && inn(ls[z + 1]) && ls[z].y - ls[z + 1].y < gap * 1.6) z++;
      const g = ls.slice(a, z + 1), gl = Math.min(...g.map(l => l.x)), gr = Math.max(...g.map(l => l.end)), wide = l => l.end - l.x > (gr - gl) * 0.6, at = g.filter(l => Math.abs(l.x - gl) < body * 0.3).length;
      const ok = g.length >= 3 ? at >= 2 && g.filter(l => Math.abs(l.end - gr) < body * 0.8 && wide(l)).length >= 2 : g.length === 2 && at === 2 && gr - gl > (right - left) * 0.55 && g[0].end > g[1].end + body * 1.5;
      if(ok && (gr < right - body * 1.2 || gl > left + body * 2.4)) for(const l of g){ l.L = gl; l.R = gr; }
      a = z + 1;
    }
  });
  // 덩어리가 쪽을 넘어가면 다음 쪽 첫머리·앞 쪽 끄트머리의 몇 줄도 같은 덩어리로
  if(rich) for(const fwd of [true, false]) for(let k = 1; k < pages.length; k++){
    const pi = fwd ? k : pages.length - 1 - k, from = pages[fwd ? pi - 1 : pi + 1], e = from[fwd ? from.length - 1 : 0]; if(!e || e.L == null) continue;
    const q = pm[fwd ? pi - 1 : pi + 1], dl = e.L - q.left, dr = q.right - e.R, m = pm[pi], ls = fwd ? pages[pi] : pages[pi].slice().reverse();
    for(const l of ls){ if(l.L != null || l.x < m.left + dl - body * 0.3 || l.end > m.right - dr + body * 0.8 || l.size > body * 1.15) break; l.L = m.left + dl; l.R = m.right - dr; }
  }
  pages.forEach((ls, pi) => {
    const {left, right, gap} = pm[pi], wait = picsAt[pi].slice().sort((a, b) => b.y - a.y);
    const picsTo = y => { let hit = false; while(wait.length && wait[0].y > y){ late.push(wait.shift().pic); hit = true; } if(hit && whole()) close(); return hit; };   // 문장 중간에 낀 그림은 그 문단 뒤로
    for(const l of ls){
      const pic = picsTo(l.y), cl = l.L == null ? left : l.L, cr = l.R == null ? right : l.R;
      const mid = (l.x + l.end) / 2, al = rich && cr > cl && l.x > cl + body * 3 && (l.end < cr - body * 3 && Math.abs(mid - (cl + cr) / 2) < body * 0.8 ? 'c' : Math.abs(l.end - cr) < body * 0.6 && l.x > cl + (cr - cl) * 0.4 ? 'r' : '');
      if(isSep(l.text)){ close(); paras.push({runs: [{t: '* * *', b: false, i: false}], chap: false, sep: true, ...(lay ? {ln: [{l, pi}]} : {})}); prev = null; continue; }
      if(l.size > body * 1.15 && l.text.length <= 80){   // 본문보다 15% 넘게 큰 짧은 줄: 장 제목(두 줄이면 하나로)
        const last = paras[paras.length - 1];
        if(!cur && last && last.chap && prev && prev.big && prev.pi === pi && prev.y - l.y < l.size * 2.2 && !(rich && (Math.abs(prev.size - l.size) > l.size * 0.1 || CH_NO.test(paraText(last).trim())))) { last.runs[0].t += ' ' + l.text; if(lay) last.ln.push({l, pi}); }
        else { close(); paras.push({runs: [{t: l.text, b: false, i: false}], chap: true, sep: false, ...(lay ? {ln: [{l, pi}]} : {})}); }
        prev = Object.assign({}, l, {pi, big: true, right}); continue;
      }
      let start = !cur;
      if(cur && prev){
        if(prev.pi === pi && prev.y - l.y > gap * 1.5 && !pic) start = true;                                   // 줄 간격이 벌어짐
        if(l.x > cl + body * 0.6 && l.x < cl + body * 8) start = true;                              // 들여 쓴 줄
        if(prev.right && prev.end < prev.right - body * 2.5) start = true;                              // 앞줄이 짧게 끝남
        if(prev.big) start = true;
        if(prev.pi === pi && prev.L !== l.L) start = true;                                              // 들여 넣은 덩어리의 앞뒤
        if(al || cur.al) start = true;                                                                  // 가운데·오른쪽 줄은 한 줄이 한 문단
      }
      if(start){ close(); cur = {text: '', al: al || ''}; if(rich) cur.fl = []; if(lay) cur.ln = []; }
      if(lay) cur.ln.push({l, pi});
      const was = cur.text; cur.text = join(was, Object.assign({}, l, {prevSp: prev && prev.sp}));
      if(rich){ const n = cur.text.length - l.text.length; cur.fl = cur.fl.slice(0, n); while(cur.fl.length < n) cur.fl.push(l.fl[0] || 0); cur.fl.push(...l.fl); }
      prev = Object.assign({}, l, {pi, big: false, right: cr});
    }
    picsTo(-Infinity);
  });
  close();
  if(!paras.length) throw new Error('pdf_scan');
  if(/^(about:|untitled|microsoft word|무제|제목 없음|문서\s*\d*$)|\.(hwpx?|docx?|indd|pdf|qxp)$/i.test(title)) title = '';   // 만든 프로그램이 남긴 이름
  return {title: title || stemOf(f.name), author: '', lang: '', paras, pageN: pages.length};
}

/* EPUB·PDF → 편집할 수 있는 원고. 자동편집(autoedit.js)을 거쳐 장 제목과 문단만 남긴다. 뺀 글은 원고 기록의 cut에 두어 되살릴 수 있다 */
/* quiet: 편집 모드가 다른 파일과 함께 불러올 때. 알림을 띄우지 않고 못 읽은 파일은 quiet.bad에 넣는다 */
async function epubsToMs(fs, from, quiet){
  W.closePops(); toast('글을 읽는 중…', 60000);
  const made = [], bad = [], A = window.__auto;
  for(const f of fs){
    try{
      const isPdf = (await sniff(f)) === 'pdf', {bk, auto} = await bookText(f, isPdf), r = auto.build(), paras = r.paras;
      if(!paras.some(p => paraText(p).trim())) throw new Error('empty');
      const cut = r.cuts.slice(0, 1500).map(c => ({w: c.w, t: c.t, p: c.p, n: c.n, ...(c.h ? {h: 1} : {})}));
      await W.newMs(bk.title, W.parasToHtml(paras), '', cut.length ? {cut} : null);
      made.push({title: bk.title, chaps: paras.filter(p => p.chap).length, chars: charsOf(paras), pdf: isPdf, cut});
    }catch(e){ bad.push(f.name + ': ' + errText(e)); }
  }
  $('#toast').hidden = true;
  if(quiet){ quiet.bad.push(...bad); return made.length; }
  if(!made.length){ toast(bad[0] || '읽을 수 있는 파일이 없습니다', 9000); return 0; }
  const m = made[0], miss = bad.length ? ' 읽지 못한 파일 ' + bad.length + '개는 뺐습니다 — ' + bad[0] : '';
  if(made.length > 1){ W.notice(made.length + '개를 원고로 열었습니다. 원고 목록에 있습니다.' + miss); return made.length; }
  W.notice('「' + m.title + '」을(를) 원고로 열었습니다 · ' + (m.chaps ? '장 ' + m.chaps + '개 · ' : '') + m.chars.toLocaleString() + '자.' + (m.cut.length ? ' ' + A.cutBrief(m.cut) + ' ' + m.cut.length + '줄은 뺐습니다.' : '') + (m.pdf ? ' PDF에서 뽑은 글이라 문단 나눔이 원본과 조금 다를 수 있습니다.' : '') + miss,
    m.cut.length ? '뺀 글 보기' : '', () => A.openMsCut());
  return 1;
}
/* 전자책·PDF 한 권을 읽어 자동편집까지. pics: 본문 그림도(PDF), pages: 그림책이면 pdf_pages로 알린다 */
async function bookText(f, isPdf, opt){
  opt = opt || {}; const lay = {rich: true};
  const bk = isPdf ? await pdfBook(f, pdfSay('PDF에서 글을 뽑는 중…'), {pics: !!opt.pics, pages: !!opt.pages}, lay) : await epubBook(f);
  return {bk, lay, auto: window.__auto.run(bk, isPdf ? lay : null, {pics: !!opt.pics})};
}
/* ---- PDF: 쪽 모양 그대로. 보이는 쪽만 그리고, 멀어진 쪽은 지운다 ---- */
let pdfLib = null;
/* pdf.js 6에는 문서의 destroy가 없고 불러오기 작업(loadingTask)에 있다 */
const pdfFree = pdf => { try{ const t = pdf && (pdf.loadingTask || pdf); if(t && t.destroy) t.destroy(); }catch(e){} };
async function loadPdfLib(){
  if(pdfLib) return pdfLib;
  const at = p => new URL('vendor/pdfjs/' + p, document.baseURI).href;
  try{
    const lib = await import(at('pdf.min.mjs'));
    lib.GlobalWorkerOptions.workerSrc = at('pdf.worker.min.mjs');
    pdfLib = {lib, at};
  }catch(e){ throw new Error('pdf_lib'); }
  return pdfLib;
}
async function rdPdf(f, token){
  const {lib, at} = await loadPdfLib();
  let pdf;
  try{
    pdf = await lib.getDocument({data: new Uint8Array(await f.arrayBuffer()), cMapUrl: at('cmaps/'), cMapPacked: true, standardFontDataUrl: at('standard_fonts/'), wasmUrl: at('wasm/')}).promise;
  }catch(e){ throw new Error(e && e.name === 'PasswordException' ? 'pdf_password' : 'pdf_bad'); }
  if(rd.token !== token){ pdfFree(pdf); return; }
  rd.pdf = pdf;
  const n = pdf.numPages, first = await pdf.getPage(1), v1 = first.getViewport({scale: 1});
  rd.doc.textContent = ''; rd.doc.classList.add('pdf'); $('#rdSize').hidden = true;
  const boxes = [];
  for(let i = 1; i <= n; i++){
    const b = document.createElement('div'); b.className = 'pdf-page'; b.dataset.n = i;
    b.style.aspectRatio = v1.width + ' / ' + v1.height; b.style.maxWidth = Math.round(v1.width * 1.5) + 'px';
    rd.doc.appendChild(b); boxes.push(b);
  }
  const live = []; let chain = Promise.resolve();
  async function render(b){
    if(b.firstChild || rd.token !== token) return;
    const page = await pdf.getPage(+b.dataset.n); if(rd.token !== token || b.firstChild) return;
    const v = page.getViewport({scale: 1});
    b.style.aspectRatio = v.width + ' / ' + v.height;
    rdFitBox(b);
    const scale = Math.min(3, (b.clientWidth || 600) / v.width * Math.min(2, window.devicePixelRatio || 1));
    const vp = page.getViewport({scale}), cv = document.createElement('canvas');
    cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    b.appendChild(cv);
    try{ await page.render({canvasContext: cv.getContext('2d'), viewport: vp, canvas: cv}).promise; }catch(e){}
    live.push(b);
    while(live.length > 10){   // 가장 멀리 있는 쪽부터 지운다
      const here = +b.dataset.n; let far = 0;
      for(let k = 1; k < live.length; k++) if(Math.abs(+live[k].dataset.n - here) > Math.abs(+live[far].dataset.n - here)) far = k;
      const x = live.splice(far, 1)[0]; if(x === b) break;
      const c = x.firstChild; if(c){ c.width = 0; c.remove(); }
    }
  }
  rd.obs = new IntersectionObserver(es => { for(const e of es) if(e.isIntersecting){ const b = e.target; chain = chain.then(() => render(b)); } }, {root: rd.scroll, rootMargin: '100% 100%'});
  boxes.forEach(b => rd.obs.observe(b));
}
async function readFile(f, shown, opt){
  opt = opt || {};
  const token = rdOpen(shown || f.name);
  let kind = '', title = stemOf(shown || f.name);
  try{
    const k = await sniff(f), ext = extOf(f.name);
    if(k === 'pdf'){ kind = 'pdf'; await rdPdf(f, token); }
    else if(k === 'zip' && (ext === 'epub' || await isEpub(f))){ kind = 'epub'; const t = await rdEpub(f, token); if(t) title = t; }
    else {
      const paras = await readTextDoc(f);
      if(rd.token !== token) return;
      if(!paras.some(p => paraText(p).trim())) throw new Error('empty');
      kind = ext && ext.length <= 5 ? ext : 'txt';
      rdText(paras);
    }
  }catch(e){
    if(rd.token !== token) return;
    rd.doc.innerHTML = '<p class="rd-wait"></p>'; rd.doc.firstChild.textContent = errText(e);
    return;
  }
  if(rd.token !== token) return;
  rdLayout(); rdShow(0, false);
  await rdRemember(f, token, {id: opt.libId, title, kind});
}
/* 번역해 쌓은 원고를 쪽 넘기며 읽기(translate.js). pos: 읽던 자리 {a 문단 번호, f}, onPos: 자리가 바뀔 때 부른다. 번역 화면 위에 뜬다 */
function readParas(name, paras, pos, onPos){
  rdOpen(name); rd.el.classList.add('over'); rdText(paras); rdLayout();
  if(!(pos && rdGoPos(pos))) rdShow(0, false);
  rd.onPos = onPos;
}
async function isEpub(f){
  try{ const z = await Hangul.unzip(await f.arrayBuffer()); const m = await z.text('mimetype'); return !!m && m.trim() === 'application/epub+zip'; }catch(e){ return false; }
}
$('#readIn').onchange = () => { const f = $('#readIn').files[0]; $('#readIn').value = ''; if(f) readFile(f); };
for(const id of ['readBtn', 'cvBtn', 'epAddDev', 'ttsAddDev']) $('#' + id).addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); $('#' + $('#' + id).getAttribute('for')).click(); } });

/* ================= 표지 그리기 (1200×1600) =================
   밝은 종이색 바탕 + 먹색 큰 덩어리(겹친 능선과 달). 제목은 세로쓰기, 작가 이름은 붉은 낙관.
   16단계 흑백 전자잉크에서도 명암만으로 읽히게 한다. 모양은 제목·작가 이름·seed로 정해진다. */
const PAPER = '#EEEAE1';
function rng(str){
  let h = 1779033703 ^ str.length;
  for(let i = 0; i < str.length; i++){ h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  let a = h >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const SERIF = '"Noto Serif KR","KoPub Batang",serif';
async function coverFonts(text){   // 제목 글꼴
  if(!document.fonts || !document.fonts.load) return;
  const wait = Promise.all([document.fonts.load('700 100px "Noto Serif KR"', text || '가'), document.fonts.load('400 100px "Noto Serif KR"', text || '가'), document.fonts.load('400 100px "KoPub Batang"', text || '가')]).catch(() => {});
  await Promise.race([wait, new Promise(r => setTimeout(r, 3500))]);
}
/* 표지: 무작위 색 바탕에 제목과 프로필 그림(있으면)만. 색은 seed로 정해지고(「다른 색」이 seed를 바꾼다),
   글자와 바탕의 밝기 대비는 7:1 이상 — 흑백 전자잉크(크레마샤인)에서 회색으로 보여도 글자가 또렷하다 */
function hsl2rgb(h, s, l){
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map(x => Math.round(x * 255));
}
const lum = c => { const v = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgbCss = c => 'rgb(' + c.join(',') + ')';
function coverColors(seed){
  const R = rng('cover/' + seed);
  for(let k = 0; k < 60; k++){
    const h = R() * 360, dark = R() < 0.5, th = R() < 0.55 ? h : (h + 100 + R() * 160) % 360;
    const bg = dark ? hsl2rgb(h, 35 + R() * 55, 10 + R() * 22) : hsl2rgb(h, 45 + R() * 50, 58 + R() * 30);
    const fg = dark ? hsl2rgb(th, 30 + R() * 65, 80 + R() * 17) : hsl2rgb(th, 30 + R() * 60, 5 + R() * 15);
    if(contrast(bg, fg) >= 7) return {bg, fg};
  }
  return {bg: [28, 27, 25], fg: [238, 234, 225]};
}
/* 줄 나누기: 띄어쓰기에서 먼저 끊고, 한 낱말이 너무 길면 글자에서 끊는다 */
function wrapLines(c, text, maxW){
  const lines = []; let cur = '', broke = false;
  for(const w of text.split(/\s+/).filter(Boolean)){
    const t = cur ? cur + ' ' + w : w;
    if(c.measureText(t).width <= maxW){ cur = t; continue; }
    if(cur) lines.push(cur);
    if(c.measureText(w).width <= maxW){ cur = w; continue; }
    cur = ''; broke = true;
    for(const ch of w){ if(c.measureText(cur + ch).width > maxW && cur){ lines.push(cur); cur = ch; } else cur += ch; }
  }
  if(cur) lines.push(cur);
  lines.broke = broke;
  return lines;
}
function drawCover(cv, title, mark, seed){
  const Wd = 1200, Hg = 1600, c = cv.getContext('2d'), {bg, fg} = coverColors(seed || 0), maxW = 920;
  cv.width = Wd; cv.height = Hg;
  c.fillStyle = rgbCss(bg); c.fillRect(0, 0, Wd, Hg);
  c.fillStyle = rgbCss(fg); c.textAlign = 'center'; c.textBaseline = 'middle';
  const sp = px => { if('letterSpacing' in c) c.letterSpacing = px + 'px'; };
  // 제목: 낱말을 끊지 않고 네 줄 안에 들어가는 가장 큰 크기. 그래도 안 되는 아주 긴 낱말만 글자에서 끊는다
  const t = String(title || '').trim();
  if(t){
    const at = z => { c.font = '700 ' + z + 'px ' + SERIF; sp(Math.round(z * 0.04)); return wrapLines(c, t, maxW); };
    let size = 168, lines;
    for(; size >= 56; size -= 6){ lines = at(size); if(!lines.broke && lines.length <= 4) break; }
    if(size < 56){ for(size = 168; size > 56; size -= 6){ lines = at(size); if(lines.length <= 4) break; } }
    lines = at(size).slice(0, 5);
    const lh = size * 1.32, y0 = 660 - (lines.length - 1) * lh / 2;
    lines.forEach((l, i) => c.fillText(l, Wd / 2, y0 + i * lh));
  }
  sp(0);
  // 프로필 그림: 아래쪽 가운데에 동그랗게, 글자색 테두리
  if(mark){
    const r = 135, cx = Wd / 2, cy = 1300;
    c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.closePath(); c.clip();
    c.drawImage(mark, cx - r, cy - r, r * 2, r * 2); c.restore();
    c.beginPath(); c.arc(cx, cy, r + 4, 0, Math.PI * 2); c.lineWidth = 8; c.strokeStyle = rgbCss(fg); c.stroke();
  }
}
/* 프로필 그림: 고르면 이 기기(wongo-cover-mark)와 드라이브 LWRITE 폴더에 둔다(지인도 이 앱을 쓰므로 앱 안에는 넣지 않는다.
   드라이브는 사람마다 자기 것이라 각자 자기 그림, 내 기기들끼리는 같은 그림). 정사각으로 잘라(세로 그림은 얼굴이 있을 위쪽에 맞춰) 480px로 줄여 둔다.
   cover-mark-rev: 마지막으로 맞춘 드라이브 파일 판, cover-mark-dirty: 'put'(올릴 것) | 'del'(지울 것) */
let markImg;   // undefined: 아직 안 읽음, null: 없음
function loadMark(){
  if(markImg !== undefined) return Promise.resolve(markImg);
  const u = lsGet('cover-mark');
  if(!u){ markImg = null; return Promise.resolve(null); }
  return new Promise(res => { const im = new Image(); im.onload = () => { markImg = im; res(im); }; im.onerror = () => { markImg = null; res(null); }; im.src = u; });
}
function setMark(im){
  lsSet('cover-mark-dirty', im ? 'put' : 'del');
  if(!im){ lsSet('cover-mark', null); markImg = null; markSync(true); return; }
  const side = Math.min(im.width, im.height), x = (im.width - side) / 2, y = im.height > im.width ? (im.height - side) * 0.25 : (im.height - side) / 2;
  const cv = document.createElement('canvas'); cv.width = cv.height = 480;
  cv.getContext('2d').drawImage(im, x, y, side, side, 0, 0, 480, 480);
  const u = cv.toDataURL('image/jpeg', 0.9); lsSet('cover-mark', u);
  const m = new Image(); m.src = u; markImg = m;
  markSync(true);
}
const toDataUrl = b => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(b); });
let markSyncP = null, markSyncAt = 0;
function markSync(force){
  const P = W.Drive && W.Drive.profile;
  if(!P || !P.ready()) return Promise.resolve(false);
  if(markSyncP) return force ? markSyncP.then(() => markSync(true)) : markSyncP;
  if(!force && Date.now() - markSyncAt < 10 * 60000) return Promise.resolve(false);
  markSyncP = (async () => {
    let changed = false;
    try{
      const dirty = lsGet('cover-mark-dirty'), local = lsGet('cover-mark');
      if(dirty === 'del'){ await P.del(); lsSet('cover-mark-rev', null); lsSet('cover-mark-dirty', null); }
      else if(local && (dirty === 'put' || !lsGet('cover-mark-rev'))){   // 고른 그림, 또는 이 기능 전에 이 기기에서 고른 그림
        const r = await P.put(await (await fetch(local)).blob());
        lsSet('cover-mark-rev', String((r && r.version) || '')); lsSet('cover-mark-dirty', null);
      } else {
        const f = await P.get(), rev = lsGet('cover-mark-rev');
        if(!f){ if(rev){ lsSet('cover-mark', null); lsSet('cover-mark-rev', null); changed = true; } }   // 다른 기기에서 뺐다
        else if(String(f.version) !== rev){ lsSet('cover-mark', await toDataUrl(await P.media(f.id))); lsSet('cover-mark-rev', String(f.version)); changed = true; }
      }
      markSyncAt = Date.now();
    }catch(e){}
    markSyncP = null;
    if(changed){ markImg = undefined; if(job){ renderMark(); preview(); } }
    return changed;
  })();
  return markSyncP;
}
document.addEventListener('wongo:synced', () => markSync(false));   // 받아 두면 인터넷이 없을 때도 표지에 들어간다
function drawImageCover(cv, img, fit){   // fit: 자르지 않고 다 보이게(책의 첫 쪽)
  cv.width = 1200; cv.height = 1600; const c = cv.getContext('2d');
  c.fillStyle = PAPER; c.fillRect(0, 0, 1200, 1600);
  const k = Math[fit ? 'min' : 'max'](1200 / img.width, 1600 / img.height), w = img.width * k, h = img.height * k;
  c.drawImage(img, (1200 - w) / 2, (1600 - h) / 2, w, h);
}
const toJpeg = cv => new Promise((res, rej) => cv.toBlob(async b => b ? res(new Uint8Array(await b.arrayBuffer())) : rej(new Error('cover')), 'image/jpeg', .92));

/* ================= EPUB 조판 (크레마샤인용) =================
   - 본문 <p>: 들여쓰기 1em, 문단 사이 0, 행간 1.75, 양쪽 정렬. 글꼴 지정 없음, word-break: keep-all 없음
   - 장면 구분 줄: <div class="sep"> 안에 display:table 상자로 가운데, 위아래는 실제 빈 줄(크레마가 여백 CSS를 지운다)
   - 작가 이름도 같은 방식. 제목 h1은 인라인 text-align:center
   - EPUB 3 + NCX, 표지는 SVG 래퍼, mimetype은 무압축 첫 항목 */
const NBSP = ' ';
const BLANK = '<div class="blank" style="margin:0;text-indent:0;">' + NBSP + '</div>';
const E_CSS = '@charset "UTF-8";\nhtml, body { margin: 0; padding: 0; }\nbody { line-height: 1.75; text-align: justify; overflow-wrap: break-word; -epub-line-break: strict; line-break: strict; }\np { margin: 0; text-indent: 1em; }\ndiv.sep, div.blank { margin: 0 !important; text-indent: 0 !important; }\ndiv.sep { text-align: center !important; }\n.sep-mark { display: table; margin: 0 auto; text-indent: 0; }\n.titleblock { margin: 22% 0 3.5em; text-align: center; }\nh1 { font-size: 1.9em; font-weight: bold; letter-spacing: 0.3em; margin: 0 0 0.9em 0.3em; line-height: 1.3; }\nh2.chap { font-size: 1.25em; font-weight: bold; margin: 1.5em 0 0; text-indent: 0; text-align: left; line-height: 1.4; }\n.author { text-indent: 0 !important; text-align: center !important; margin: 0 !important; font-size: 0.95em; letter-spacing: 0.15em; }\n.author-name { display: table; margin: 0 auto; padding-left: 0.15em; }\n.cover-page { margin: 0; padding: 0; text-align: center; }\n.cover-page svg { width: 100%; height: 100%; }\n';
const BOOK_CSS = 'h2.work { font-size: 1.5em; font-weight: bold; letter-spacing: 0.15em; margin: 0; line-height: 1.4; text-align: center; text-indent: 0; }\nh3.chap { font-size: 1.15em; font-weight: bold; margin: 1.5em 0 0; text-indent: 0; text-align: left; line-height: 1.4; }\np.toc-item { text-indent: 0; margin: 0; line-height: 2; }\n';   // 여러 편을 한 권으로 묶을 때만 더한다
const head = t => '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ko" lang="ko">\n<head>\n<meta charset="UTF-8"/>\n<title>' + esc(t) + '</title>\n<link rel="stylesheet" type="text/css" href="style.css"/>\n</head>\n';
function paraHtml(p){
  if(p.gap) return BLANK;   // 자동편집이 본 원본의 빈 줄(장면이 바뀌는 자리)
  if(p.img) return '<div class="fig" style="text-align:center;text-indent:0;margin:1em 0;"><img src="images/' + p.img.name + '" alt="" style="max-width:100%;"/></div>';
  const t = paraText(p);
  if(isSep(t)){
    return [BLANK, '<div class="sep" style="text-align:center;text-indent:0;margin:0;"><span class="sep-mark" style="display:table;margin:0 auto;">' + esc(t.trim()).replace(/ /g, NBSP) + '</span></div>', BLANK].join('\n');
  }
  return '<p' + (p.al ? ' style="text-align:' + (p.al === 'c' ? 'center' : 'right') + ';text-indent:0;"' : '') + '>' + p.runs.map(r => { let s = esc(r.t); if(r.i) s = '<i>' + s + '</i>'; if(r.b) s = '<b>' + s + '</b>'; return s; }).join('') + '</p>';
}
async function bookId(title, author){
  try{
    const h = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode('lightning-write/' + title + '/' + author)));
    h[6] = h[6] & 0x0f | 0x50; h[8] = h[8] & 0x3f | 0x80;
    const x = [...h.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
    return 'urn:uuid:' + x.slice(0, 8) + '-' + x.slice(8, 12) + '-' + x.slice(12, 16) + '-' + x.slice(16, 20) + '-' + x.slice(20);
  }catch(e){ return 'urn:uuid:' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(16)); }
}
/* paras: 문단 모델(빈 문단은 뺀다). 장 제목(chap)이 있으면 장마다 파일을 나눈다. 잇달아 나온 제목(제1장 + 소제목)은 한 장의 제목으로 묶는다 */
function chapParts(paras){
  const parts = [{t: null, hs: null, ps: []}];
  for(const p of paras.filter(p => p.img || p.gap || paraText(p).trim())){
    const last = parts[parts.length - 1]; if(p.img || p.gap || !isChap(p)){ last.ps.push(p); continue; }
    const t = paraText(p).trim(); if(last.hs && !last.ps.length){ last.hs.push(t); last.t += ' ' + t; } else parts.push({t, hs: [t], ps: []});
  }
  return parts;
}
const chapHead = (pt, h) => '<' + h + ' id="c" class="chap" style="text-indent:0;">' + esc(pt.hs[0]) + '</' + h + '>\n' + pt.hs.slice(1).map(t => '<p style="text-indent:0;font-size:1.1em;font-weight:bold;">' + esc(t) + '</p>\n').join('') + BLANK + '\n';
const xdoc = (t, inner) => head(t) + '<body epub:type="bodymatter">\n<section epub:type="chapter" aria-labelledby="' + inner.id + '">\n' + inner.html + '\n</section>\n</body>\n</html>\n';
const titleBlock = (T, A) => '<div class="titleblock" style="text-align:center;">\n<h1 id="t" style="text-align:center;text-indent:0;">' + T + '</h1>\n'
  + (A ? '<div class="author" style="text-align:center;text-indent:0;margin:0;"><span class="author-name" style="display:table;margin:0 auto;padding-left:0.15em;">' + A + '</span></div>\n' : '') + '</div>\n';
/* 본문 그림에 파일 이름을 붙여 모은다. 「쪽 그대로」 쪽은 표지처럼 SVG 한 장 = 한 파일(화면에 꽉 차게) */
function namePics(ims, pre){ ims.forEach((im, i) => { im.name = pre + (i + 1) + '.jpg'; }); return ims; }
const pageX = (t, im) => head(t).replace('</head>', '<meta name="viewport" content="width=' + im.w + ', height=' + im.h + '"/>\n</head>') + '<body class="cover-page">\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1"\n     width="100%" height="100%" viewBox="0 0 ' + im.w + ' ' + im.h + '" preserveAspectRatio="xMidYMid meet">\n<image width="' + im.w + '" height="' + im.h + '" xlink:href="images/' + im.name + '"/>\n</svg>\n</body>\n</html>\n';
const pageFiles = (title, ims, pre) => ims.map((im, i) => ({name: pre + (i + 1) + '.xhtml', title, xhtml: pageX(title + ' ' + (i + 1) + '쪽', im), page: true}));
async function buildPages(title, author, ims, cover){
  namePics(ims, 'p'); const files = pageFiles(title, ims, 'p');
  return packEpub(title, author, cover, files, [{title, href: files[0].name}], {body: files[0].name, imgs: ims, fixed: true});
}
async function buildEpub(title, author, paras, cover){
  const imgs = namePics(paras.filter(p => p.img).map(p => p.img), 'f');
  const parts = chapParts(paras), T = esc(title), A = esc(author);
  const files = [{name: 'text.xhtml', title, xhtml: xdoc(title, {id: 't', html: titleBlock(T, author ? A : '') + parts[0].ps.map(paraHtml).join('\n')})}];
  parts.slice(1).forEach((pt, i) => files.push({name: 'ch' + (i + 1) + '.xhtml', title: pt.t, xhtml: xdoc(pt.t, {id: 'c', html: chapHead(pt, 'h2') + pt.ps.map(paraHtml).join('\n')})}));
  return packEpub(title, author, cover, files, files.map(f => ({title: f.title, href: f.name})), {body: 'text.xhtml', imgs});
}
/* 여러 편을 한 권으로(소설집·자료집). works: [{title, paras}]
   책 제목 쪽 → 차례 쪽 → 작품마다 새 쪽(작품 제목) → 작품 안의 장은 그 아래 단계. 차례(nav·ncx)는 작품 > 장 두 단계 */
async function buildBook(title, author, works, cover){
  const T = esc(title), A = esc(author), files = [], toc = [], imgs = [];
  files.push({name: 'text.xhtml', title, xhtml: head(title) + '<body epub:type="frontmatter">\n<section epub:type="titlepage" aria-labelledby="t">\n' + titleBlock(T, author ? A : '') + '</section>\n</body>\n</html>\n'});
  const cIdx = files.push(null) - 1;   // 차례 쪽: 작품 파일 이름이 정해진 뒤에 채운다
  works.forEach((w, k) => {
    if(w.pages){   // 쪽 그대로 넣는 작품: 작품 제목 쪽 → 쪽들
      const wn = 'w' + (k + 1) + '.xhtml'; imgs.push(...namePics(w.pages, 'w' + (k + 1) + 'p'));
      files.push({name: wn, title: w.title, xhtml: xdoc(w.title, {id: 'w', html: '<div class="worktitle" style="text-align:center;text-indent:0;">\n' + BLANK + '\n<h2 id="w" class="work" style="text-align:center;text-indent:0;">' + esc(w.title) + '</h2>\n</div>'})}, ...pageFiles(w.title, w.pages, 'w' + (k + 1) + 'p'));
      toc.push({title: w.title, href: wn, kids: []}); return;
    }
    imgs.push(...namePics(w.paras.filter(p => p.img).map(p => p.img), 'w' + (k + 1) + 'f'));
    const parts = chapParts(w.paras), wn = 'w' + (k + 1) + '.xhtml', kids = [];
    files.push({name: wn, title: w.title, xhtml: xdoc(w.title, {id: 'w', html: '<div class="worktitle" style="text-align:center;text-indent:0;">\n' + BLANK + '\n<h2 id="w" class="work" style="text-align:center;text-indent:0;">' + esc(w.title) + '</h2>\n' + BLANK + '\n' + BLANK + '\n</div>\n' + parts[0].ps.map(paraHtml).join('\n')})});
    parts.slice(1).forEach((pt, i) => {
      const cn = 'w' + (k + 1) + 'c' + (i + 1) + '.xhtml';
      files.push({name: cn, title: pt.t, xhtml: xdoc(pt.t, {id: 'c', html: chapHead(pt, 'h3') + pt.ps.map(paraHtml).join('\n')})});
      kids.push({title: pt.t, href: cn});
    });
    toc.push({title: w.title, href: wn, kids});
  });
  files[cIdx] = {name: 'contents.xhtml', title: '차례', xhtml: head('차례') + '<body epub:type="frontmatter">\n<section aria-labelledby="ct">\n<h2 id="ct" class="chap" style="text-indent:0;">차례</h2>\n' + BLANK + '\n'
    + toc.map(w => '<p class="toc-item" style="text-indent:0;"><a href="' + w.href + '">' + esc(w.title) + '</a></p>').join('\n') + '\n</section>\n</body>\n</html>\n'};
  return packEpub(title, author, cover, files, toc, {body: toc[0].href, titlepage: 'text.xhtml', contents: 'contents.xhtml', css: E_CSS + BOOK_CSS, imgs});
}
/* files: 본문 파일(차례 순서 = 읽는 순서), toc: [{title, href, kids?}] */
async function packEpub(title, author, cover, files, toc, marks){
  const T = esc(title), A = esc(author), id = await bookId(title, author);
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const deep = toc.some(x => x.kids && x.kids.length);
  const fx = h => marks.fixed ? h.replace('</head>', '<meta name="viewport" content="width=1200, height=1600"/>\n</head>') : h;   // 쪽 그대로인 책은 표지·차례에도 화면 크기가 있어야 한다
  const coverX = fx(head(title)) + '<body class="cover-page" epub:type="cover">\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1"\n     width="100%" height="100%" viewBox="0 0 1200 1600" preserveAspectRatio="xMidYMid meet">\n<image width="1200" height="1600" xlink:href="images/cover.jpg"/>\n</svg>\n</body>\n</html>\n';
  const navLi = x => '<li><a href="' + x.href + '">' + esc(x.title) + '</a>' + (x.kids && x.kids.length ? '<ol>' + x.kids.map(navLi).join('') + '</ol>' : '') + '</li>';
  const nav = fx(head('차례')) + '<body>\n<nav epub:type="toc" id="toc"><h2>차례</h2><ol>' + toc.map(navLi).join('') + '</ol></nav>\n<nav epub:type="landmarks" hidden="hidden"><ol>\n<li><a epub:type="cover" href="cover.xhtml">표지</a></li>\n'
    + (marks.titlepage ? '<li><a epub:type="titlepage" href="' + marks.titlepage + '">속표지</a></li>\n' : '') + (marks.contents ? '<li><a epub:type="toc" href="' + marks.contents + '">차례</a></li>\n' : '')
    + '<li><a epub:type="bodymatter" href="' + marks.body + '">본문</a></li>\n</ol></nav>\n</body>\n</html>\n';
  let n = 1;
  const np = x => { n++; return '<navPoint id="np-' + n + '" playOrder="' + n + '"><navLabel><text>' + esc(x.title) + '</text></navLabel><content src="' + x.href + '"/>' + (x.kids && x.kids.length ? '\n' + x.kids.map(np).join('\n') + '\n' : '') + '</navPoint>'; };
  const points = toc.map(np).join('\n');
  const ncx = '<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="ko">\n<head><meta name="dtb:uid" content="' + id + '"/><meta name="dtb:depth" content="' + (deep ? 2 : 1) + '"/>\n<meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>\n<docTitle><text>' + T + '</text></docTitle><docAuthor><text>' + A + '</text></docAuthor>\n<navMap>\n<navPoint id="np-1" playOrder="1"><navLabel><text>표지</text></navLabel><content src="cover.xhtml"/></navPoint>\n'
    + points + '\n</navMap>\n</ncx>\n';
  const fid = f => f.name.replace('.xhtml', '');
  const opf = '<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="ko"' + (files.some(f => f.page) ? ' prefix="rendition: http://www.idpf.org/vocab/rendition/#"' : '') + '>\n<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n<dc:identifier id="bookid">' + id + '</dc:identifier>\n<dc:title>' + T + '</dc:title>\n'
    + (author ? '<dc:creator id="creator">' + A + '</dc:creator>\n<meta refines="#creator" property="role" scheme="marc:relators">aut</meta>\n' : '')
    + '<dc:language>ko</dc:language>\n<dc:subject>소설</dc:subject>\n<meta property="dcterms:modified">' + modified + '</meta>\n' + (marks.fixed ? '<meta property="rendition:layout">pre-paginated</meta>\n<meta property="rendition:spread">auto</meta>\n' : '') + '<meta name="cover" content="cover-image"/>\n</metadata>\n<manifest>\n<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>\n<item id="css" href="style.css" media-type="text/css"/>\n<item id="cover-image" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>\n<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml" properties="svg"/>\n'
    + files.map(f => '<item id="' + fid(f) + '" href="' + f.name + '" media-type="application/xhtml+xml"' + (f.page ? ' properties="svg"' : '') + '/>').concat((marks.imgs || []).map(im => '<item id="img-' + im.name.replace('.jpg', '') + '" href="images/' + im.name + '" media-type="image/jpeg"/>')).join('\n') + '\n</manifest>\n<spine toc="ncx"><itemref idref="cover"/>' + files.map(f => '<itemref idref="' + fid(f) + '"' + (f.page && !marks.fixed ? ' properties="rendition:layout-pre-paginated"' : '') + '/>').join('') + '<itemref idref="nav" linear="no"/></spine>\n<guide>\n<reference type="cover" title="표지" href="cover.xhtml"/>\n'
    + (marks.titlepage ? '<reference type="title-page" title="속표지" href="' + marks.titlepage + '"/>\n' : '') + (marks.contents ? '<reference type="toc" title="차례" href="' + marks.contents + '"/>\n' : '')
    + '<reference type="text" title="' + T + '" href="' + marks.body + '"/>\n</guide>\n</package>\n';
  const container = '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n</container>\n';
  const enc = new TextEncoder(), u = s => enc.encode(s);
  const blob = await Hangul.zip([
    {name: 'mimetype', data: u('application/epub+zip'), store: true},
    {name: 'META-INF/container.xml', data: u(container)}, {name: 'OEBPS/content.opf', data: u(opf)}, {name: 'OEBPS/toc.ncx', data: u(ncx)},
    {name: 'OEBPS/nav.xhtml', data: u(nav)}, {name: 'OEBPS/style.css', data: u(marks.css || E_CSS)}, {name: 'OEBPS/cover.xhtml', data: u(coverX)}
  ].concat(files.map(f => ({name: 'OEBPS/' + f.name, data: u(f.xhtml)})), [{name: 'OEBPS/images/cover.jpg', data: cover, store: true}], (marks.imgs || []).map(im => ({name: 'OEBPS/images/' + im.name, data: im.data, store: true}))));
  return new Blob([blob], {type: 'application/epub+zip'});
}

/* ================= EPUB 만들기 창 ================= */
const safeName = s => String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || '원고';
const lsGet = k => { try{ return JSON.parse(localStorage.getItem('wongo-' + k)); }catch(e){ return null; } };
const lsSet = (k, v) => { try{ localStorage.setItem('wongo-' + k, JSON.stringify(v)); }catch(e){} };
let job = null;   // {docs:[{key, stem, title?, paras, first, name, file?, mode?, auto?, cuts?, mk?}], conv(변환), book, seed, img, busy, dest, many}
/* 변환에서 「원본 모양」을 골랐나. mk는 origin.js의 maker */
const useMk = d => !!(d && d.mk && job && job.conv && d.mode === 'orig');
const firstLine = paras => { const p = paras.find(x => paraText(x).trim()); return p ? paraText(p).trim() : ''; };
const dropFirst = paras => { const i = paras.findIndex(x => paraText(x).trim()); return i < 0 ? paras : paras.slice(0, i).concat(paras.slice(i + 1)); };
const same = (a, b) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
/* 한 편: 창의 제목 칸이 그 글의 제목. 여러 편: 제목 칸은 책 제목, 작품마다 제목 칸(d.name) */
function docTitle(d){ return $('#epTitle').value.trim() || d.stem; }
const docParas = d => $('#epFirst').checked ? dropFirst(d.paras) : d.paras;
/* 작품 제목: 첫 줄이 제목처럼 보이면 첫 줄. 장 제목(「제1장」)이나 문장(마침표·따옴표로 끝남)이면 원고 제목·파일 이름 */
const workName = d => { const p = d.paras.find(x => paraText(x).trim()); return d.first && d.first.length <= 30 && !(p && isChap(p)) && !/[.?!。…⋯”"’']$/.test(d.first) ? d.first : (d.title || d.stem); };
const workParas = d => $('#epFirst').checked && d.first && same(d.first, d.name.trim() || d.stem) ? dropFirst(d.paras) : d.paras;
const charsOf = paras => paras.reduce((s, p) => s + paraText(p).replace(/\s/g, '').length, 0);
let pvT = null;
/* 「쪽 그대로」 한 편이면 책의 첫 쪽을, 변환이면 원본 표지를 표지로(「자동 표지로」를 누르면 색 표지) */
async function pageCover(){
  const d = job && job.docs.length === 1 && job.docs[0]; if(!d || job.noPage) return null;
  if(job.conv && d.mk && d.mode !== 'page'){ if(d.own === undefined) d.own = await d.mk.cover(); return d.own; }
  if(d.mode !== 'page') return null;
  if(!d.cover) try{ const [im] = await pdfPages(d.file, null, 1), u = URL.createObjectURL(new Blob([im.data], {type: 'image/jpeg'})), e = new Image(); await new Promise((ok, no) => { e.onload = ok; e.onerror = no; e.src = u; }); URL.revokeObjectURL(u); d.cover = e; }catch(e){ return null; }
  return d.cover;
}
function preview(){
  clearTimeout(pvT);
  pvT = setTimeout(async () => {
    if(!job) return;
    const full = document.createElement('canvas'), title = job.many || !job.docs.length ? $('#epTitle').value.trim() : docTitle(job.docs[0]), mark = await loadMark();
    const own = job.img || await pageCover(); if(!job) return;
    $('#epAuto').hidden = !own; $('#epAgain').hidden = !!own; $('#epCoverNote').hidden = !!own;
    if(own) drawImageCover(full, own, !job.img);
    else { await coverFonts(title); if(!job) return; drawCover(full, title, mark, job.seed); }
    const pv = $('#epCv'); pv.getContext('2d').drawImage(full, 0, 0, pv.width, pv.height);
  }, 150);
}
function setDest(d){
  if(!job) return;
  job.dest = d === 'drive' && W.Drive.enabled() ? 'drive' : 'device';
  document.querySelectorAll('[data-dest]').forEach(b => { const on = b.dataset.dest === job.dest; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  $('#epGo').textContent = (job.many ? '한 권으로 ' : 'EPUB ') + (job.dest === 'drive' ? '드라이브에 저장' : '만들기');
}
document.querySelectorAll('[data-dest]').forEach(b => { b.onclick = () => setDest(b.dataset.dest); });
/* 작품 목록(전자책·오디오북 창이 함께 씀): 여러 편이면 제목 칸·순서·빼기, 한 편이면 이름과 빼기 */
function drawWorks(ol, docs, busy, onName, onMove, onMode){
  const many = docs.length > 1; ol.innerHTML = '';
  docs.forEach((x, i) => {
    const li = document.createElement('li');
    li.innerHTML = '<div class="ep-wrow">' + (many ? '<input class="ep-in ep-wt" type="text" autocomplete="off"><button type="button" class="ghost ep-wb" data-a="up" aria-label="위로">↑</button><button type="button" class="ghost ep-wb" data-a="down" aria-label="아래로">↓</button>' : '<span class="ep-one"></span>') + '<button type="button" class="ghost ep-wb" data-a="del" aria-label="빼기">✕</button></div><small class="hint"></small>';
    if(many){
      const inp = li.querySelector('input');
      inp.value = x.name; inp.setAttribute('aria-label', (i + 1) + '번째 작품 제목');
      inp.oninput = () => { x.name = inp.value; onName(); };
      li.querySelector('[data-a="up"]').disabled = i === 0;
      li.querySelector('[data-a="down"]').disabled = i === docs.length - 1;
    } else li.querySelector('.ep-one').textContent = x.stem;
    li.querySelector('small').textContent = (many && x.stem !== x.name ? x.stem + ' · ' : '') + (x.mode === 'page' ? x.pageN + '쪽 · 쪽마다 그림 한 장' : charsOf(x.paras).toLocaleString() + '자' + (x.from ? ' · ' + x.from : ''));
    if(onMode && x.file){   // PDF: 글을 뽑아 흐르게 할지, 쪽 모양 그대로 넣을지
      const g = document.createElement('span'); g.className = 'seg ep-mode'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'PDF를 넣는 방법');
      for(const [m, t] of [['text', '글로'], ['page', '쪽 그대로']]){
        const s = document.createElement('button'), on = x.mode === m; s.type = 'button'; s.className = 'seg-b' + (on ? ' on' : ''); s.dataset.mode = m; s.textContent = t; s.setAttribute('aria-pressed', String(on));
        s.onclick = () => { if(!busy() && x.mode !== m) onMode(x, m); }; g.appendChild(s);
      }
      li.appendChild(g);
    }
    li.querySelectorAll('.ep-wb').forEach(b => b.onclick = () => {
      if(busy()) return;
      const a = b.dataset.a, j = a === 'up' ? i - 1 : i + 1;
      if(a === 'del') docs.splice(i, 1); else [docs[i], docs[j]] = [docs[j], docs[i]];
      onMove();
      const nb = ol.children[a === 'del' ? Math.min(i, docs.length - 1) : j];
      if(nb) (nb.querySelector('[data-a="' + a + '"]:not(:disabled)') || nb.querySelector('button:not(:disabled)')).focus();
    });
    ol.appendChild(li);
  });
}
/* 「원고 목록에서」 고르기: 고르면 그 원고를 작품으로 */
async function fillMsSelect(sel, onPick){
  const all = (await W.DB.all()).filter(r => !r.deleted && !r.trashed && r.chars).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  sel.innerHTML = ''; sel.add(new Option('+ 원고 목록', ''));
  for(const r of all) sel.add(new Option(r.title || '제목 없는 원고', r.id));
  sel.hidden = !all.length;
  sel.onchange = async () => { const id = sel.value; sel.value = ''; const d = id && await msDoc(id); if(d) onPick([d]); };
}
/* 원고 한 편을 작품으로(지금 열린 원고는 화면의 글 그대로). 글이 없으면 null */
async function msDoc(id){
  const c = W.cur(); let title, root;
  if(c && c.id === id){ await W.flush(); title = W.titleVal(); root = paper; }
  else { const r = await W.DB.get(id); if(!r || r.deleted) return null; title = r.title || '제목 없는 원고'; root = document.createElement('div'); root.innerHTML = r.html || ''; }
  const paras = W.paragraphs(root);
  if(!paras.some(p => paraText(p).trim())) return null;
  return {ms: id, key: id, stem: title, title, paras, first: firstLine(paras)};
}
/* 어떤 파일이든 작품으로: 한글·워드·텍스트, 그리고 글을 뽑아 EPUB·PDF. 못 읽은 파일은 알리고 뺀다 */
const PDF_FROM = 'PDF에서 뽑은 글이라 문단 나눔이 다를 수 있음';
const pdfSay = w => (i, n) => { if(n > 8 && i % 5 === 0) toast(w + ' ' + i + ' / ' + n + '쪽', 60000); };
const cutNote = cuts => cuts.length ? ' · ' + window.__auto.cutBrief(cuts) + ' ' + cuts.length + '줄 뺌' : '';
function putText(d, r){ const b = r.auto.build(); d.auto = r.auto; d.cuts = b.cuts; d.paras = b.paras; d.first = firstLine(b.paras); return d; }
/* 원본 모양: PDF에서 잰 것(그림·표지 포함) */
const lookMk = (bk, lay) => { try{ const O = window.__orig; return O.lookMaker(Object.assign(O.lookOf(bk.paras.filter(p => p.ln), lay), {cover: lay.cover})); }catch(e){ console.warn('PDF의 모양을 재지 못함', e); return null; } };
/* 「깔끔하게(글로)」·「원본 모양」·「쪽 그대로」 바꾸기. 아직 글을 뽑지 않은 PDF면 그때 뽑는다 */
async function setMode(d, m){
  if(m !== 'page' && !d.auto && d.pdf){
    try{ const r = await bookText(d.file, true, {pics: true}); putText(d, r); if(job && job.conv) d.mk = lookMk(r.bk, r.lay); d.from = PDF_FROM + cutNote(d.cuts); $('#toast').hidden = true; }
    catch(e){ toast(errText(e), 7000); return false; }
  }
  if(m === 'orig' && !d.mk){ toast('이 파일은 원본 모양을 옮기지 못합니다', 5000); return false; }
  d.mode = m; return true;
}
/* 그림책·스캔한 PDF는 쪽 그대로 */
async function pageDoc(f, stem){ const pdf = await openPdf(f), n = pdf.numPages; pdfFree(pdf); return {key: 'conv:' + stem, stem, title: stem, paras: [], first: '', file: f, pdf: true, mode: 'page', pageN: n}; }
/* 파일 하나 → 작품. pages: 「쪽 그대로」도 되는 곳(전자책), conv: 원본 모양도 되는 곳(변환) */
async function fileDoc(f, pages, conv){
  const stem = stemOf(f.name).replace(/\.docx$/i, ''), base = {key: 'conv:' + stem, stem};
  if(!(await isBookFile(f))){ const paras = await readTextDoc(f); if(!paras.some(p => paraText(p).trim())) throw new Error('empty'); return Object.assign(base, {paras, first: firstLine(paras)}); }
  const pdf = (await sniff(f)) === 'pdf'; let r;
  try{ r = await bookText(f, pdf, {pics: pages, pages}); }
  catch(e){ if(!pdf || !pages || !/^pdf_(pages|scan)$/.test(e.message)) throw e; return pageDoc(f, stem); }
  const d = putText(Object.assign(base, {title: r.bk.title}), r);
  if(!d.paras.some(p => paraText(p).trim())) throw new Error('empty');
  d.from = (pdf ? PDF_FROM : 'EPUB') + cutNote(d.cuts);
  if(pdf && pages) Object.assign(d, {file: f, pdf: true, mode: 'text', pageN: r.bk.pageN});
  if(conv) Object.assign(d, {file: f, mode: 'text', mk: pdf ? lookMk(r.bk, r.lay) : window.__orig.epubMaker(f)});
  return d;
}
async function readDocs(fs, pages){
  const docs = [], bad = [];
  toast('글을 읽는 중…', 60000);
  for(const f of fs){ try{ docs.push(await fileDoc(f, !!pages)); }catch(e){ bad.push(f.name + ': ' + errText(e)); } }
  $('#toast').hidden = true;
  if(bad.length) toast((docs.length ? '뺀 파일 ' + bad.length + '개 — ' : '') + bad[0], 9000);
  return docs;
}
/* 변환(불러오기 메뉴): 파일 하나를 바로 전자책으로. 원고 목록에는 넣지 않는다 */
async function convert(f){
  W.closePops(); toast('파일을 읽는 중…', 60000); let d;
  try{ d = await fileDoc(f, true, true); }catch(e){ toast(errText(e), 8000); return; }
  $('#toast').hidden = true; openEpub([d], true);
}
$('#cvIn').onchange = () => { const f = $('#cvIn').files[0]; $('#cvIn').value = ''; if(f) convert(f); };
const SHAPES = {text: ['깔끔하게', '장 제목과 문단만 남겨 새로 앉힙니다. 차례·판권·각주처럼 책 만드느라 붙은 글은 뺍니다. 소설을 읽기에 알맞습니다.'],
  orig: ['원본 모양', ''], page: ['쪽 그대로', '쪽마다 그림 한 장으로 넣습니다. 그래픽노블이나 스캔한 책에 알맞고, 글자 크기는 바꿀 수 없습니다.']};
function drawShape(d){
  const box = $('#epShape'), on = !!(job.conv && d && (d.pdf || d.mk)); box.hidden = !on; if(!on) return;
  const seg = $('#epShapeSeg'); seg.textContent = '';
  for(const m of d.pdf ? ['text', 'orig', 'page'] : ['text', 'orig']){
    const b = document.createElement('button'), at = d.mode === m; b.type = 'button'; b.className = 'seg-b' + (at ? ' on' : ''); b.dataset.shape = m; b.textContent = SHAPES[m][0]; b.setAttribute('aria-pressed', String(at));
    b.onclick = async () => { const j = job; if(!j || j.busy || d.mode === m) return; j.busy = true; const ok = await setMode(d, m); j.busy = false; if(ok && job === j){ renderJob(); preview(); } };
    seg.appendChild(b);
  }
  $('#epShapeH').textContent = d.mode === 'orig' ? (d.pdf ? '제목 크기와 자리, 정렬, 들여쓰기, 띄운 간격, 그림을 원본에서 옮깁니다. 글이 흐르는 전자책이라 쪽이 나뉘는 자리는 읽는 기기를 따릅니다.' : '본문·그림·차례는 건드리지 않고 제목과 표지만 새로 정합니다.') : SHAPES[d.mode][1] + (d.mode === 'text' && !d.pdf ? ' 그림은 빠집니다.' : '');
  const n = d.mode === 'text' && d.cuts ? d.cuts.filter(c => !c.ok).length : 0; $('#epCut').hidden = !n; $('#epCut').textContent = '뺀 글 ' + n + '줄 보기';
}
$('#epCut').onclick = () => { const d = job && job.docs[0]; if(!d || !d.auto) return; window.__auto.openCut(d.cuts, cs => { cs.forEach(c => { d.auto.back(c.i); c.ok = 1; }); d.paras = d.auto.build().paras; d.first = firstLine(d.paras); if(job && job.docs[0] === d) renderJob(); return true; }); };
/* 한 편 ↔ 여러 편 화면. 바뀔 때 제목 칸의 뜻(글 제목 ↔ 책 제목)도 바꿔 담는다 */
function renderJob(){
  const many = job.docs.length > 1, d = job.docs[0];
  if(many !== job.many){
    if(many){ d.name = $('#epTitle').value.trim() || d.name; $('#epTitle').value = job.book || ''; $('#epFirst').checked = true; }
    else { job.book = $('#epTitle').value.trim(); $('#epTitle').value = d.name; $('#epFirst').checked = !!d.first && same(d.first, d.name); }
    job.many = many;
  }
  $('#epTitleH').textContent = job.conv ? '전자책으로 변환' : '전자책으로 발행';
  $('#epWhat').textContent = job.conv ? '「' + (d.file ? d.file.name : d.stem) + '」을(를) 바로 전자책(EPUB)으로 만듭니다. 원고 목록에는 들어가지 않습니다.' : many ? '작품 ' + job.docs.length + '편을 한 권으로 묶습니다.' : d ? '한 편을 전자책으로 만듭니다. 작품을 더하면 한 권으로 묶습니다.' : '이 기기나 드라이브의 파일, 원고 목록에서 골라 더하세요.';
  $('#epTitleL').textContent = many ? '책 제목' : '제목';
  $('#epTitle').placeholder = many ? '소설집·자료집 제목' : '';
  $('#epTitle').setAttribute('aria-label', many ? '책 제목' : '제목');
  $('#epWorksBox').hidden = $('#epAdd').hidden = job.conv; drawShape(d);
  $('#epFirstBox').hidden = !many && !(d && d.first && (d.mode || 'text') === 'text' && !(job.conv && d.auto && !same(d.first, d.name)));
  $('#epNote').hidden = job.conv && (d.mode || 'text') !== 'text';
  $('#epNote').textContent = (job.conv && d && d.auto ? '남긴 글은 고치지 않습니다(각주를 가리키는 번호만 지웁니다).' : '본문은 한 글자도 고치지 않고 그대로 옮깁니다.') + (job.conv ? '' : ' EPUB과 PDF는 장 제목과 문단만 남기고, 그래픽노블·스캔한 PDF는 「쪽 그대로」를 고르면 됩니다.') + ' 장면 구분 별표는 가운데에 놓고 위아래를 한 줄씩 띄웁니다. 글꼴은 정하지 않아 기기에서 고른 글꼴로 보입니다.';
  $('#epFirst').parentNode.lastChild.textContent = many ? ' 작품 첫 줄이 작품 제목과 같으면 본문에서 뺍니다' : ' 원고 첫 줄은 제목이라 본문에서 뺍니다';
  $('#epCoverNote').textContent = many ? '무작위 색 바탕에 책 제목과 프로필 그림만 넣습니다. 「다른 색」을 누르면 색이 바뀝니다. 흑백 전자잉크에서도 글자가 또렷하게 밝기 차이를 크게 둡니다.' : '무작위 색 바탕에 제목과 프로필 그림만 넣습니다. 「다른 색」을 누르면 색이 바뀝니다. 흑백 전자잉크에서도 글자가 또렷하게 밝기 차이를 크게 둡니다.';
  drawWorks($('#epWorks'), job.docs, () => !job || job.busy, () => { $('#epMsg').textContent = ''; }, () => { if(!job.docs.length) $('#epTitle').value = ''; renderJob(); preview(); }, async (d, m) => { const j = job; j.busy = true; const ok = await setMode(d, m); j.busy = false; if(ok && job === j){ renderJob(); preview(); } });
  $('#epWorksN').textContent = many ? '이 순서로 실립니다' : job.docs.length ? '' : '책에 실을 글을 더해 주세요';
  $('#epGo').disabled = !job.docs.length;
  setDest(job.dest);
}
function setOne(d){ d.name = d.title || d.stem; $('#epTitle').value = d.name; $('#epFirst').checked = !!d.first && same(d.first, d.name); }
function openEpub(docs, conv){   // 지금 원고 한 편으로 시작하거나, 빈 채로. conv: 변환
  job = {docs, conv: !!conv, seed: Math.floor(Math.random() * 1e9), img: null, busy: false, dest: 'device', book: '', many: false};   // 표지 색은 열 때마다 새로
  $('#epTitle').value = ''; $('#epFirst').checked = false;
  if(docs.length) setOne(docs[0]);
  $('#epAuto').hidden = true; $('#epAgain').hidden = false;
  $('#epMsg').textContent = '';
  $('#epDestBox').hidden = !W.Drive.enabled();
  renderJob(); if(!conv) fillMsSelect($('#epAddMs'), addDocs);
  W.closePops(); if(narrow()) $('#app').classList.remove('drawer');
  $('#epubDlg').hidden = false;
  renderMark(); preview(); markSync(true);
}
/* 창이 열린 채로 작품을 더한다(이 기기·드라이브·원고 목록) */
function addDocs(docs){
  if(!job || job.busy || !docs.length) return;
  const was = job.docs.length;
  docs.forEach(d => { d.name = workName(d); });
  job.docs.push(...docs);
  if(!was && docs.length === 1) setOne(docs[0]);
  $('#epMsg').textContent = '';
  renderJob(); preview();
}
async function addFiles(fs){ const j = job, docs = await readDocs(fs, true); if(job === j) addDocs(docs); }
function closeEpub(){ $('#epubDlg').hidden = true; job = null; }
$('#epClose').onclick = closeEpub;
$('#epubDlg').addEventListener('click', e => { if(e.target.id === 'epubDlg') closeEpub(); });
$('#epTitle').addEventListener('input', () => { $('#epMsg').textContent = ''; preview(); });
async function renderMark(){
  const m = await loadMark(), cv = $('#epMarkCv'), c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  if(m){ c.save(); c.beginPath(); c.arc(cv.width / 2, cv.height / 2, cv.width / 2, 0, Math.PI * 2); c.clip(); c.drawImage(m, 0, 0, cv.width, cv.height); c.restore(); }
  cv.hidden = !m; $('#epMarkDel').hidden = !m; $('#epMarkPick').textContent = m ? '바꾸기' : '그림 고르기';
}
$('#epMarkPick').addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); $('#markIn').click(); } });
$('#markIn').onchange = () => {
  const f = $('#markIn').files[0]; $('#markIn').value = ''; if(!f) return;
  const u = URL.createObjectURL(f), im = new Image();
  im.onload = () => { URL.revokeObjectURL(u); setMark(im); markImg.onload = () => { renderMark(); preview(); }; renderMark(); preview(); };
  im.onerror = () => { URL.revokeObjectURL(u); $('#epMsg').textContent = '이 그림은 쓸 수 없습니다.'; };
  im.src = u;
};
$('#epMarkDel').onclick = () => { setMark(null); renderMark(); preview(); };
$('#epFirst').onchange = () => {
  if(job && !job.many){
    const d = job.docs[0], t = $('#epTitle').value.trim(), base = d.title || d.stem;
    if($('#epFirst').checked && d.first && d.first.length <= 60 && (!t || t === base)) $('#epTitle').value = d.first;
    else if(!$('#epFirst').checked && t === d.first) $('#epTitle').value = base;
  }
  preview();
};
$('#epAgain').onclick = () => { if(job){ job.seed++; preview(); } };
$('#epAuto').onclick = () => { if(job){ job.img = null; job.noPage = true; $('#epAuto').hidden = true; $('#epAgain').hidden = false; preview(); } };
$('#epPick').addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); $('#coverIn').click(); } });
$('#epAddIn').onchange = () => { const fs = [...$('#epAddIn').files]; $('#epAddIn').value = ''; if(fs.length) addFiles(fs); };
$('#epAddDrv').onclick = () => { if(job && !job.busy) W.Drive.pickWork(addFiles); };
$('#coverIn').onchange = () => {
  const f = $('#coverIn').files[0]; $('#coverIn').value = ''; if(!f || !job) return;
  const u = URL.createObjectURL(f), im = new Image();
  im.onload = () => { URL.revokeObjectURL(u); if(!job) return; job.img = im; $('#epAuto').hidden = false; $('#epAgain').hidden = true; preview(); };
  im.onerror = () => { URL.revokeObjectURL(u); $('#epMsg').textContent = '이 그림은 쓸 수 없습니다.'; };
  im.src = u;
};
$('#epGo').onclick = async () => {
  if(!job || job.busy || !job.docs.length) return;
  const many = job.many, book = $('#epTitle').value.trim(), mark = await loadMark();
  if(many && !book){ $('#epMsg').textContent = '책 제목을 적어 주세요. 표지와 첫 화면에 들어갑니다.'; $('#epTitle').focus(); return; }
  if(many){
    const empty = job.docs.find(d => d.mode !== 'page' && !workParas(d).some(p => paraText(p).trim()));
    if(empty){ $('#epMsg').textContent = '「' + (empty.name.trim() || empty.stem) + '」에 본문이 없습니다. 빼거나 첫 줄 빼기를 끄세요.'; return; }
  }
  job.busy = true; $('#epGo').disabled = true;
  const j = job;
  try{
    let title, blob, key;
    $('#epMsg').textContent = '만드는 중…';
    const onPage = (i, n) => { if(job === j) $('#epMsg').textContent = '쪽을 그림으로 옮기는 중… ' + i + ' / ' + n; };
    const own = j.img || await pageCover();
    if(many){
      title = book; key = 'book:' + book;
      const works = [];
      for(const d of j.docs) works.push({title: d.name.trim() || d.stem, paras: workParas(d), pages: d.mode === 'page' ? await pdfPages(d.file, onPage) : null});
      const cv = document.createElement('canvas');
      if(own) drawImageCover(cv, own, !j.img); else { await coverFonts(title); drawCover(cv, title, mark, j.seed); }
      blob = await buildBook(title, '', works, await toJpeg(cv));
    } else {
      const d = j.docs[0], mk = useMk(d), paras = mk ? d.paras : docParas(d); title = docTitle(d); key = d.key;
      if(d.mode !== 'page' && !paras.some(p => paraText(p).trim())) throw new Error('empty');
      const cv = document.createElement('canvas');
      if(own) drawImageCover(cv, own, !j.img); else { await coverFonts(title); drawCover(cv, title, mark, j.seed); }
      blob = mk ? await d.mk.epub({title, cover: own && !j.img ? null : cv, canvas: cv}) : d.mode === 'page' ? await buildPages(title, '', await pdfPages(d.file, onPage), await toJpeg(cv)) : await buildEpub(title, '', paras, await toJpeg(cv));
    }
    const name = safeName(title) + '.epub';
    let ok, msg;
    if(j.dest === 'drive'){
      $('#epMsg').textContent = '드라이브에 올리는 중…';
      const res = await W.Drive.saveFile(key, 'epub', name, blob);
      ok = true; msg = '드라이브 \'LWRITE\' 폴더에 「' + name + '」을(를) 저장했습니다';
      W.setSave('saved', '드라이브에 저장함 · ' + name);
      if(res && res.webViewLink){ const link = res.webViewLink; W.notice(msg + '.', '드라이브에서 열기', () => window.open(link, '_blank', 'noopener')); msg = ''; }
    } else { ok = await W.download(name, blob); msg = '「' + name + '」을(를) 만들었습니다' + (many ? ' · 작품 ' + j.docs.length + '편' : ''); }
    if(job === j) closeEpub();
    if(ok === false || msg) toast(ok === false ? '저장을 취소했습니다' : msg, 6000);
  }catch(e){
    console.warn('발행하지 못함', e);
    if(job === j){ j.busy = false; $('#epGo').disabled = false; $('#epMsg').textContent = e && e.message === 'empty' ? '본문에 글이 없습니다.' : e && ERR[e.message] ? ERR[e.message] : e && e.code ? W.Drive.errorText(e) : 'EPUB을 만들지 못했습니다. 다시 눌러 주세요.'; }
  }
};
/* 저장 메뉴 「전자책으로 발행」: 한 편이든 여러 편이든, 어떤 파일이든 한 권으로. 지금 원고에 글이 있으면 첫 작품으로 넣어 둔다(빼도 됨) */
$('#pubEpub').onclick = async () => { W.closePops(); const c = W.cur(), d = c && await msDoc(c.id); openEpub(d ? [d] : []); };

/* ================= PDF 파일 (pdfout.js) ================= */
async function pdfOut(){
  await W.flush();
  const paras = W.paragraphs(paper), title = W.titleVal();
  if(!paras.some(p => paraText(p).trim())){ toast('원고에 글이 없습니다', 4000); return null; }
  W.setSave('saving', 'PDF 만드는 중…');
  try{
    const res = await PdfOut.make(paras, {title: title === '제목 없는 원고' ? '' : title, author: lsGet('author') || '', fs: W.prefs.fs, lh: W.prefs.lh, indent: W.prefs.indent, sceneRe: W.sceneRe, chapRe: W.chapRe});
    return {name: W.fileBase() + '.pdf', blob: res.blob};
  }catch(e){ W.setSave('error', 'PDF를 만들지 못했습니다' + (e && e.message === 'pdf_font' ? ' (글꼴 파일을 읽지 못함)' : '')); return null; }
}
$('#exPdf').onclick = async () => { W.closePops(); const o = await pdfOut(); if(o) await W.saveTo('device', 'pdf', o); };
$('#dvPdf').onclick = async () => { W.closePops(); if(!W.driveReady()) return; const o = await pdfOut(); if(o) await W.saveTo('drive', 'pdf', o); };

/* ================= 키 ================= */
window.addEventListener('keydown', e => {
  const reading = !rd.el.hidden, making = !$('#epubDlg').hidden;
  if(!reading && !making || !$('#cutDlg').hidden) return;
  if(e.key === 'Escape'){ if(!$('#drvDlg').hidden) return; e.preventDefault(); e.stopPropagation(); if(making){ e.stopImmediatePropagation(); closeEpub(); } else if(rd.el.classList.contains('full')) rdSetFull(false); else rdClose(); return; }
  if(reading && !making && /^f$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey){ e.preventDefault(); e.stopPropagation(); rdSetFull(!rd.el.classList.contains('full')); return; }
  if(reading && !making && !e.ctrlKey && !e.metaKey && !e.altKey){   // 쪽 넘기기
    const k = e.key, next = k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey), prev = k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey);
    if(next || prev || k === 'Home' || k === 'End'){ e.preventDefault(); e.stopPropagation(); rdTurn(k === 'Home' ? 0 : k === 'End' ? pg.n - 1 : pg.cur + (next ? 1 : -1)); return; }
  }
  if((e.ctrlKey || e.metaKey) && reading){   // 읽는 동안에는 편집 단축키가 원고에 닿지 않게. 찾기(Ctrl+F)는 브라우저 것을 쓴다
    if(/^f$/i.test(e.key)) e.stopPropagation();
    else if(e.key === 'Enter' || /^[szybi]$/i.test(e.key)){ e.preventDefault(); e.stopPropagation(); }
  }
}, true);

/* _: 원본 모양(origin.js)이 쓰는 속 부품 */
window.__books = {_: {epubPkg, resolvePath, spineDoc, esc, head, paraHtml, packEpub, BLANK, toJpeg}, openEpub, convert, readParas, firstLine, pageMarks, readTextDoc, buildEpub, buildBook, drawCover, coverColors, contrast, readFile, readDocs, pdfPages, buildPages, msDoc, workName, drawWorks, fillMsSelect, same, epubBook, pdfBook, epubsToMs, isEpubFile, isBookFile, sniff, readTxt, errText, paraText};
})();
