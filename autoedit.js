/* 라이트닝 라이트 — 자동편집 (작가 요청 2026-12-30 「소설 원고를 쓰듯이 장 구분만 깔끔하게」)
   PDF·EPUB에서 뽑은 문단 가운데 책 만드느라 붙은 것(안내·판권·차례·속표지·지은이 소개·광고·각주·쪽 번호)을 가려 빼고,
   장 제목과 문단만 남긴다. AI를 쓰지 않고 규칙으로만 하며, 남긴 문단의 글은 고치지 않는다(각주를 가리키는 번호만 지운다).
   - 편집으로 불러오기·전자책으로 변환(「깔끔하게」)·여러 편 묶기·오디오북(books.js)과 번역(translate.js)이 함께 쓴다. HWP·DOCX·TXT 원고에는 쓰지 않는다
   - 뺀 글은 이유와 함께 남겨 두었다가 「뺀 글」 창에서 있던 자리로 되살린다. 원고에는 이 기기의 기록 칸 cut에 둔다(드라이브로는 보내지 않는다)
   window.__auto = {run, of, title, openCut, cutBrief} */
(() => {
'use strict';
const W = window.__wongo, B = window.__books;
if(!W || !B || typeof document === 'undefined') return;
const $ = s => document.querySelector(s), paraText = B.paraText;
const squash = t => String(t).replace(/[\s\u00a0\u2000-\u200b\u3000]+/g, ' ').trim(), norm = t => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/* ================= 장 제목 알아보기 ================= */
const RN = '(?=[ivxlcdm])m{0,4}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})';   // 로마 숫자 꼴만
const NUMW = '(?:\\d{1,3}|' + RN + '|(?:the\\s+)?(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)';
const EN_NO = new RegExp('^(?:chapter|book|part|volume|stave|canto|letter|act|scene|section|chapitre|kapitel|cap[ií]tulo|capitolo)\\s+' + NUMW + '[.:]?$', 'i');
const EN = new RegExp(EN_NO.source.replace('[.:]?$', '') + '\\s*[.:\\-–—]+\\s*\\S.*$', 'i');
const EN_NAME = /^(prologue|epilogue|preface|foreword|introduction|afterword|interlude|author[’']s note|translator[’']s note|a note from the author|acknowledge?ments?)[.:]?$/i;
const UNIT = '[장부막편화권]', KO_NO = new RegExp('^(제\\s*)?(\\d{1,3}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]+)\\s*(' + UNIT + ')[.:]?$'), KO = new RegExp('^(제\\s*)?(\\d{1,3})\\s*(' + UNIT + ')[\\s.:,·\\-–—|]+\\S.{0,45}$'), KO_JE = new RegExp('^제\\s*[일이삼사오육칠팔구십]{1,3}\\s*' + UNIT + '([\\s.:].{0,45})?$');
const KO_NAME = /^(프롤로그|에필로그|서장|종장|서문|머리말|들어가며|들어가는 말|나가며|나오며|막간|(작가|지은이|옮긴이|글쓴이|저자|역자|엮은이)의 말|(작가|저자|옮긴이|역자) (후기|노트)|작품 해설|해설|발문|추천의 말|추천사|감사의 말)([\s]*[:.\-–—|][\s]*\S.{0,40})?$/;
const BARE = /^[\[(<〈\-–— ]*(\d{1,3})[\])>〉.\-–— ]*$/, ROMAN = /^([IVXLC]{1,7})\.?$/, LISTY = /^(\d{1,3})[.)]\s*\S.{0,40}$/;
const SENT = /[.?!。…⋯”’"'」』]$/;   // 문장처럼 맺은 줄
const roman = s => { const R = {I: 1, V: 5, X: 10, L: 50, C: 100}; let n = 0; if(!new RegExp('^' + RN + '$', 'i').test(s)) return 0; for(let k = 0; k < s.length; k++) n += R[s[k]] < (R[s[k + 1]] || 0) ? -R[s[k]] : R[s[k]]; return n; };
/* 제목 꼴: no 번호만(「1장」「CHAPTER I」), full 번호와 이름, name 정해진 이름. sure: 번호가 이어지는지 보지 않아도 되는 꼴 */
function title(t){
  let m; if(!t || t.length > 90) return null;
  if(KO_NAME.test(t) || EN_NAME.test(t)) return {k: 'name', sure: true};
  if((m = t.match(KO_NO))) return {k: 'no', n: +m[2] || 0, u: m[3], sure: !!m[1] || !+m[2]};
  if(KO_JE.test(t)) return {k: /[장부막편화권]$/.test(t) && t.length < 8 ? 'no' : 'full', sure: true};
  if((m = t.match(KO)) && (m[1] || !SENT.test(t))) return {k: 'full', n: +m[2], u: m[3], sure: !!m[1]};
  if(EN_NO.test(t)) return {k: 'no', sure: true};
  if(EN.test(t) && t.length <= 80) return {k: 'full', sure: true};
  return null;
}
/* 하나씩 늘어 가는 번호끼리 묶는다(부가 바뀌며 1부터 다시 시작해도 된다) */
function runsOf(items){
  const runs = [];
  for(const it of items){ let r = null; for(const x of runs) if(x[x.length - 1].n + 1 === it.n) r = x; if(r) r.push(it); else runs.push([it]); }
  return runs;
}

/* ================= 빼는 글 가려내기 =================
   L: [{i, t 글, sep, chap 원본의 제목 꼴, k 장 시작, pg 구텐베르크 안내, fn 각주 문단, nr 각주 번호 자리, gp 앞에 빈 줄, fl EPUB 파일 번호,
        pi·pz 시작·끝 쪽, y·ye 첫 줄·끝 줄 높이, sz 본문 대비 크기, raw 원래 글, img}]
   → 문단마다 cut(뺀 이유)·head(장 제목)·gap(빈 줄)·join(각주 때문에 끊긴 앞 문단에 이음)·del(지울 각주 번호 자리)을 단다 */
const LEGAL = /ISBN|ⓒ|©|\(c\)\s*\d{4}|copyright|all rights reserved|초판|\d\s*쇄|펴낸\s*(이|곳)|지은이|옮긴이|글쓴이|출판\s*등록|등록\s*번호|판권|발행\s*(인|처|일)|인쇄|편집\s*[:|]?\s*[가-힣]|제작|마케팅|published by|publisher|library of congress|printed in|first (published|edition)|전화\s*[:|]?\s*\(?0\d|팩스|www\.|https?:|@[a-z]/i;
const LEGAL_S = /ISBN|ⓒ|©|\(c\)\s*\d{4}|copyright|all rights reserved|초판|\d\s*쇄|펴낸\s*(이|곳)|출판\s*등록|발행\s*(인|처|일)|library of congress|first (published|edition)/i;   // 이 가운데 하나는 있어야 판권
const LEGAL_T = /^(판권( 정보| 면)?|간기|copyright( page| notice)?|colophon|imprint)$/i, TOC_T = /^(차\s*례|목\s*차|(table of |brief )?contents)[.:]?$/i, INDEX_T = /^(찾아보기|색인|index)[.:]?$/i, NOTES_T = /^(주|주석|미주|후주|각주|역주|notes|end ?notes|foot ?notes)[.:]?$/i;
const ADS_T = /^(also by|other books by|books by|by the same author|more (books )?from|about the publisher|newsletter|praise for|advance praise)\b/i;
const BIO_T = /^((지은이|저자|작가|글쓴이|옮긴이|역자)(\s*소개|\s+(?!노트|후기|인터뷰|서문)[가-힣]{2,5}(\s*\(.*\))?)?|about the (author|translator|illustrator)s?)[.:]?$/i;
const TITLE_T = /^((half |full )?title ?page|cover( page)?|표지|속표지)$/i;
const DOTS = /[.·…‥]{4,}\s*\d{0,4}$|\S\s+\d{1,3}$/, PRICE = /(값|정가)\s*[\d,]+\s*원|[\d,]{4,}\s*원$/, DEDI = /(에게|께|바칩니다|바친다|드립니다)[.]?$|^(to|for|in memory of)\s/i;
const NOTE_P = /^(?:\[(\d{1,3})\]|(\d{1,3})\s*[).]?(?=[\s가-힣“‘"'「『A-Za-z])|([*＊†‡]{1,3}))\s*/;
const tocky = t => (t.match(/[.·…‥]{4,}/g) || []).length > 1 || t.length > 100 && (t.match(/(^|\s)\d{1,3}(?=\s|$)/g) || []).length >= Math.max(4, t.length / 40);   // 차례 줄들이 한 문단으로 뭉친 것
const bare = t => norm(t.replace(/[\s.·…‥]+\d{1,4}$/, ''));
function mark(L){
  const cut = (p, why) => { if(!p.cut) p.cut = why; }, on = p => !p.cut && !p.img, pdf = L.some(p => p.pi >= 0);
  for(const p of L){ p.cut = ''; p.head = false; p.gap = false; p.join = false; p.del = null; if(p.pg) cut(p, '안내'); }
  // 덩어리: PDF는 쪽, EPUB은 파일과 장
  const G = []; let g = null;
  for(const p of L){
    if(p.cut) continue;
    if(!g || (pdf ? g.pi !== p.pi : p.fl !== g.fl || (p.k || p.chap) && !g.ps.every(q => q.chap))) G.push(g = {pi: p.pi, fl: p.fl, ps: []});
    g.ps.push(p); p.g = g;
  }
  const headN = new Map(); for(const p of L) if(on(p) && p.t.length < 100 && (p.chap || title(p.t))) headN.set(bare(p.t), (headN.get(bare(p.t)) || new Set()).add(p.g));
  G.forEach((g, gi) => {
    const ps = g.ps.filter(p => p.t && !p.img), s = ps.map(p => p.t); if(!s.length) return;
    const all = s.join(' ').length, legal = s.filter(t => LEGAL.test(t)).length, kill = why => g.ps.forEach(p => cut(p, why));
    const lab = squash((g.ps.find(p => p.kt) || {}).kt || ''), is = re => re.test(s[0]) || re.test(lab);   // 책 차례에 적힌 이름(「Copyright Page」)도 본다
    if(is(LEGAL_T) && all < 6000 || legal >= 2 && legal >= s.length * 0.25 && all < 4000 && s.some(t => LEGAL_S.test(t))) return kill('판권');
    const at = s.findIndex(t => TOC_T.test(t));
    if(at >= 0 && at <= 2){   // 차례: 제목 줄부터, 첫 항목이 다시 나오거나 긴 문단이 나오기 전까지
      const first = bare(s[at + 1] || ''); let z = at + 1;
      while(z < s.length && !(z > at + 1 && bare(s[z]) === first) && (tocky(s[z]) || s[z].length < 130 && !(s[z].length > 60 && SENT.test(s[z])))) z++;
      for(let k = at; k < z; k++) cut(ps[k], '차례'); g.toc = true; return;
    }
    const short = s.every(t => t.length <= 120), hits = s.filter(t => { const w = headN.get(bare(t)); return w && [...w].some(x => x !== g); }).length;
    if(short && (s.length >= 3 && s.filter(t => DOTS.test(t)).length >= s.length * 0.7 || s.length >= 3 && hits >= 3 && hits >= s.length * 0.6 || G[gi - 1] && G[gi - 1].toc && s.length >= 2 && hits >= s.length * 0.6)){ g.toc = true; return kill('차례'); }
    if(s.filter(t => PRICE.test(t)).length >= 2 && all < 6000 || is(ADS_T) && all < 8000) return kill('책 광고');
    if(is(BIO_T) && all < 2500 && s.length > 1 && !LEGAL_T.test(s[1])) return kill('지은이 소개');
    if(TITLE_T.test(lab) && all < 400) return kill('속표지');
  });
  // 찾아보기·미주: 제목부터 다음 제목 앞까지
  L.forEach((p, i) => {
    if(!on(p) || !(INDEX_T.test(p.t) || NOTES_T.test(p.t))) return;
    let z = i + 1; while(z < L.length && !(L[z].chap && !BARE.test(L[z].t)) && !title(L[z].t)) z++;
    const q = L.slice(i + 1, z).filter(on); if(q.length < 2) return;
    const ok = NOTES_T.test(p.t) ? q.filter(x => NOTE_P.test(x.t) || x.fn).length >= q.length * 0.5 : q.filter(x => /\d$/.test(x.t)).length >= q.length * 0.5;
    if(ok) for(let k = i; k < z; k++) cut(L[k], NOTES_T.test(p.t) ? '각주' : '찾아보기');
  });

  // 장 제목
  const len = [0]; L.forEach((p, i) => { len[i + 1] = len[i] + (p.cut ? 0 : p.t.length); });
  const item = (i, n, u) => ({i, n, u}), ko = [], bn = [], ls = [];
  L.forEach((p, i) => {
    if(!on(p) || p.sep) return; const t = title(p.t);
    if(p.chap || t && t.sure) p.head = true;
    else if(t) ko.push(item(i, t.n, t.u));
    const b = p.t.match(BARE), r = p.t.match(ROMAN), l = p.t.match(LISTY);
    if(b) bn.push(item(i, +b[1])); else if(r && roman(r[1])) bn.push(item(i, roman(r[1]))); else if(l && !p.chap && !SENT.test(p.t)) ls.push(item(i, +l[1]));
  });
  for(const u of new Set(ko.map(x => x.u))) for(const r of runsOf(ko.filter(x => x.u === u))) { const no = r.every(x => title(L[x.i].t).k === 'no'); if(r.length >= 3 || r.length === 2 && (no || r[0].n === 1) || no && r[0].n === 1) r.forEach(x => { L[x.i].head = true; }); }
  for(const r of runsOf(bn)){
    const paged = pdf && r.length >= 4 && r.slice(1).filter((x, k) => L[x.i].pi - L[r[k].i].pi === 1).length >= (r.length - 1) * 0.8;
    if(paged || !pdf && r.length >= 10 && r[0].n > 1 && !L[r[0].i].chap && (len[r[r.length - 1].i] - len[r[0].i]) / (r.length - 1) < 2200){ r.forEach(x => { L[x.i].head = false; cut(L[x.i], '쪽 번호'); }); continue; }
    if(r.length >= 3 || r.length === 2 && r[0].n === 1) r.forEach(x => { L[x.i].head = true; });
  }
  for(const r of runsOf(ls)) if(r.length >= 3 && r[0].n === 1 && r.slice(1).every((x, k) => len[x.i] - len[r[k].i] > 400)) r.forEach(x => { L[x.i].head = true; });

  // 첫 장 앞의 속표지·헌사. 긴 글(제사·추천사)은 둔다
  const long = p => p.t.length > 80 || p.t.length > 40 && SENT.test(p.t);
  const led = i => { for(let k = i + 1, n = 0; k < L.length && n < 4; k++){ const q = L[k]; if(!on(q) || q.sep) continue; if(q.head && title(q.t)) return false; if(q.head) continue; if(long(q) || SENT.test(q.t) && q.t.length > 12) return true; n++; } return false; };
  const first = L.findIndex((p, i) => on(p) && p.head && (title(p.t) || BARE.test(p.t) || ROMAN.test(p.t) || led(i))), body = L.findIndex(p => on(p) && !p.head && !p.sep && long(p));
  let end = first >= 0 ? (body >= 0 ? Math.min(first, body) : first) : 0;
  if(first < 0 && body > 0){ end = body; while(end > 0 && (pdf ? L[end - 1].pi === L[body].pi : L[end - 1].fl === L[body].fl)) end--; }
  for(let i = 0; i < end; i++){
    const p = L[i]; if(p.img){ p.cut = p.cut || '속표지'; continue; } if(p.cut) continue;
    if(p.sep || !SENT.test(p.t) && p.t.length < 80 && !(/^[-–—―]/.test(p.t) && i && on(L[i - 1]))) cut(p, DEDI.test(p.t) && p.t.length < 40 ? '헌사' : '속표지');
  }

  // 각주: EPUB은 책이 각주라고 적어 둔 것, PDF는 쪽 아래의 작은 글자
  const notes = [];
  if(pdf) L.forEach((p, i) => {
    if(!on(p) || p.head || p.sz >= 0.86) return;
    const m = p.t.match(NOTE_P); let prev = i - 1; while(prev >= 0 && L[prev].img) prev--;
    const tail = prev >= 0 && L[prev].cut === '각주' && L[prev].pz === p.pi;
    if(!m && !tail) return;
    for(let k = i + 1; k < L.length && L[k].pi === p.pi; k++) if(on(L[k]) && L[k].sz >= 0.9) return;   // 밑에 본문이 이어지면 각주가 아니다
    cut(p, '각주'); if(m) notes.push({pi: p.pi, m: m[1] ? '[' + m[1] + ']' : m[2] ? m[2] : m[3], par: !!m[2] && p.t[m[2].length] === ')'});
  });
  else L.forEach(p => { if(on(p) && (p.fn || p.nr && p.nr[0] && p.nr[0][0] === 0 && p.raw.length > p.nr[0][1] + 3)) cut(p, '각주'); });
  // 본문에 붙은 각주 번호
  if(pdf) for(const n of notes){
    const pat = n.par ? n.m + ')' : n.m; let best = null;
    for(const p of L){
      if(!on(p) || p.head || p.pi > n.pi || p.pz < n.pi) continue;
      for(let k = p.raw.indexOf(pat); k >= 0; k = p.raw.indexOf(pat, k + 1)){
        const a = p.raw[k - 1] || ' ', b = p.raw[k + pat.length] || ' ';
        if(/[\s\d(\[]/.test(a) || /[.,]/.test(a) && /\d/.test(p.raw[k - 2] || '') || /[\dA-Za-z)]/.test(b)) continue;
        if((p.del || []).some(d => k < d[1] && k + pat.length > d[0])) continue;
        const s = (/[.?!”’"',다]/.test(a) ? 0 : 1) + (/\s/.test(b) ? 0 : 0.5); if(!best || s < best.s) best = {p, k, s};
      }
    }
    if(best) (best.p.del || (best.p.del = [])).push([best.k, best.k + pat.length]);
  }
  else if(L.some(p => p.cut === '각주')) for(const p of L) if(on(p) && p.nr) p.del = p.nr.map(r => [r[0], r[0] + r[1]]);

  // 각주·쪽 번호 때문에 끊긴 문단 잇기, 띄운 자리(장면이 바뀌는 빈 줄)
  let last = null, broke = false; const gaps = [], keep = [];
  for(const p of L){
    if(p.img) continue; if(p.cut){ if(/각주|쪽 번호/.test(p.cut)) broke = true; continue; }
    if(broke && last && !last.head && !last.sep && !p.head && !p.sep && pdf && !/[.?!。…⋯”"’'」』)\]:]$/.test(last.t)) p.join = true;
    if(last && !p.join && !p.head && !last.head && !p.sep && !last.sep){ keep.push(p); if(pdf){ if(last.pz === p.pi && last.ye > p.y) gaps.push([p, last.ye - p.y]); } else if(p.gp) p.gap = true; }
    last = p; broke = false;
  }
  if(pdf && gaps.length){ const s = gaps.map(x => x[1]).sort((a, b) => a - b), base = s[Math.floor(s.length * 0.3)]; for(const [p, d] of gaps) if(d > base * 1.6) p.gap = true; }
  if(keep.filter(p => p.gap).length > keep.length * 0.25) keep.forEach(p => { p.gap = false; });   // 문단마다 띄운 책
  return L;
}

/* ================= 문단에서 글자 빼기 · 이어 붙이기 ================= */
function snip(runs, del){
  if(!del || !del.length) return runs; let o = 0;
  const out = runs.map(r => { let t = ''; for(const c of r.t){ if(!del.some(d => o >= d[0] && o < d[1])) t += c; o += c.length; } return Object.assign({}, r, {t}); }).filter(r => r.t);
  for(let k = 0; k < out.length; k++){ out[k].t = out[k].t.replace(/ {2,}/g, ' '); if(k && /\s$/.test(out[k - 1].t)) out[k].t = out[k].t.replace(/^ /, ''); }
  if(out.length) out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, '');
  return out;
}
const flat = rs => rs.map(r => r.t).join('');
function glue(a, b, j){   // j: PDF의 줄 잇기(books.js). 낱말 가운데에서 끊겼으면 붙여 쓴다
  const x = a.map(r => Object.assign({}, r)), y = b.map(r => Object.assign({}, r)), s = flat(x), t = flat(y), w = j ? j(s, t) : s + ' ' + t;
  if(w.length < s.length + t.length) x[x.length - 1].t = x[x.length - 1].t.slice(0, -1); else if(w.length > s.length + t.length) x[x.length - 1].t += ' ';
  return x.concat(y);
}

/* ================= 책 한 권 → 원고 꼴 ================= */
function listOf(bk, lay){
  const body = lay && lay.body;
  return bk.paras.map((p, i) => {
    const raw = p.img ? '' : paraText(p), t = squash(raw), ln = p.ln && p.ln.length ? p.ln : null, z = ln && ln[ln.length - 1];
    return {i, p, raw, t, img: !!p.img, sep: !p.img && (!!p.sep || !!t && W.sceneRe.test(t)), chap: !!(p.chap || p.h), k: !!p.k, kt: p.kt || '', pg: !!p.pg, fn: !!p.fn, nr: p.nr, gp: !!p.gp, fl: p.fl || 0,
      pi: ln ? ln[0].pi : -1, pz: z ? z.pi : -1, y: ln ? ln[0].l.y : 0, ye: z ? z.l.y : 0, sz: ln && body ? ln.reduce((s, x) => s + x.l.size, 0) / ln.length / body : 1};
  });
}
/* run: {L, back(i) 되살리기, build() → {paras, cuts}}. pics: 본문 그림을 남긴다(PDF) */
function run(bk, lay, opt){
  const L = mark(listOf(bk, lay)), join = lay && lay.join, pics = !!(opt && opt.pics);
  L.forEach((p, i) => { if(p.img && !p.cut && p.pi < 0){ const q = L.slice(i + 1).find(x => !x.img); if(q && q.cut && q.cut !== '각주') p.cut = q.cut; } });
  return {L, join, back(i){ L[i].cut = ''; L[i].kept = true; }, build(){
    const paras = [], cuts = []; let last = null, prevT = '';
    const wait = []; const seen = t => { for(const c of wait) c.n = t.slice(0, 60); wait.length = 0; };
    for(const p of L){
      if(p.img){ if(pics && !p.cut) paras.push(last = {runs: [], chap: false, sep: false, img: p.p.img}); continue; }
      if(!p.t) continue;
      if(p.cut){ const c = {i: p.i, w: p.cut, t: p.t.slice(0, 2000), p: prevT.slice(0, 60), n: ''}; if(p.chap) c.h = 1; cuts.push(c); wait.push(c); continue; }
      seen(p.t);
      if(p.sep){ if(last && !last.sep && !last.chap) paras.push(last = {runs: [{t: '* * *', b: false, i: false}], chap: false, sep: true}); continue; }
      const runs = snip(p.p.runs, p.del); prevT = p.t;
      if(p.head){
        const lt = last && last.chap && !last.done ? squash(paraText(last)) : '', a = lt && title(lt), b = title(p.t);   // 「1장」 + 「수리공」, 「CHAPTER I」 + 「The Boy」
        if(lt && (a && a.k === 'no' || BARE.test(lt) || ROMAN.test(lt)) && !(b && b.k !== 'name') && !BARE.test(p.t)){ last.runs = [{t: lt + ' ' + p.t, b: false, i: false}]; last.done = true; continue; }
        paras.push(last = {runs: [{t: p.t, b: false, i: false}], chap: true, sep: false}); continue;
      }
      if(p.join && last && !last.chap && !last.sep && !last.img){ last.runs = glue(last.runs, runs, join); continue; }
      if(p.gap && !p.kept) paras.push({runs: [], chap: false, sep: false, gap: true});
      paras.push(last = {runs, chap: false, sep: false});
    }
    while(paras.length && (paras[paras.length - 1].sep || paras[paras.length - 1].gap)) paras.pop();
    paras.forEach(p => { delete p.done; });
    return {paras, cuts};
  }};
}
/* 번역(translate.js): 문단 번호는 그대로 두고 문단마다 할 일만. ps: [{m, c, s, h, k}]만 있는 옛 기록은 lay 없이 글로만 본다 */
const of = (bk, lay) => mark(listOf(bk, lay)).map(p => ({cut: p.cut, head: p.head, gap: p.gap, join: p.join, runs: p.del ? snip(p.p.runs, p.del) : null}));

/* ================= 「뺀 글」 창 ================= */
const cutBrief = cs => { const m = new Map(); for(const c of cs) if(!c.ok) m.set(c.w, (m.get(c.w) || 0) + 1); return [...m.keys()].join('·'); };
let cutNow = null;
/* items: [{w 이유, t 글, ok 되살렸나}], back(항목들): 되살린다(참을 돌려주면 표시) */
function openCut(items, back){
  cutNow = {items, back}; drawCut(); $('#cutDlg').hidden = false; $('#cutBody').scrollTop = 0;
}
function drawCut(){
  const box = $('#cutList'), {items, back} = cutNow, groups = new Map(); box.textContent = '';
  for(const c of items){ if(!groups.has(c.w)) groups.set(c.w, []); groups.get(c.w).push(c); }
  const act = async cs => { cs = cs.filter(c => !c.ok); if(!cs.length) return; if(await back(cs)) cs.forEach(c => { c.ok = 1; }); if(cutNow && !$('#cutDlg').hidden){ const y = $('#cutBody').scrollTop, op = [...box.querySelectorAll('details')].map(d => d.open); drawCut(); [...box.querySelectorAll('details')].forEach((d, i) => { d.open = op[i]; }); $('#cutBody').scrollTop = y; } };
  const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'lnk'; b.textContent = t; b.onclick = e => { e.preventDefault(); f(); }; return b; };
  for(const [w, cs] of groups){
    const d = document.createElement('details'), s = document.createElement('summary'), ol = document.createElement('ol'), left = cs.filter(c => !c.ok).length;
    d.open = cs.length <= 12; s.innerHTML = '<b></b> <small></small>'; s.firstChild.textContent = w; s.children[1].textContent = cs.length + '줄';
    if(left > 1) s.appendChild(btn('모두 되살리기', () => act(cs)));
    for(const c of cs){ const li = document.createElement('li'), t = document.createElement('span'); t.textContent = c.t.length > 160 ? c.t.slice(0, 160) + '…' : c.t; li.appendChild(t); if(c.ok){ li.className = 'ok'; const k = document.createElement('small'); k.textContent = '되살림'; li.appendChild(k); } else li.appendChild(btn('되살리기', () => act([c]))); ol.appendChild(li); }
    d.append(s, ol); box.appendChild(d);
  }
}
function closeCut(){ $('#cutDlg').hidden = true; cutNow = null; }
$('#cutClose').onclick = closeCut;
$('#cutDlg').addEventListener('click', e => { if(e.target.id === 'cutDlg') closeCut(); });
window.addEventListener('keydown', e => { if(e.key === 'Escape' && !$('#cutDlg').hidden){ e.preventDefault(); e.stopImmediatePropagation(); closeCut(); } }, true);

/* ================= 원고에서 되살리기 =================
   cut: 원고 기록에 둔 [{w, t, h, p 앞 문단 첫머리, n 뒤 문단 첫머리, ok}]. 앞뒤 문단의 글로 자리를 찾는다 */
const paper = $('#paper'), head = el => squash(el.textContent).slice(0, 30);
function placeOf(cut, k){
  const kids = [...paper.children], c = cut[k], find = t => t ? kids.filter(e => head(e) === squash(t).slice(0, 30)) : [];
  for(let j = k - 1; j >= 0 && cut[j].p === c.p && cut[j].n === c.n; j--) if(cut[j].ok){ const e = find(squash(cut[j].t))[0]; if(e) return {after: e}; }   // 바로 앞의 되살린 줄 다음
  const n = find(c.n)[0], p = find(c.p).pop();
  if(p && (!n || p.nextElementSibling === n || p.compareDocumentPosition(n) & 4)) return {after: p};
  if(n) return {before: n};
  return p ? {after: p} : c.p ? {after: kids[kids.length - 1]} : {before: kids[0]};
}
async function openMsCut(){
  const c = W.cur(); if(!c) return; await W.flush();
  const r = await W.DB.get(c.id), cut = r && r.cut; if(!cut || !cut.length) return;
  openCut(cut, async cs => {
    if(!W.cur() || W.cur().id !== c.id) return false;
    let el = null;
    for(const x of cs){
      const at = placeOf(cut, cut.indexOf(x)); el = document.createElement('div'); el.textContent = x.t; if(x.h) el.className = 'chap';
      if(at.after) at.after.after(el); else if(at.before) at.before.before(el); else paper.appendChild(el);
      x.ok = 1;
    }
    W.onEdit(); W.outline(); await W.flush();
    await W.DB.update(c.id, y => y ? Object.assign({}, y, {cut}) : undefined);
    if(el) el.scrollIntoView({block: 'center'}); msCut();
    return true;
  });
}
/* 장면 목록 끝의 작은 입구 */
async function msCut(){
  const c = W.cur(), r = c && await W.DB.get(c.id).catch(() => null), n = r && r.cut ? r.cut.filter(x => !x.ok).length : 0, b = $('#olCut');
  if((W.cur() || {}).id !== (c || {}).id) return;
  b.hidden = !n; b.textContent = '자동편집에서 뺀 글 ' + n + '줄';
}
$('#olCut').onclick = openMsCut;
document.addEventListener('wongo:open', msCut);

window.__auto = {run, of, title, openCut, openMsCut, cutBrief, squash};
})();
