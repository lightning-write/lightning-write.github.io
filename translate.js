/* 라이트닝 라이트 — 번역
   외국어 책(EPUB·PDF·TXT·DOCX)을 열면 자동편집(autoedit.js)을 거친 장 목록이 뜬다. 옮길 장을 골라 「번역」을 누르면 그만큼만 옮기고 ✓를 붙인다.
   - 옮긴 장은 「제목 (번역)」 원고에 책 순서대로 쌓인다. 고치기는 편집 화면, 전자책은 저장 메뉴의 「전자책으로 발행」에서 한다(작가 결정 2026-12-30).
     ✓가 붙은 장을 누르면 읽기(쪽 넘기기)·편집·다시 번역. 긴 장은 구간으로 나눠 고를 수 있다
   - 번역은 설정(lightning)의 Gemini 키·모델로 한다. 문단마다 번호를 붙여 보내고, 이 화면을 열어 둔 동안 차례로 옮긴다
   - 이름 표기와 인물 사이 말투는 표기표에 모아 다음 대목마다 함께 보낸다. AI가 보태고, 「이름 표기」에서 고칠 수 있다
   - 책과 번역·읽던 자리는 서재(library.js)에 둔다. 같은 책을 다시 열거나 불러오기 메뉴의 「이어 읽기」를 누르면 이어진다. 문단마다 ts(바뀐 때)를 적어 두 기기의 번역을 합친다
   window.__tr = {openFile, openSaved, close} (+ 시험용 내부 함수) */
(() => {
'use strict';
const W = window.__wongo, B = window.__books, AI = window.__ai, L = window.__lib, A = window.__auto;
if(!W || !B || !AI || !L || !A || typeof document === 'undefined') return;
const $ = s => document.querySelector(s);
const toast = W.toast, narrow = W.narrow;
const stemOf = name => String(name || '').replace(/\.[^.]+$/, '');

/* ================= 글 표시: *기울임* · **굵게** ================= */
const STAR = '＊';   // 원문에 있던 별표는 표시와 섞이지 않게 바꿔 둔다
function toMarkup(runs){
  return runs.map(r => {
    const t = String(r.t).replace(/\*/g, STAR).replace(/\t/g, ' ');
    if(!(r.b || r.i) || !t.trim()) return t;
    const m = t.match(/^(\s*)([\s\S]*?)(\s*)$/), mk = r.b && r.i ? '***' : r.b ? '**' : '*';
    return m[1] + mk + m[2] + mk + m[3];
  }).join('').replace(/\s+/g, ' ').trim();
}
function fromMarkup(s){
  s = String(s || ''); const out = [], re = /\*\*\*([^*]+?)\*\*\*|\*\*([^*]+?)\*\*|\*([^*]+?)\*/g; let last = 0, m;
  while((m = re.exec(s))){
    if(m.index > last) out.push({t: s.slice(last, m.index), b: false, i: false});
    if(m[1] != null) out.push({t: m[1], b: true, i: true}); else if(m[2] != null) out.push({t: m[2], b: true, i: false}); else out.push({t: m[3], b: false, i: true});
    last = re.lastIndex;
  }
  if(last < s.length) out.push({t: s.slice(last), b: false, i: false});
  return out.map(r => ({t: r.t.replace(/\*/g, ''), b: r.b, i: r.i})).filter(r => r.t);   // 짝 없는 별표는 버린다
}
const plain = s => fromMarkup(s).map(r => r.t).join('');
const src = p => p.mm || p.m;   // 옮길 글

/* ================= 책 읽기 → {title, author, lang, paras:[{m, c, s}]} =================
   m: 글(표시 포함), c: 장 제목, s: 별표 줄. 책 번호는 이 셋으로 정해지므로 바꾸지 않는다.
   자동편집이 다는 것 — cut: 뺀 이유, h: 장 제목, nc: 제목이 아님, mm: 각주 번호를 지운 글, gp: 앞에 빈 줄. keep: 되살린 문단 */
const PG_START = /\*{3}\s*START OF (THE|THIS) PROJECT GUTENBERG/i, PG_END = /\*{3}\s*END OF (THE|THIS) PROJECT GUTENBERG/i;
const HEAD_RE = /^(chapter|book|part|volume|act|scene|letter|stave|canto|section|prologue|epilogue|preface|introduction|contents|appendix|afterword|foreword|chapitre|kapitel|cap[ií]tulo|capitolo)\b/i;
const ROMAN = /^[IVXLCDM]{1,8}\.?$/;
const SEP_RE = /^[\s*.\-–—~#•·=＊]+$/;
const isSepText = t => !!t.trim() && SEP_RE.test(t) && /[*#~=•·＊]/.test(t) && t.replace(/\s/g, '').length <= 20;
const headish = t => t.length <= 80 && (HEAD_RE.test(t) || ROMAN.test(t.trim()));
const RMN = '(?=[ivxlcdm])m{0,4}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})';   // 로마 숫자 꼴만
const NUMW = '(?:\\d{1,3}|' + RMN + '|(?:the\\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last))';
const TAIL = '(?:\\s*[.:\\-–—]+(?:\\s*\\S.*)?)?$';   // 「CHAPTER I.」「Chapter One: The Boy」 — 번호 뒤에 바로 글이 이어지면(문장) 제목이 아니다
const TITLE_RE = new RegExp('^(?:(?:chapter|book|part|volume|stave|canto|letter|chapitre|kapitel|cap[ií]tulo|capitolo)\\s+' + NUMW + '|prologue|epilogue|preface|introduction|afterword|foreword)' + TAIL, 'i');
const NUM_LINE = new RegExp('^(?:\\d{1,3}|' + RMN.toUpperCase().replace('(?=[IVXLCDM])', '(?=[IVXLCDM])') + ')\\.?$');
const titleLine = t => { t = t.trim(); return t.length <= 60 && (TITLE_RE.test(t) || NUM_LINE.test(t)); };
const marked = ps => ps.some(p => p.c || p.h || p.k);
const isHead = p => !p.nc && !!(p.c || p.h || p.hw);
const hid = p => !!(p.x || p.cut);   // 쪽 머리글(x)과 자동편집에서 뺀 글(cut)은 옮기지 않고 보이지도 않는다

/* 쪽 머리글·쪽에서 끊긴 문단 표시(x·j·hw)는 books.js pageMarks가 단다(읽기 모드와 같이 씀). 책 번호(m·c·s)와 문단 번호는 그대로 */
const pageMarks = (ps, title, author) => B.pageMarks(ps, title, author, p => plain(src(p)));
/* 구텐베르크 TXT: 한 문단이 70자쯤에서 줄이 바뀌어 있다. 빈 줄로 나뉜 덩어리를 한 문단으로 잇는다. _기울임_도 살린다 */
function txtBook(text, name){
  text = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const ti = text.match(/^Title:\s*(.+)$/m), au = text.match(/^Author:\s*(.+)$/m), la = text.match(/^Language:\s*(.+)$/m);
  let lines = text.split('\n');
  const si = lines.findIndex(l => PG_START.test(l)), ei = lines.findIndex(l => PG_END.test(l));
  if(ei >= 0 && ei > si) lines = lines.slice(0, ei);
  if(si >= 0) lines = lines.slice(si + 1);
  const blocks = []; let cur = [];
  for(const l of lines){ if(l.trim()) cur.push(l.trim()); else if(cur.length){ blocks.push(cur); cur = []; } }
  if(cur.length) blocks.push(cur);
  const wrapped = blocks.length > 0 && blocks.filter(b => b.length > 1).length / blocks.length >= 0.25;
  const ital = t => t.replace(/\*/g, STAR).replace(/_([^_\n]{1,300}?)_/g, '*$1*');
  const paras = [];
  for(const b of blocks){
    for(const t of wrapped ? [b.join(' ')] : b){
      if(isSepText(t)){ paras.push({m: '* * *', c: 0, s: 1}); continue; }
      paras.push({m: ital(t).replace(/\s+/g, ' '), c: (!wrapped || b.length <= 2) && headish(t) ? 1 : 0, s: 0});
    }
  }
  const lang = la ? la[1].trim().toLowerCase().slice(0, 2) : '';
  return {title: ti ? ti[1].trim() : stemOf(name), author: au ? au[1].trim() : '', lang: lang === 'en' || !lang ? 'en' : lang, paras};
}
/* 자동편집 결과를 문단에 옮겨 적는다 */
const AE = ['cut', 'h', 'nc', 'mm', 'gp'];
function tag(q, act){
  if(act.cut) q.cut = act.cut;
  if(act.head) q.h = 1; else if(q.c && /[.?!…”"'’]$/.test(q.m) && q.m.length > 25) q.nc = 1;
  if(act.gap) q.gp = 1;
  if(act.runs){ const m = toMarkup(act.runs); if(m && m !== q.m) q.mm = m; }
  return q;
}
/* PDF는 문단을 가려 읽는 새 방식(seg 2)으로 연다. old: 그 전에 옮기던 책은 옛 방식 그대로여야 번역이 이어진다 */
async function loadSource(f, say, old){
  const kind = await B.sniff(f);
  if(kind === 'pdf'){   // 글이 들어 있는 PDF: 글을 뽑아 문단으로(books.js)
    const lay = old ? null : {rich: true}, bk = await B.pdfBook(f, say, old ? null : {}, lay), acts = old ? null : A.of(bk, lay);
    const paras = bk.paras.map((p, i) => { const t = B.paraText(p).trim(), q = p.sep || isSepText(t) ? {m: '* * *', c: 0, s: 1} : {m: toMarkup(p.runs), c: p.chap || headish(t) ? 1 : 0, s: 0}; return acts ? tag(q, acts[i]) : q; }).filter(p => p.s || p.m);
    return {title: bk.title, author: '', lang: 'en', seg: old ? 0 : 2, ae: old ? 0 : 1, paras};
  }
  if(kind === 'zip' && await B.isEpubFile(f)){
    const bk = await B.epubBook(f), acts = A.of(bk), paras = [];
    let carry = null;   // 건너뛴 문단(구텐베르크 안내 등)에 걸린 장 시작은 다음 문단으로
    bk.paras.forEach((p, i) => {
      const q = p.pg ? null : {m: p.sep ? '* * *' : toMarkup(p.runs), c: p.chap ? 1 : 0, s: p.sep ? 1 : 0};
      if(!q || !(q.s || q.m)){ if(p.k && !carry) carry = p; return; }
      const k = p.k ? p : carry; carry = null;
      if(k){ q.k = 1; if(k.kt) q.kt = k.kt; }
      if(p.h) q.h = 1;
      paras.push(tag(q, acts[i]));
    });
    return {title: bk.title, author: bk.author, lang: (bk.lang || 'en').toLowerCase(), ae: 1, paras};
  }
  if(kind === 'text'){
    const buf = await f.arrayBuffer(); let text;
    try{ text = new TextDecoder('utf-8', {fatal: true}).decode(buf); }catch(e){ text = new TextDecoder('windows-1252').decode(buf); }
    return txtBook(text, f.name);
  }
  const ps = await B.readTextDoc(f);
  const paras = ps.map(p => { const t = B.paraText(p).trim(); return isSepText(t) ? {m: '* * *', c: 0, s: 1} : {m: toMarkup(p.runs), c: p.chap || headish(t) ? 1 : 0, s: 0}; }).filter(p => p.s || p.m);
  return {title: stemOf(f.name).replace(/\.docx$/i, ''), author: '', lang: 'en', paras};
}
async function hashOf(src){
  const s = src.paras.map(p => (p.c ? '#' : p.s ? '*' : '') + p.m).join('\n');
  try{
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
    return 'b' + [...h.slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
  }catch(e){ let h = 0; for(let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 2654435761) >>> 0; return 'b' + h.toString(16) + s.length.toString(16); }
}
/* 장 나누기: 장 제목 줄(c·h)과 장 시작(k: 책 차례가 가리키는 자리)에서 새 장. 숨긴 문단(hid)은 보지 않는다.
   잇달아 나온 제목 줄(PART ONE + CHAPTER 1 + 부제)은 한 장의 제목으로 묶는다. 장 이름은 제목 줄, 없으면 차례 이름(lab).
   3만 자가 넘는 장(제목 없는 긴 글도)은 1만 5천 자쯤씩 구간으로 나눈다(pn/pc). a0: 그 장의 첫 문단 */
const LONG = 30000, PIECE = 15000;
function chaptersOf(paras){
  const chs = []; let cur = null, head = false, wait = null;
  paras.forEach((p, i) => {
    if(hid(p)){ if(p.k) wait = {t: p.x ? p.kt || '' : ''}; return; }
    const isH = isHead(p), k = !!p.k || !!wait, lab = p.k ? p.kt || '' : wait ? wait.t : ''; wait = null;
    if(isH || k){
      if(cur && head){   // 제목 줄만 있던 장에 이어 붙인다
        cur.b = i + 1; if(isH) cur.ht = (cur.ht + ' ' + plain(src(p))).trim(); if(lab && !cur.lt) cur.lt = lab;
        head = isH; return;
      }
      cur = {a: i, b: i + 1, ht: isH ? plain(src(p)) : '', lt: lab}; chs.push(cur); head = isH; return;
    }
    if(!cur){ cur = {a: i, b: i + 1, ht: '', lt: ''}; chs.push(cur); }
    cur.b = i + 1; head = false;
  });
  const out = [];
  for(const c of chs){
    const t = (c.ht || c.lt).slice(0, 90), lab = !c.ht && !!c.lt, idx = []; let len = 0;
    for(let i = c.a; i < c.b; i++) if(!hid(paras[i])){ idx.push(i); len += paras[i].m.length; }
    const pc = len > LONG ? Math.round(len / PIECE) : 1; let a = c.a, n = 0, pn = 1;
    idx.forEach((i, j) => {
      n += paras[i].m.length; const nx = idx[j + 1]; if(nx == null || pn >= pc || n < len / pc * pn || paras[nx].j || isHead(paras[i])) return;
      out.push({a, b: i + 1, t, lab, a0: c.a, pn, pc}); a = nx; pn++;
    });
    out.push({a, b: c.b, t, lab, a0: c.a, pn, pc});
  }
  return out;
}

/* ================= 번역 요청 만들기 · 답 읽기 ================= */
const TARGET = 9000, MAXP = 90;
let bk = null;   // 지금 연 책: {id, name, title, author, lang, trTitle, paras, chaps, tr, ed, fail, tries, gloss, ms}
const pending = i => { const p = bk.paras[i]; return !p.s && !hid(p) && bk.tr[i] == null && !bk.fail[i] && !!p.m.trim(); };
/* 끊긴 문단 묶음: fol = 머리 문단 → 이어지는 조각들, own = 조각 → 머리 문단 */
function groups(){
  bk.fol = new Map(); bk.own = new Map(); let h = -1;
  bk.paras.forEach((p, i) => {
    if(hid(p)) return;
    if(p.j && h >= 0){ if(!bk.fol.has(h)) bk.fol.set(h, []); bk.fol.get(h).push(i); bk.own.set(i, h); return; }
    h = i;
  });
}
const fols = i => (bk.fol && bk.fol.get(i)) || [];
const headOf = i => bk.own && bk.own.has(i) ? bk.own.get(i) : i;
const srcOf = i => [i, ...fols(i)].map(k => src(bk.paras[k])).join(' ');
function trOf(i){   // 보일 번역문: 머리 문단의 번역 + 조각의 번역(따로 옮긴 것). 아직이거나 실패한 조각은 원문
  if(bk.tr[i] == null) return null;
  let s = bk.tr[i];
  for(const k of fols(i)){ const v = bk.tr[k]; if(v) s += ' ' + v; else if(v == null) s += ' ' + src(bk.paras[k]); }
  return s;
}
function chunkOf(ch, limit){
  const c = bk.chaps[ch]; if(!c) return null;
  const idx = [], grp = new Map(); let n = 0;
  for(let i = c.a; i < c.b; i++){
    if(!pending(i)) continue;
    const h = headOf(i);
    if(h !== i && pending(h)) continue;   // 머리 문단과 함께 간다
    const mem = h !== i ? [i] : [i, ...fols(i).filter(pending)];
    const len = mem.reduce((s, k) => s + bk.paras[k].m.length + 1, 0);
    if(idx.length && (n + len > TARGET * 1.4 || idx.length >= (limit || MAXP))) break;
    idx.push(i); grp.set(i, mem); n += len;
    if(n >= TARGET) break;
  }
  return idx.length ? {ch, idx, grp} : null;
}
const jobSrc = (job, i) => (job.grp && job.grp.get(i) || [i]).map(k => src(bk.paras[k])).join(' ');
function buildPrompt(job){
  const before = [];
  for(let i = job.idx[0] - 1, n = 0; i >= 0 && n < 3; i--){ const p = bk.paras[i]; if(p.s || hid(p) || headOf(i) !== i) continue; if(bk.tr[i] == null) break; before.unshift(plain(trOf(i))); n++; }
  const ask = !bk.trTitle;
  return [
    '너는 문학 번역가다. 아래 [원문]을 한국어로 옮긴다.',
    '책: ' + bk.title + (bk.author ? ' / ' + bk.author : '') + (bk.lang && bk.lang !== 'ko' ? ' (원문 언어: ' + bk.lang + ')' : ''),
    '',
    '지킬 것',
    '- 원문 문단마다 같은 번호를 붙여 "[번호] 번역문"을 한 줄에 하나씩 쓴다. 번호 순서대로, 하나도 빼지 않는다. 문단을 합치거나 나누지 않는다.',
    '- 원문의 뜻은 모두 옮기고, 줄이거나 설명·주석을 보태지 않는다.',
    '- 한국 소설처럼 자연스럽게 쓴다. 서술은 "-다"로 맺고, 대사는 인물의 나이·신분·관계에 맞는 말투로 쓴다.',
    '- 큰따옴표는 “ ”, 작은따옴표는 ‘ ’만 쓴다. 책·작품 제목은 〈 〉로 묶는다.',
    '- *기울임*과 **굵게** 표시는 번역문의 같은 말에 그대로 붙인다.',
    '- 장 제목도 옮긴다(예: CHAPTER I → 제1장).',
    '- 사람·땅 이름과 말투는 [표기표]를 따른다. 표기표에 없는 이름은 외래어 표기법에 맞게 적는다.',
    '- 번역을 다 쓴 뒤, 이번 대목에서 표기표에 없는 사람·땅 이름이 처음 나왔으면 맨 끝에 새 줄을 열어 "#표기 원어=한국어; 원어=한국어" 한 줄을 쓴다. 원어 자리에는 [원문]에 적힌 글자를 그대로 쓴다. 이 줄을 번역문 줄 끝에 잇지 않는다. 두 인물 사이의 말투를 이번에 처음 정했으면 "#말투 누가→누구에게=존댓말; 누가→누구에게=반말" 한 줄을 쓴다. 해당이 없으면 쓰지 않는다.',
    ask ? '- 맨 마지막 줄에 책 제목을 한국어로 옮겨 "#제목 한국어 제목"으로 쓴다.' : null,
    '- 그 밖의 말(인사·머리말·설명)은 쓰지 않는다.',
    '',
    '[표기표]',
    bk.gloss.trim() || '(아직 없음)',
    before.length ? '\n[앞 대목 번역 — 흐름만 참고하고 다시 쓰지 않는다]\n' + before.join('\n') : null,
    '',
    '[원문]',
    job.idx.map((i, k) => '[' + (k + 1) + '] ' + jobSrc(job, i)).join('\n')
  ].filter(x => x != null).join('\n');
}
function pairs(s){
  const out = [];
  for(const x of String(s).split(/[;；]/)){ const kv = x.split(/=|＝/); if(kv.length === 2 && kv[0].trim() && kv[1].trim()) out.push([kv[0].trim(), kv[1].trim()]); }
  return out;
}
/* '#' 다음 글이 표기·말투·제목 줄이면 {kind, body}. AI는 '#표기'라는 말을 빼고 '#원어=한국어'만 쓰기도 한다 */
function metaOf(seg){
  const m = String(seg).match(/^\s*(표기|말투|제목)(?:\s*[:：]\s*|\s+|$)(.*)$/);
  if(m) return {kind: m[1], body: m[2]};
  const ps = String(seg).split(/[;；]/).map(x => x.trim()).filter(Boolean);
  if(!ps.length || !ps.every(x => /^[^=＝]{1,60}[=＝][^=＝]{1,60}$/.test(x))) return null;
  return {kind: ps.some(x => /→|->/.test(x.split(/[=＝]/)[0])) ? '말투' : '표기', body: seg};
}
/* 번역문 끝에 붙어 온 '#표기 …'를 떼어 낸다(AI가 새 줄을 열지 않고 마지막 문단에 잇는 경우). 해시태그 같은 본문의 '#'은 그대로 */
function cutMeta(s){
  let t = String(s); const metas = [];
  for(;;){
    let at = t.lastIndexOf('#');
    while(at > 0 && !/\s/.test(t[at - 1])) at = t.lastIndexOf('#', at - 1);
    if(at < 0) break;
    const mt = metaOf(t.slice(at + 1)); if(!mt) break;
    metas.unshift(mt); t = t.slice(0, at).trimEnd();
  }
  return {text: t, metas};
}
function parseOut(text, k){
  const out = new Map(); let gl = [], tone = [], title = '', cur = 0, last = 0;
  const take = ms => { for(const mt of ms){
    if(mt.kind === '제목') title = mt.body.trim().replace(/^[〈《「『“"]+|[〉》」』”"]+$/g, '').trim();
    else if(mt.kind === '말투') tone = tone.concat(pairs(mt.body)); else gl = gl.concat(pairs(mt.body));
  } };
  for(const raw of String(text || '').split('\n')){
    const t = raw.trim(); let m;
    if(/^```/.test(t)){ cur = 0; continue; }   // 코드 울타리로 감싸 오는 경우
    if(t[0] === '#'){ const c = cutMeta(t); if(!c.text) take(c.metas); cur = 0; continue; }   // '#'로 시작하는 줄은 문단에 잇지 않는다
    if((m = t.match(/^(?:\*\*)?[[【](\d{1,3})[\]】](?:\*\*)?\s*(.*)$/))){
      const n = +m[1];
      if(n >= 1 && n <= k && !out.has(n)){ const c = cutMeta(m[2]); cur = c.metas.length ? 0 : n; last = n; out.set(n, c.text); take(c.metas); } else cur = 0;
      continue;
    }
    if(cur && t){ const c = cutMeta(t); out.set(cur, out.get(cur) + ' ' + c.text); if(c.metas.length){ take(c.metas); cur = 0; } }
  }
  for(const [n, v] of out) out.set(n, v.replace(/\s+/g, ' ').trim());
  return {out, gl, tone, title, last};
}
const glossKey = l => { const m = String(l).match(/^(.*?)\s*[=＝]/); return m && m[1].trim() ? m[1].trim().toLowerCase() : null; };
function addGloss(gl, tone){
  const keys = new Set(bk.gloss.split('\n').map(glossKey).filter(Boolean)), add = [];
  for(const [a, b] of gl){ if(a === b) continue;   // '무사시사=무사시사'처럼 원어 자리에 번역을 쓴 것은 쓸모없다
    if(!keys.has(a.toLowerCase())){ keys.add(a.toLowerCase()); add.push(a + ' = ' + b); } }
  for(const [a, b] of tone){ const k = '말투: ' + a; if(!keys.has(k.toLowerCase())){ keys.add(k.toLowerCase()); add.push(k + ' = ' + b); } }
  if(!add.length) return;
  bk.gloss = (bk.gloss.trim() ? bk.gloss.trim() + '\n' : '') + add.join('\n'); bk.glossAt = Date.now();
  const ta = $('#trGl'); if(!$('#trDlg').hidden && document.activeElement !== ta) ta.value = bk.gloss;
}

/* ================= 보관 ================= */
function counts(rec = bk){
  let all = 0, done = 0;
  rec.paras.forEach((p, i) => { if(p.s || hid(p)) return; const n = p.m.length; all += n; if(rec.tr[i] != null || rec.fail[i]) done += n; });
  return {all, done, pct: all ? Math.floor(done / all * 100) : 100};
}
let saveP = Promise.resolve();
const touch = i => { bk.ts[i] = Date.now(); };
function save(rec = bk){
  if(!rec) return saveP;
  const c = counts(rec);
  const data = {id: rec.id, name: rec.name, title: rec.title, author: rec.author, lang: rec.lang, trTitle: rec.trTitle, paras: rec.paras, tr: rec.tr, ed: rec.ed, fail: rec.fail, tries: rec.tries, ts: rec.ts, gloss: rec.gloss, glossAt: rec.glossAt || 0, seg: rec.seg || 0, ae: rec.ae || 0, ...(rec.ms ? {ms: rec.ms} : {})};
  saveP = saveP.then(() => L.trSave(data, {pct: c.pct, chs: rec.chaps.length})).catch(e => { toast(e && e.name === 'QuotaExceededError' ? '기기 저장 공간이 부족해 번역을 보관하지 못했습니다' : '번역을 기기에 보관하지 못했습니다', 6000); });
  return saveP;
}
let saveT = null;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(() => save(), 800); };

/* ================= 번역 돌리기: 고른 장(sel)만, 한 번에 하나씩 ================= */
const sel = new Set();   // 고른 장(장 첫 문단 번호)
const tq = {on: false, busy: false, ctl: null, job: null, part: 0, err: null, limit: 0, fails: 0, did: 0, note: ''};
function pick(){
  for(let k = 0; k < bk.chaps.length; k++){
    if(!sel.has(bk.chaps[k].a)) continue;
    const j = chunkOf(k, tq.limit); if(j) return j;
    sel.delete(bk.chaps[k].a);
  }
  return null;
}
async function pump(){
  if(tq.busy || !bk || !tq.on) return;
  if(!AI.hasKey() || !AI.model()){ tq.err = {code: AI.hasKey() ? 'no_model' : 'no_key'}; tq.on = false; foot(); return; }
  tq.busy = true;
  const me = bk;
  try{
    while(bk === me && tq.on){
      const job = pick(); if(!job) break;
      tq.job = job; tq.part = 0; row(job.ch); foot();
      const go = await runJob(job, me);
      tq.job = null; if(bk !== me) break;
      if(!chapterLeft(job.ch)){ sel.delete(me.chaps[job.ch].a); tq.did++; await stack([job.ch]); if(bk !== me) break; }
      row(job.ch); info();
      if(!go) break;
    }
  }finally{
    tq.busy = false; tq.job = null; tq.ctl = null;
    if(bk === me){ tq.on = false; if(!tq.err && !sel.size && tq.did) tq.note = tq.did + '장을 「' + msTitle() + '」 원고에 넣었습니다.'; rows(); foot(); }
    else if(bk && tq.on) setTimeout(pump, 0);   // 그사이 다른 책을 열어 시작한 경우
  }
}
async function runJob(job, me){
  const ctl = tq.ctl = new AbortController(), k = job.idx.length;
  let res = null, e = null;
  try{ res = await AI.generate(buildPrompt(job), {signal: ctl.signal, tier: 'fast', temperature: 0.4, maxTokens: 16384, onText: ({text}) => { if(bk === me){ const m = String(text).match(/\[\d{1,3}\]/g); tq.part = Math.min(1, (m ? m.length : 0) / k); state(job.ch); } }}); }
  catch(x){ e = x; }
  if(bk !== me) return false;
  const p = parseOut(res ? res.text : (e && e.text) || '', k), whole = !!res && !res.truncated;
  let got = 0;
  for(const [n, v] of p.out){
    if(!v || (!whole && n === p.last)) continue;   // 끊긴 답의 마지막 문단은 덜 왔을 수 있다
    const i = job.idx[n - 1]; if(bk.tr[i] != null) continue;
    bk.tr[i] = v; delete bk.tries[i]; touch(i); got++;
    for(const f of (job.grp && job.grp.get(i) || []).slice(1)) if(bk.tr[f] == null){ bk.tr[f] = ''; delete bk.tries[f]; touch(f); }   // 함께 옮긴 조각
  }
  if(p.title && !bk.trTitle){ bk.trTitle = p.title; name(); }
  addGloss(p.gl, p.tone);
  if(whole){   // 빠뜨린 문단: 두 번 빠지면 원문으로 둔다
    for(let n = 1; n <= k; n++){ const i = job.idx[n - 1]; if(bk.tr[i] == null){ bk.tries[i] = (bk.tries[i] || 0) + 1; if(bk.tries[i] >= 2){ bk.fail[i] = 1; touch(i); } } }
  }
  if(got || whole) save();
  if(res){
    tq.limit = 0;
    tq.fails = got ? 0 : tq.fails + 1;
    if(tq.fails >= 3){ tq.err = {code: 'empty_completion'}; return false; }
    return true;
  }
  const c = e && e.code;
  if(c === 'cancelled') return false;
  if(c === 'refused' || c === 'prompt_too_large'){   // 반씩 나눠 다시. 한 문단만 남았는데도 안 되면 원문으로 둔다
    if(k > 1 && !got){ tq.limit = Math.max(1, Math.ceil(k / 2)); return true; }
    if(!got){ bk.fail[job.idx[0]] = 1; touch(job.idx[0]); save(); }
    tq.limit = 0; return true;
  }
  if(c === 'empty_completion' && !got && ++tq.fails < 6){   // 빈 답: 문단을 줄여 다시. 한 문단이 두 번 비면 원문으로 두고 넘어간다(그 문단에서 멈춰 서지 않게)
    if(k > 1) tq.limit = Math.max(1, Math.floor(k / 4)); else { const i = job.idx[0]; bk.tries[i] = (bk.tries[i] || 0) + 1; if(bk.tries[i] >= 2){ bk.fail[i] = 1; touch(i); tq.limit = 0; save(); } }
    return true;
  }
  if((c === 'busy' || c === 'network' || c === 'timeout' || c === 'empty_completion') && got && ++tq.fails < 3) return true;
  tq.err = e || {code: 'http'};
  return false;
}
function go(){ if(!sel.size) return; Object.assign(tq, {on: true, err: null, fails: 0, limit: 0, did: 0, note: ''}); rows(); foot(); pump(); }
function stopNow(){ tq.on = false; if(tq.ctl) tq.ctl.abort(); rows(); foot(); }

/* ================= 원고에 쌓기 =================
   옮긴 장은 「제목 (번역)」 원고 하나에 책 순서대로 들어간다. 장의 첫 문단에 data-tc="첫 문단 번호"를 달아 자리를 찾는다.
   bk.ms = {id: 원고 번호, ch: {첫 문단 번호: 넣은 글의 지문}} — 다시 옮길 때 원고의 그 장이 넣은 그대로면 바꾸고, 작가가 고쳤으면 덮지 않고 그 뒤에 넣는다 */
const msTitle = () => (bk.trTitle || bk.title) + ' (번역)';
const sigOf = t => { t = t.replace(/[\s\u00a0]+/g, ''); let h = 0; for(let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 2654435761) >>> 0; return h.toString(36) + t.length.toString(36); };
const koHead = t => { const m = t.match(/^(chapter|part|book)\s+(\d{1,3})[.:]?$/i); return m ? '제' + m[2] + (/part/i.test(m[1]) ? '부' : '장') : t; };
function chapParas(k){
  const c = bk.chaps[k], out = [];
  for(let i = c.a; i < c.b; i++){
    const p = bk.paras[i]; if(hid(p) || headOf(i) !== i) continue;
    if(p.s){ out.push({runs: [{t: '* * *'}], sep: true}); continue; }
    const v = trOf(i), runs = fromMarkup(v != null ? v : srcOf(i)).map(r => ({t: r.t.replace(new RegExp(STAR, 'g'), '*'), b: r.b, i: r.i})), t = runs.map(r => r.t).join('').trim(); if(!t) continue;
    if(isHead(p)){
      const last = out[out.length - 1], lt = last && last.chap ? last.runs[0].t : '', no = lt && !last.two && (A.title(lt) || {}).k === 'no';   // 제1장 + 낡은 다리
      if(no && !(A.title(t) && A.title(t).k !== 'name')){ last.runs[0].t = lt + ' ' + t; last.two = 1; } else out.push({runs: [{t}], chap: true});
      continue;
    }
    if(p.gp && out.length && !out[out.length - 1].chap) out.push({runs: []});
    out.push({runs});
  }
  if(c.lab && c.pn === 1 && !out.some(p => p.chap)) out.unshift({runs: [{t: koHead(c.t)}], chap: true});   // 제목이 그림이거나 없는 장: 책 차례의 이름
  return out;
}
/* 원고에 넣을 한 장: 첫 문단에 표시를 단 HTML과 지문 */
function piece(k){
  const ps = chapParas(k), a = bk.chaps[k].a, html = W.parasToHtml(ps.length ? ps : [{runs: []}]).replace(/^<div/, '<div data-tc="' + a + '"');
  const first = ps.find(p => p.runs.length); return {a, html, sig: sigOf(ps.map(p => p.runs.map(r => r.t).join('')).join('')), t: first ? first.runs.map(r => r.t).join('') : ''};
}
const flat = t => String(t).replace(/[\s\u00a0]+/g, ' ').trim();
/* it를 원고(root)의 제자리에. 앞서 넣은 그 장이 있으면 바꾸거나(그대로일 때) 그 뒤에 넣고 'kept'를 돌려준다 */
function put(root, it, was, later){
  const box = document.createElement('div'); box.innerHTML = it.html; const add = [...box.childNodes];
  const top = e => { while(e && e.parentNode !== root) e = e.parentNode; return e; }, tc = e => e.nodeType !== 1 ? null : e.hasAttribute('data-tc') ? +e.getAttribute('data-tc') : null;
  const old = top(root.querySelector('[data-tc="' + it.a + '"]'));
  if(old){
    const reg = [old]; for(let e = old.nextSibling; e && (tc(e) == null || tc(e) === it.a); e = e.nextSibling) reg.push(e);
    if(sigOf(reg.map(e => e.textContent).join('')) === was){ old.before(...add); reg.forEach(e => e.remove()); return ''; }
    reg[reg.length - 1].after(...add); return 'kept';
  }
  if(!root.textContent.trim()){ root.textContent = ''; root.append(...add); return ''; }
  let at = null, min = Infinity; for(const e of root.children){ const v = tc(e); if(v != null && v > it.a && v < min){ min = v; at = e; } }
  if(!at) for(const t of later) if(t && (at = [...root.children].find(e => flat(e.textContent) === flat(t)))) break;   // 표시가 지워졌으면 뒤 장의 첫 글로
  if(at) at.before(...add); else root.append(...add);
  return '';
}
let stackP = Promise.resolve();
function stack(ks){ const p = stackP.then(() => stackNow(ks)); stackP = p.catch(e => { console.warn('원고에 넣지 못함', e); toast('옮긴 장을 원고에 넣지 못했습니다. 그 장을 눌러 다시 열면 넣습니다', 7000); }); return stackP; }
async function stackNow(ks){
  const rec = bk; if(!rec) return;
  const done = rec.chaps.map((c, k) => k).filter(k => !chapterLeft(k)), title = msTitle();
  const its = ks.filter(k => done.includes(k)).map(piece), all = done.map(piece);
  const alive = async () => { const r = rec.ms && await W.DB.get(rec.ms.id); return r ? !r.deleted && !r.trashed : null; };
  let on = await alive(); if(on === null && rec.ms && W.Drive.enabled()){ try{ await W.Drive.sync(); }catch(e){} on = await alive(); }   // 다른 기기에서 만든 원고가 아직 안 내려온 경우
  if(!on){   // 처음이거나 원고를 지웠으면 새로: 지금까지 옮긴 장을 모두
    if(!all.length) return;
    rec.ms = {id: await W.addMs(title, all.map(x => x.html).join('')), ch: {}}; for(const x of all) rec.ms.ch[x.a] = x.sig;
  } else {
    let kept = 0; const ch = rec.ms.ch || (rec.ms.ch = {});
    await W.editMs(rec.ms.id, root => { for(const it of its){ if(put(root, it, ch[it.a], all.filter(x => x.a > it.a).slice(0, 6).map(x => x.t))) kept++; else ch[it.a] = it.sig; } });
    if(kept) toast('원고에서 고치신 글은 그대로 두고, 새 번역을 그 뒤에 넣었습니다', 6000);
  }
  save(rec);
}
/* 옛 판에서 옮긴 책은 원고가 없으므로, 읽거나 고치려 할 때 만든다 */
async function ready(k){
  const a = bk.chaps[k].a, r = bk.ms && await W.DB.get(bk.ms.id).catch(() => null);
  if(!r || r.deleted || r.trashed || !bk.ms.ch[a]) await stack([k]);
  return bk && bk.ms;
}
/* 편집: 원고를 열고 그 장으로 */
async function edit(k){
  const a = k == null ? null : bk.chaps[k].a, ms = await ready(k == null ? firstDone() : k); if(!ms) return;
  close(); await W.openMs(ms.id);
  const el = a != null && $('#paper [data-tc="' + a + '"]'); if(el) setTimeout(() => el.scrollIntoView({block: 'start'}), 60); else $('#paper').scrollIntoView({block: 'start'});
}
/* 읽기: 쌓은 원고를 읽기 화면으로, 그 장부터. 작가가 원고에서 고친 글이 그대로 보인다 */
let pos = null;   // 읽던 자리 {c 장 첫 문단 번호, o 그 장에서 몇 번째 문단, f}
async function read(k){
  const rec = bk, a = rec.chaps[k].a, ms = await ready(k); if(!ms || bk !== rec) return;
  const cur = W.cur(); let root = $('#paper');
  if(!cur || cur.id !== ms.id){ const r = await W.DB.get(ms.id); root = document.createElement('div'); root.innerHTML = (r && r.html) || ''; }
  const paras = [], at = [];
  for(const e of root.childNodes){
    const c = e.nodeType === 1 && e.getAttribute('data-tc'), box = document.createElement('div'); box.appendChild(e.cloneNode(true));
    const ps = W.paragraphs(box); if(c != null && c !== false && !at.some(x => x.c === +c)){ at.push({c: +c, i: paras.length}); if(ps[0] && paras.length) ps[0].pb = true; }
    paras.push(...ps);
  }
  const here = at.find(x => x.c === a) || {c: a, i: 0}, back = pos && pos.c === a;
  B.readParas(rec.trTitle || rec.title, paras, {a: here.i + (back ? pos.o || 0 : 0), f: back ? pos.f || 0 : 0}, p => {
    const i = Math.max(0, p.a), m = at.filter(x => x.i <= i).pop() || {c: a, i: 0}, was = pos && pos.c;
    pos = {c: m.c, o: i - m.i, f: p.f || 0}; L.setPos(rec.id, pos).catch(() => {});
    if(bk === rec && was !== m.c) rows();
  });
}
function redo(k){
  const c = bk.chaps[k]; let n = 0;
  for(let i = c.a; i < c.b; i++){ if(bk.ed[i] || bk.paras[i].s) continue; if(bk.tr[i] != null || bk.fail[i]){ n++; touch(i); } delete bk.tr[i]; delete bk.fail[i]; delete bk.tries[i]; }
  if(!n){ toast('다시 옮길 문단이 없습니다', 3000); return; }
  save(); openRow = null; sel.add(c.a); if(tq.on){ rows(); foot(); } else go();
}

/* ================= 화면: 장 목록 ================= */
const reader = $('#trReader'), list = $('#trList');
let openRow = null;   // 단추를 펼친 장
const chapterLeft = k => { const c = bk.chaps[k]; for(let i = c.a; i < c.b; i++) if(pending(i)) return true; return false; };
const firstDone = () => bk.chaps.findIndex((c, k) => !chapterLeft(k));
/* 한 장의 원문 글자 수·옮긴 글자 수·원문으로 남은 곳 */
function count(k){
  const c = bk.chaps[k]; let all = 0, done = 0, fail = 0;
  for(let i = c.a; i < c.b; i++){ const p = bk.paras[i]; if(p.s || hid(p)) continue; all += p.m.length; if(bk.tr[i] != null) done += p.m.length; else if(bk.fail[i]){ done += p.m.length; if(headOf(i) === i) fail++; } }
  return {all, done, fail};
}
/* 장 이름: 옮긴 제목(ko)과 원문 제목 */
function titleOf(k){
  const c = bk.chaps[k], hs = []; for(let i = c.a0; i < c.b && (isHead(bk.paras[i]) || hid(bk.paras[i])); i++) if(!hid(bk.paras[i])) hs.push(i);
  const one = bk.chaps.filter(x => x.pn === 1).length === 1, tail = c.pc > 1 ? (c.t ? ' · ' : '') + (one && !c.t ? '구간 ' + c.pn : c.pn + '/' + c.pc) : '';
  const ko = hs.length && hs.every(i => bk.tr[i] != null) ? hs.map(i => plain(bk.tr[i])).join(' ') : '';
  return {ko: ko && ko + tail, t: (c.t || (one && c.pc > 1 ? '' : k === 0 ? '앞부분' : (k + 1) + '번째 ')) + tail};
}
const nameOf = k => { const t = titleOf(k), s = t.ko || t.t; return s.length > 26 ? s.slice(0, 25) + '…' : s; };
const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = f; return b; };
function rows(){ if(!bk) return; list.textContent = ''; bk.chaps.forEach((c, k) => list.appendChild(rowOf(k))); every(); }
function every(){ const left = bk.chaps.filter((c, k) => chapterLeft(k)); $('#trEvery').checked = left.length > 0 && left.every(c => sel.has(c.a)); $('#trEveryBox').hidden = !left.length; }
const row = k => { const e = list.children[k]; if(bk && e) e.replaceWith(rowOf(k)); };
function rowOf(k){
  const c = bk.chaps[k], left = chapterLeft(k), t = titleOf(k), li = document.createElement('li'), l = document.createElement(left ? 'label' : 'button'), tx = document.createElement('span'), b = document.createElement('b'), s = document.createElement('small'), st = document.createElement('span');
  li.className = 'trc' + (left ? '' : ' done'); l.className = 'trc-l'; tx.className = 'trc-t'; st.className = 'trc-s';
  if(left){ const x = document.createElement('input'); x.type = 'checkbox'; x.checked = sel.has(c.a); x.disabled = !!(tq.job && tq.job.ch === k); x.onchange = () => { if(x.checked) sel.add(c.a); else sel.delete(c.a); tq.note = ''; if(!tq.on) tq.err = null; every(); state(k); foot(); }; l.appendChild(x); }
  else { l.type = 'button'; l.setAttribute('aria-expanded', String(openRow === c.a)); const x = document.createElement('i'); x.textContent = '✓'; x.setAttribute('aria-label', '옮긴 장'); l.appendChild(x); l.onclick = () => { openRow = openRow === c.a ? null : c.a; rows(); }; }
  b.textContent = t.ko || t.t; tx.appendChild(b); if(t.ko && t.ko !== t.t){ s.textContent = t.t; tx.appendChild(s); }
  l.append(tx, st); li.appendChild(l); state(k, st);
  if(!left && openRow === c.a){
    const x = document.createElement('div'); x.className = 'trc-x';
    x.append(btn('읽기', () => read(k)), btn('편집', () => edit(k)), btn('다시 번역', e => { const q = e.currentTarget; if(q.dataset.sure){ redo(k); return; } q.dataset.sure = '1'; q.textContent = '한 번 더 누르면 다시 옮깁니다'; setTimeout(() => { if(q.isConnected){ q.dataset.sure = ''; q.textContent = '다시 번역'; } }, 4000); }));
    li.appendChild(x);
  }
  return li;
}
function state(k, el){
  el = el || (list.children[k] && list.children[k].querySelector('.trc-s')); if(!el || !bk) return;
  const c = bk.chaps[k], n = count(k), now = tq.job && tq.job.ch === k; let p = n.all ? n.done / n.all : 1;
  if(now) p += tq.part * tq.job.idx.reduce((s, i) => s + bk.paras[i].m.length, 0) / Math.max(1, n.all);
  const pct = Math.min(99, Math.floor(p * 100)), left = chapterLeft(k);
  el.classList.toggle('now', !!now);
  el.textContent = now ? '옮기는 중 ' + pct + '%' : left ? (tq.on && sel.has(c.a) ? '기다리는 중' : n.done ? pct + '%까지 옮김' : n.all.toLocaleString() + '자') : [pos && pos.c === c.a ? '읽던 곳' : '', n.fail ? n.fail + '곳은 원문' : ''].filter(Boolean).join(' · ');
}
function name(){ if(bk) $('#trName').textContent = bk.trTitle ? bk.trTitle + ' · ' + bk.title : bk.title; }
function info(){
  if(!bk) return; const done = bk.chaps.filter((c, k) => !chapterLeft(k)).length, cuts = bk.paras.filter(p => p.cut).length;
  $('#trInfo').textContent = '모두 ' + bk.chaps.length + '장' + (done ? ' · 옮긴 장 ' + done : '') + ' · 원문 ' + counts().all.toLocaleString() + '자';
  $('#trCutBtn').hidden = !cuts; $('#trCutBtn').textContent = '뺀 글 ' + cuts + '줄';
}
function foot(){
  if(!bk) return;
  const st = $('#trStat'), act = $('#trAct'), g = $('#trGo'), any = firstDone() >= 0;
  st.className = ''; act.hidden = true; g.disabled = false; g.onclick = go;
  if(tq.on){
    const wait = [...sel].filter(a => !tq.job || bk.chaps[tq.job.ch].a !== a).length;
    st.className = 'busy'; st.textContent = tq.job ? '옮기는 중 · ' + nameOf(tq.job.ch) + (wait ? ' · 남은 장 ' + wait : '') : '옮기는 중…';
    g.textContent = '멈추기'; g.onclick = stopNow; return;
  }
  g.textContent = sel.size ? sel.size + '장 번역' : '번역'; g.disabled = !sel.size;
  if(tq.err){
    st.className = 'err'; st.textContent = AI.errorText(tq.err); g.textContent = '다시';
    if(['no_key', 'no_model', 'auth', 'model'].includes(tq.err.code)){ act.hidden = false; act.textContent = '설정 열기'; act.onclick = openSettings; }
    return;
  }
  if(sel.size){
    let n = 0, req = 0; bk.chaps.forEach((c, k) => { if(!sel.has(c.a)) return; const x = count(k), m = x.all - x.done; n += m; req += Math.ceil(m / TARGET); });
    st.textContent = '원문 ' + n.toLocaleString() + '자 · 요청 ' + req + '번쯤'; return;
  }
  st.textContent = tq.note || (any ? '✓가 붙은 장을 누르면 읽거나 고칠 수 있습니다.' : '옮길 장을 고르세요.');
  if(any){ act.hidden = false; act.textContent = '원고 열기'; act.onclick = () => edit(null); }
}
$('#trEvery').onchange = () => { if(!bk) return; const on = $('#trEvery').checked; bk.chaps.forEach((c, k) => { if(on && chapterLeft(k)) sel.add(c.a); else if(!on && !(tq.job && tq.job.ch === k)) sel.delete(c.a); }); tq.note = ''; if(!tq.on) tq.err = null; rows(); foot(); };

/* 뺀 글: 되살리면 그 문단이 든 장은 아직 옮기지 않은 것이 된다 */
$('#trCutBtn').onclick = () => {
  if(!bk) return; const rec = bk;
  A.openCut(bk.paras.map((p, i) => ({i, w: p.cut, t: plain(p.m)})).filter(c => c.w), cs => {
    if(bk !== rec) return false;
    for(const c of cs){ delete bk.paras[c.i].cut; bk.paras[c.i].keep = 1; }
    pageMarks(bk.paras, bk.title, bk.author); groups(); bk.chaps = chaptersOf(bk.paras); save(); rows(); info(); foot(); return true;
  });
};
/* 이름 표기 */
$('#trGlBtn').onclick = () => { if(!bk) return; $('#trGl').value = bk.gloss; $('#trDlg').hidden = false; };
function closeDlg(){ $('#trDlg').hidden = true; }
$('#trDlgClose').onclick = closeDlg;
$('#trDlg').addEventListener('click', e => { if(e.target.id === 'trDlg') closeDlg(); });
$('#trGl').addEventListener('input', () => { if(bk){ bk.gloss = $('#trGl').value; bk.glossAt = Date.now(); saveSoon(); } });

/* 설정(lightning) 창을 번역 화면 위로 */
function openSettings(){
  reader.classList.add('under');
  $('#setBtn').click();
  const ai = $('#setAi'); if(ai) ai.open = true;
  const dlg = $('#aiDlg');
  const ob = new MutationObserver(() => {
    if(!dlg.hidden) return;
    ob.disconnect(); reader.classList.remove('under');
    if(bk && AI.hasKey() && AI.model()) tq.err = null;
    foot();
  });
  ob.observe(dlg, {attributes: true, attributeFilter: ['hidden']});
}

/* v86까지는 문단 끝에 붙어 온 '#표기 …'가 번역문에 남았다. 떼어 내고 표기는 표기표로(작가가 고친 문단은 그대로) */
function cleanTr(){
  let gl = [], tone = [], n = 0;
  for(const i of Object.keys(bk.tr)){
    const v = bk.tr[i]; if(typeof v !== 'string' || bk.ed[i] || v.indexOf('#') < 0) continue;
    const c = cutMeta(v); if(!c.metas.length) continue;
    for(const mt of c.metas){ if(mt.kind === '말투') tone = tone.concat(pairs(mt.body)); else if(mt.kind === '표기') gl = gl.concat(pairs(mt.body)); }
    if(c.text) bk.tr[i] = c.text; else delete bk.tr[i];
    touch(i); n++;
  }
  if(n) addGloss(gl, tone);
  return n;
}
/* ================= 열기 · 닫기 ================= */
const wait = t => { $('#trWait').textContent = t; $('#trWait').hidden = !t; $('#trBody').hidden = !!t; };
function shell(title){
  if(tq.ctl) tq.ctl.abort();
  bk = null; sel.clear(); openRow = null; pos = null; list.textContent = '';
  W.closePops(); $('#toast').hidden = true; closeDlg();
  $('#trName').textContent = title; $('#trStat').textContent = ''; $('#trStat').className = ''; $('#trAct').hidden = true; $('#trGo').disabled = true; $('#trGo').textContent = '번역';
  wait('여는 중…');
  reader.hidden = false; $('#trScroll').scrollTop = 0; $('#trScroll').focus({preventScroll: true});
  if(narrow()) $('#app').classList.remove('drawer');
}
/* 다른 기기가 같은 책에 더한 번역을 지금 화면의 기록에 합친다(library.js가 부른다) */
function mergeOpen(remote){
  if(!bk || !remote || remote.id !== bk.id) return false;
  const m = L.mergeTr(bk, remote);
  for(const k of ['tr', 'ed', 'fail', 'ts', 'gloss', 'glossAt', 'trTitle', 'ms']) if(m[k] !== undefined) bk[k] = m[k];
  cleanTr();
  bk.chaps.forEach((c, k) => { if(!chapterLeft(k)) sel.delete(c.a); });
  if(!$('#trDlg').hidden && document.activeElement !== $('#trGl')) $('#trGl').value = bk.gloss;
  name(); info(); rows(); foot(); save();
  return true;
}
function start(rec, at, from){
  bk = rec;
  for(const k of ['tr', 'ed', 'fail', 'tries', 'ts']) if(!bk[k] || typeof bk[k] !== 'object') bk[k] = {};
  bk.gloss = bk.gloss || ''; bk.trTitle = bk.trTitle || ''; delete bk.all;
  cleanTr();
  if(from && from !== rec && from.paras.length === bk.paras.length){   // 같은 글이라 문단 순서도 같다
    bk.paras.forEach((p, i) => { const q = from.paras[i]; for(const k of ['k', 'kt', ...AE]){ if(k === 'cut' && p.keep) continue; if(q[k]) p[k] = q[k]; else delete p[k]; } });
    bk.ae = from.ae || 0;
  }
  if(!bk.ae){   // 옛 판에서 연 책, TXT·DOCX: 글로만 가려낸다
    if(!marked(bk.paras)) bk.paras.forEach(p => { if(!p.s && titleLine(plain(p.m))) p.h = 1; });
    A.of({paras: bk.paras.map(p => ({runs: fromMarkup(p.m), chap: !!(p.c || p.h), sep: !!p.s, k: p.k, kt: p.kt}))}).forEach((act, i) => { const p = bk.paras[i]; if(p.keep) act.cut = ''; tag(p, act); });
    bk.ae = 1;
  }
  pageMarks(bk.paras, bk.title, bk.author); groups();
  bk.chaps = chaptersOf(bk.paras);
  Object.assign(tq, {on: false, err: null, limit: 0, fails: 0, did: 0, note: '', part: 0});
  bk.chaps.forEach((c, k) => { const n = count(k); if(n.done && chapterLeft(k)) sel.add(c.a); });   // 옮기다 만 장은 골라 둔다
  pos = at && at.c != null ? at : null;
  if(at && at.p != null){ const c = bk.chaps.find(x => at.p < x.b); if(c) pos = {c: c.a, o: 0, f: 0}; }   // 옛 판의 읽던 자리
  L.live = {id: bk.id, merge: mergeOpen, gone(){ close(true); toast('다른 기기에서 이 책을 서재에서 지웠습니다', 5000); }};
  wait(''); name(); info(); rows(); foot(); save();
  const first = bk.chaps.findIndex((c, k) => chapterLeft(k)); if(first > 3 && list.children[first]) list.children[first - 2].scrollIntoView({block: 'start'});
}
async function openFile(f){
  shell(f.name);
  try{
    const say = (i, n) => { if(n > 20 && i % 10 === 0) wait('PDF에서 글을 뽑는 중… ' + i + ' / ' + n + '쪽'); };
    let from = await loadSource(f, say), id = await hashOf(from);
    if(!from.paras.some(p => !p.s && p.m.trim())) throw new Error('empty');
    if(from.seg === 2 && !(await L.meta(id)) && (await L.metas()).some(m => m.type === 'tr' && m.title === from.title)){   // 옛 방식으로 읽어 옮기던 책이면 그쪽을 잇는다
      const s0 = await loadSource(f, say, true), id0 = await hashOf(s0); if(await L.meta(id0)){ from = s0; id = id0; }
    }
    const m = await L.meta(id);
    let rec = await L.trGet(id); if(!rec && m && m.stub) rec = await L.trFetch(id).catch(() => null);   // 다른 기기에서 옮기던 책
    if(reader.hidden) return;
    start(rec || Object.assign(from, {id, name: f.name, trTitle: '', gloss: '', glossAt: 0}), m && m.pos, from);
  }catch(e){ if(!reader.hidden){ if(!e || !e.message || e.message.length > 40) console.warn(e); wait(B.errText(e)); } }
}
async function openSaved(id){
  shell('…');
  let rec = await L.trGet(id), err = null;
  if(!rec){ wait('드라이브에서 받는 중…'); try{ rec = await L.trFetch(id); }catch(e){ err = e; } }
  if(reader.hidden) return;
  if(!rec){ wait(err && err.code === 'network' ? '인터넷에 연결된 뒤 드라이브에서 받을 수 있습니다.' : err && err.code === 'auth' ? '드라이브 연결이 만료되었습니다. 원고 메뉴의 동기화 단추를 눌러 다시 연결한 뒤 다시 열어 주세요.' : '이 책의 번역 기록을 찾지 못했습니다.'); return; }
  const m = await L.meta(id);
  start(rec, m && m.pos);
}
function close(quiet){
  if(reader.hidden) return;
  clearTimeout(saveT); const on = tq.on;
  if(!quiet) save();
  tq.on = false; if(tq.ctl) tq.ctl.abort();
  bk = null; L.live = null; list.textContent = '';
  closeDlg(); reader.hidden = true; reader.classList.remove('under');
  if(on) toast('번역을 멈췄습니다. 불러오기 메뉴의 「이어 읽기」에서 열면 이어집니다', 5000);
  saveP.then(() => { L.soon(1500); L.render(); });
  if(!narrow()) $('#paper').focus({preventScroll: true});
}
$('#trClose').onclick = () => close();
$('#trIn').onchange = () => { const f = $('#trIn').files[0]; $('#trIn').value = ''; if(f) openFile(f); };
$('#trBtn').addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); $('#trIn').click(); } });

/* ================= 키 ================= */
window.addEventListener('keydown', e => {
  if(reader.hidden || e.defaultPrevented || reader.classList.contains('under') || !$('#drvDlg').hidden || !$('#cutDlg').hidden || !$('#reader').hidden) return;
  if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); if(!$('#trDlg').hidden) closeDlg(); else close(); return; }
  if(e.ctrlKey || e.metaKey){   // 번역 화면에서는 편집 단축키가 뒤의 원고에 닿지 않게. 찾기(Ctrl+F)는 브라우저 것을 쓴다
    if(/^f$/i.test(e.key)) e.stopPropagation();
    else if(e.key === 'Enter' || /^s$/i.test(e.key)){ e.preventDefault(); e.stopPropagation(); }
    else if(/^[zybi]$/i.test(e.key)){ e.stopPropagation(); if(e.target.id !== 'trGl') e.preventDefault(); }
  }
}, true);

window.__tr = {openFile, openSaved, close, _: {loadSource, hashOf, toMarkup, fromMarkup, txtBook, chaptersOf, parseOut, cutMeta, trOf: i => trOf(i), buildPrompt: j => buildPrompt(j), chunkOf: (c, l) => chunkOf(c, l), chapParas: k => chapParas(k), stack, put, state: () => ({bk, sel, tq, pos})}};
})();
