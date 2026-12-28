/* 라이트닝 라이트 — 라이트닝 (앱 안에서 바로 AI를 부른다)
   번개: 커서 자리에서 이어 쓰기 (block 한두 문장 / blocks 한 문단)
   build: 쓴 데까지 맞춤법·띄어쓰기·군더더기 정리, 메모는 조각함으로 → 제안마다 반영·그대로·브릭스로를 누르면 바로 본문·조각함에
   bricks: 떠오른 소재를 모아 두는 조각함
   스토밍: 브레인스토밍 → 8페이지즈 개요 → 인물표·연표. 위치 띠.
   자료는 원고 기록의 lt = {frags, mark, storm}에 담겨 드라이브 동기화로 다른 기기에도 간다.
   AI는 ai.js(Gemini)가 부른다. 키가 없으면 「라이트닝 설정」을 연다. */
(() => {
'use strict';
const W = window.__wongo, AI = window.__ai;
if(!W || !AI || typeof document === 'undefined') return;
const $ = s => document.querySelector(s);
const paper = $('#paper'), scroller = $('#scroll');
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
const clip = (t, k) => t.length > k ? t.slice(0, k) + '…' : t;
const hhmm = t => new Date(t).toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit'});
const fmtWhen = t => { const d = new Date(t); if(isNaN(d)) return ''; return d.toDateString() === new Date().toDateString() ? hhmm(t) : (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; };
const narrow = W.narrow, toast = W.toast, notice = W.notice;
function lsGet(k, d){ try{ const v = localStorage.getItem('wongo-lt-' + k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } }
function lsSet(k, v){ try{ localStorage.setItem('wongo-lt-' + k, JSON.stringify(v)); }catch(e){} }

/* ================= 설정 (이 기기) ================= */
document.addEventListener('wongo:ailast', e => {
  const r = e.detail, el = $('#aiLast'); if(!el || !r) return;
  const t = r.think ? r.think.replace(/[{}"]/g, '').replace(/thinking/, '생각 ').replace(':', ' ') : '생각 설정 없음';
  el.textContent = '마지막 호출: ' + r.model + ' · ' + (r.error ? (r.error === 'timeout' ? '시간 초과 ' + r.total + '초' : '오류 ' + r.error) : '첫 글 ' + (r.ttfb == null ? '-' : r.ttfb + '초') + ' · 전체 ' + r.total + '초') + ' · ' + t + (r.thoughts != null ? ' · 생각 토큰 ' + r.thoughts : '');
});
const prefs = Object.assign({len: 'short', tier: 'mid', smartq: true, bolt: false}, lsGet('prefs', {}));
delete prefs.enter2;   // 옛 판의 「엔터 두 번으로 번개」 설정 (2026-11-30에 기능을 뺌)
const savePrefs = () => lsSet('prefs', prefs);
/* ================= 글 종류 (원고마다 lt.kind) =================
   번개·build·스토밍이 글 종류에 맞게 쓴다. 정하지 않은 원고는 소설.
   line: 줄 단위 글(시나리오·개요). 번개가 새 줄에서 시작해 여러 줄을 줄마다 한 문단으로 넣는다. */
const KIND = {
  novel:   {name: '소설',      head: '소설가가 초고를 쓰고 있다.', thing: '초고', line: false, unitS: '새 문장 한두 개', unitP: '한 문단(새 문장 3~5개)', tipS: '한두 문장', tipP: '한 문단'},
  script:  {name: '시나리오',  head: '시나리오 작가가 초고를 쓰고 있다.', thing: '초고', line: true, unitS: '새 줄 두세 줄(지문이나 대사)', unitP: '한 대목(새 줄 6~10줄)', tipS: '두세 줄', tipP: '한 대목'},
  outline: {name: '개요·메모', head: '작가가 글이나 이야기의 개요·메모를 쓰고 있다.', thing: '개요 초안', line: true, unitS: '새 항목 한두 개', unitP: '새 항목 네댓 개', tipS: '항목 한두 개', tipP: '항목 네댓 개'},
  mail:    {name: '메일·편지', head: '작성자가 메일(또는 편지)을 쓰고 있다.', thing: '메일 초안', line: false, unitS: '새 문장 한두 개', unitP: '한 문단(새 문장 3~5개)', tipS: '한두 문장', tipP: '한 문단'},
  essay:   {name: '산문·칼럼', head: '필자가 산문(칼럼)을 쓰고 있다.', thing: '초고', line: false, unitS: '새 문장 한두 개', unitP: '한 문단(새 문장 3~5개)', tipS: '한두 문장', tipP: '한 문단'}
};
/* 모드: 소설 / 시나리오 / 산문. 산문은 글을 보고 메일·메모(개요)·칼럼(산문) 가운데 하나로 알아서 구분한다.
   lt.kind에는 novel · script · prose를 쓴다(옛 outline·mail·essay는 산문으로 읽는다). kindId()는 실제로 쓰는 종류를 돌려준다. */
const MODES = {novel: '소설', script: '시나리오', prose: '산문'};
const PROSE_NAME = {outline: '메모', mail: '메일', essay: '칼럼'};
const modeId = () => { const k = lt && lt.kind; return k === 'script' ? 'script' : (k === 'prose' || k === 'outline' || k === 'mail' || k === 'essay') ? 'prose' : 'novel'; };
let proseK = 'essay', proseDirty = true;
function detectProse(){
  const t = (paper.innerText || '').replace(/\u00a0/g, ' ');
  const ls = t.split(/\n+/).map(x => x.trim()).filter(Boolean);
  if(!ls.length) return 'essay';
  const bullet = /^(\d{1,3}[.)]|\(\d{1,3}\)|[가-힣ㄱ-ㅎ][.)]|[-–•·*▪▫◦○●□■▶▷◆◇ㅇ])\s*\S/;
  const nb = ls.filter(x => bullet.test(x)).length;
  if(ls.length >= 3 && nb / ls.length >= 0.5) return 'outline';
  const head = ls.slice(0, 3).join('\n'), tail = ls.slice(-3).join('\n');
  const hi = /(안녕하세요|안녕하십니까|님께|님,|님\s*께서|귀하|께\s*$|^(제목|Subject|To|받는\s*사람|보내는\s*사람)\s*[:：])/m.test(head);
  const so = /(드립니다|올립니다|드림|올림|감사합니다|감사드립니다|배상|Best regards|Regards|Sincerely)[.!\s]*$/m.test(tail);
  if(hi || (so && t.length < 3000)) return 'mail';
  return 'essay';
}
const kindId = () => {
  const m = modeId(); if(m !== 'prose') return m;
  if(proseDirty){ proseK = detectProse(); proseDirty = false; }
  return proseK;
};
const kindDef = () => KIND[kindId()];
const josa = (w, a, b) => { const ch = String(w).replace(/[^가-힣]+$/, '').slice(-1); const c = ch ? ch.charCodeAt(0) - 0xAC00 : -1; return c >= 0 && c <= 11171 && c % 28 ? a : b; };
const stWho = () => kindId() === 'script' ? '시나리오 작가' : kindId() === 'novel' ? '소설가' : '작가';
const stNoun = () => kindId() === 'script' ? '시나리오' : kindId() === 'novel' ? '소설' : '이야기';
function renderKind(){
  const m = modeId(), mb = $('#modeBtn');
  document.querySelectorAll('#modePop [data-mode]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === m)));
  if(mb){ const sub = m === 'prose' && typeof lt !== 'undefined' && ltId ? ' · ' + PROSE_NAME[kindId()] : ''; mb.textContent = MODES[m] + sub + ' ▾'; mb.setAttribute('aria-label', '글 종류: ' + MODES[m] + (sub ? ' (' + PROSE_NAME[kindId()] + '로 보임)' : '') + '. 눌러서 바꿉니다'); }
  renderPrefs();
}
let proseT = null;
paper.addEventListener('input', () => { proseDirty = true; if(modeId() === 'prose'){ clearTimeout(proseT); proseT = setTimeout(renderKind, 700); } });
function renderPrefs(){
  document.querySelectorAll('[data-tier]').forEach(x => { const on = x.dataset.tier === prefs.tier; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
  $('#aiSmartQ').checked = !!prefs.smartq;
  renderBoltSw();
}
/* 툴바 번개(lightning) 한 단추로 켜기·길이·끄기를 돈다 (기기마다 기억, 단추 자리는 움직이지 않음)
   꺼짐(번개 테두리만) → block(번개 속이 채워짐: 한두 문장) → blocks(번개 바깥이 채워짐: 한 문단) → 꺼짐
   켜져 있으면 오른쪽 아래에 번개 단추가 나오고, 그 단추로만 번개를 친다 */
const boltState = () => !prefs.bolt ? 'off' : prefs.len === 'para' ? 'para' : 'short';
const kindNow = () => { try{ return KIND[kindId()] || KIND.novel; }catch(e){ return KIND.novel; } };   // 처음 그릴 때는 원고 자료(lt)가 아직 없음
function renderBoltSw(){
  const st = boltState(), sw = $('#boltSw'), D = kindNow();
  sw.dataset.st = st;
  sw.setAttribute('aria-pressed', st === 'off' ? 'false' : st === 'para' ? 'true' : 'mixed');
  sw.dataset.tip = st === 'off' ? 'lightning' : st === 'para' ? 'lightning · blocks' : 'lightning · block';
  sw.dataset.tipD = st === 'off' ? '번개가 꺼져 있습니다. 누르면 켜집니다(block: ' + D.tipS + '). 한 번 더 누르면 blocks(' + D.tipP + ')'
    : st === 'short' ? '번개 한 번에 ' + D.tipS + '(block). 오른쪽 아래 번개 단추로 칩니다. 누르면 blocks(' + D.tipP + ')로'
    : '번개 한 번에 ' + D.tipP + '(blocks). 오른쪽 아래 번개 단추로 칩니다. 누르면 번개를 끕니다';
  sw.setAttribute('aria-label', st === 'off' ? 'lightning: 번개 꺼짐. 누르면 block으로 켬' : st === 'short' ? 'lightning: block(' + D.tipS + '). 누르면 blocks로' : 'lightning: blocks(' + D.tipP + '). 누르면 끔');
  $('#boltBtn').hidden = st === 'off';
}
$('#boltSw').addEventListener('pointerdown', e => e.preventDefault());
$('#boltSw').onclick = () => {
  const st = boltState();
  if(st === 'off'){ prefs.bolt = true; prefs.len = 'short'; }
  else if(st === 'short') prefs.len = 'para';
  else { prefs.bolt = false; prefs.len = 'short'; stopGen(); hideSug(); }
  savePrefs(); renderBoltSw();
  if(prefs.bolt) toast(prefs.len === 'para' ? '길게' : '짧게', 1500);
  else if(/^(짧게|길게)$/.test($('#toast').textContent)) $('#toast').hidden = true;   // 끌 때 남은 알림은 거둠
};
renderBoltSw();
document.querySelectorAll('[data-tier]').forEach(b => { b.onclick = () => { prefs.tier = b.dataset.tier; savePrefs(); renderPrefs(); }; });
$('#aiSmartQ').onchange = () => { prefs.smartq = $('#aiSmartQ').checked; savePrefs(); };

/* ================= 원고의 라이트닝 자료 lt ================= */
const normLt = x => Object.assign({}, x || {}, {frags: x && Array.isArray(x.frags) ? x.frags.slice() : [], mark: (x && x.mark) || null});
let lt = normLt(null), ltId = null, ltT = null;
async function loadLt(){
  const c = W.cur(); if(!c){ lt = normLt(null); ltId = null; renderKind(); return; }
  const r = await W.DB.get(c.id);
  if(!W.cur() || W.cur().id !== c.id) return;
  lt = normLt(r && r.lt); ltId = c.id; stFill(lt.storm);
  renderKind(); renderFragCount(); renderBand();
  if(!$('#stormDlg').hidden){ renderStorm(); renderMats(); }
  if(!$('#fragDlg').hidden) renderFrags();
}
function saveLt(){ clearTimeout(ltT); ltT = null; if(!ltId || !W.cur() || W.cur().id !== ltId) return; W.saveLt(ltId, lt); }
function markLt(){ clearTimeout(ltT); ltT = setTimeout(saveLt, 700); }
document.addEventListener('wongo:open', () => { proseDirty = true; stopGen(); hideSug(); lastSug = null; rejected.clear(); undoSt = null; stRv = null; stCT = null; stOpen.clear(); stAuto.clear(); clearTimeout(reflT); if(stBusy) stBusy.ctl.abort(); if(ltT) saveLt(); loadLt(); });
document.addEventListener('wongo:synced', () => { if(!gen && !stBusy && !tidyBusy() && !ltT) loadLt(); });
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden' && ltT) saveLt(); });
window.addEventListener('pagehide', () => { if(ltT) saveLt(); });

/* ================= 문장 나누기 · 비교 · 답 읽기 ================= */
const OPEN = '“‘「『（(〈《[{', CLOSE = '”’」』）)〉》]}';
const STOP = '.?!。？！', TERM = '.?!。？！…⋯';
/* 마침표 없이도 끝난 문장으로 보는 맺음말: 초고는 마침표 없이 번개를 누르는 일이 많다 */
const ENDED = /(다|요|까|죠|네|군|구나|자|냐|소서|니다|시오)$/
const AFTER_Q = /^\s*(하고|하며|하면서|하는|하자|하니|하더니|하곤|하였다|했다|한다|하던|라고|라며|라는|라면서|이라고|이라며|고|며)(\s|$|[.,])/;
function splitSents(text){
  const out = [], n = text.length;
  let st = 0, depth = 0, dq = false, sq = false;
  const cut = k => { const s = text.slice(st, k).trim(); if(s) out.push(s); st = k; };
  const tryCut = (k, afterQ) => { if(k < n && !/\s/.test(text[k])) return; if(afterQ && AFTER_Q.test(text.slice(k))) return; cut(k); };
  const closeQ = i => { if(!depth && !dq && !sq && i > 0 && TERM.includes(text[i - 1])) tryCut(i + 1, true); };
  for(let i = 0; i < n; i++){
    const c = text[i];
    if(OPEN.includes(c)){ depth++; continue; }
    if(CLOSE.includes(c)){ depth = Math.max(0, depth - 1); closeQ(i); continue; }
    if(c === '"'){ if(dq){ dq = false; closeQ(i); } else dq = true; continue; }
    if(c === "'"){ if(sq){ sq = false; closeQ(i); } else sq = true; continue; }
    if(STOP.includes(c) && !depth && !dq && !sq){
      let j = i; while(j + 1 < n && TERM.includes(text[j + 1])) j++;
      const run = text.slice(i, j + 1); i = j;
      if(run.length > 1 && /^[.…⋯]+$/.test(run)) continue;
      tryCut(j + 1, false);
    }
  }
  cut(n);
  return out;
}
const splitKw = s => (s || '').split(/[,，、/]/).map(x => x.trim().replace(/^#/, '')).filter(Boolean).slice(0, 6);
function parseResp(raw, nSents){
  const res = {ops: {}, ins: [], kw: {}, hits: 0};
  let sec = '';
  for(const line of String(raw || '').replace(/```[a-zA-Z]*/g, '').split(/\r?\n/)){
    const l = line.trim().replace(/^[-*•>]\s*/, '').replace(/\*\*/g, '').trim();
    if(!l) continue;
    if(/^\[\s*정리\s*\]$/.test(l)){ sec = 't'; continue; }
    if(/^\[\s*조각\s*핵심어\s*\]$/.test(l)){ sec = 'k'; continue; }
    let m;
    if(sec === 'k' && (m = l.match(/^\{\s*(\d+)\s*\}\s*[:：]?\s*(.*)$/))){ res.kw[+m[1]] = splitKw(m[2]); continue; }
    m = l.match(/^\[\s*(\d+)\s*(\+)?\s*\]\s*(.*)$/);
    if(!m || sec === 'k') continue;
    const n = +m[1], rest = m[3].trim();
    if(n < 1 || n > nSents) continue;
    res.hits++;
    if(m[2]){ const fm = rest.match(/^\{\s*(\d+)\s*\}\s*(.*)$/), t = (fm ? fm[2] : rest).trim(); if(t) res.ins.push({after: n, frag: fm ? +fm[1] : null, t}); continue; }
    if(!rest || /^[=＝]/.test(rest) || rest === '그대로'){ res.ops[n] = {k: 'same'}; continue; }
    if(/^삭제\.?$/.test(rest)){ res.ops[n] = {k: 'del'}; continue; }
    const mm = rest.match(/^메모\s*(?:[|｜:：]\s*(.*))?$/);
    if(mm){ res.ops[n] = {k: 'memo', kw: splitKw(mm[1])}; continue; }
    res.ops[n] = {k: 'edit', t: rest};
  }
  return res;
}
function cdiff(a, b){
  const n = a.length, m = b.length;
  if(!n || !m || n * m > 160000) return null;
  const dp = []; for(let i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
  for(let i = n - 1; i >= 0; i--) for(let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  const push = (t, s) => { const l = ops[ops.length - 1]; if(l && l.t === t) l.s += s; else ops.push({t, s}); };
  while(i < n && j < m){ if(a[i] === b[j]){ push('=', a[i]); i++; j++; } else if(dp[i + 1][j] >= dp[i][j + 1]) push('-', a[i++]); else push('+', b[j++]); }
  while(i < n) push('-', a[i++]);
  while(j < m) push('+', b[j++]);
  const out = []; let del = '', ins = '';
  const flush = () => { if(del) out.push({t: '-', s: del}); if(ins) out.push({t: '+', s: ins}); del = ins = ''; };
  ops.forEach((o, k) => {
    const lone = o.t === '=' && o.s.length === 1 && k > 0 && k < ops.length - 1 && ops[k - 1].t !== '=' && ops[k + 1].t !== '=';
    if(o.t === '-') del += o.s; else if(o.t === '+') ins += o.s; else if(lone){ del += o.s; ins += o.s; } else { flush(); out.push(o); }
  });
  flush();
  return {ops: out, sim: dp[0][0] / Math.max(n, m)};
}
function diffHtml(a, b){
  const d = cdiff(a, b);
  if(!d || d.sim < 0.4) return '<del>' + esc(a) + '</del> <ins>' + esc(b) + '</ins>';
  return d.ops.map(o => {
    if(o.t === '=') return esc(o.s);
    const sp = !o.s.trim();
    if(o.t === '-') return sp ? '<del class="sp" title="붙여 쓰기"><span class="m">⁀</span><span class="s"> </span></del>' : '<del>' + esc(o.s) + '</del>';
    return sp ? '<ins class="sp" title="띄어 쓰기">∨</ins>' : '<ins>' + esc(o.s) + '</ins>';
  }).join('');
}

/* ================= 원고의 문단 ================= */
const chapRe = W.chapRe, sceneRe = W.sceneRe, numRe = W.numRe;
const blocks = () => [...paper.children];
const textOf = el => (el.innerText || el.textContent || '').replace(/ /g, ' ').replace(/[ \t]*\n[ \t]*/g, ' ').replace(/\s+$/, '');
const isEmpty = el => !norm(textOf(el));
/* 개요는 '1. 도입'처럼 번호 붙은 짧은 줄이 항목이다. 장 제목·장면 구분으로 읽지 않는다 */
const isChap = el => el.classList.contains('chap') || (kindId() !== 'outline' && chapRe.test(norm(textOf(el))));
const isSep = el => { const t = norm(textOf(el)); return isChap(el) || (kindId() !== 'outline' && (sceneRe.test(t) || numRe.test(t))); };
function blockOf(node){
  if(!node || !paper.contains(node) || node === paper) return null;
  while(node && node.parentNode !== paper) node = node.parentNode;
  return node && node.nodeType === 1 ? node : null;
}
function normalizePaper(){
  let run = null, changed = false;
  for(const n of [...paper.childNodes]){
    const inline = n.nodeType === 3 ? n.nodeValue.trim() !== '' : (n.nodeType === 1 && !/^(DIV|P|H[1-6]|LI|UL|OL|BLOCKQUOTE)$/.test(n.tagName));
    if(inline){ if(!run){ run = document.createElement('div'); paper.insertBefore(run, n); changed = true; } run.appendChild(n); }
    else { run = null; if(n.nodeType === 3) n.remove(); }
  }
  if(!paper.firstElementChild){ paper.innerHTML = '<div><br></div>'; changed = true; }
  return changed;
}
let lastRange = null;
document.addEventListener('selectionchange', () => {
  const s = getSelection(); if(!s.rangeCount) return;
  const r = s.getRangeAt(0);
  if(paper.contains(r.commonAncestorContainer)) lastRange = r.cloneRange();
});
function caretRange(){
  const s = getSelection();
  if(s.rangeCount){ const r = s.getRangeAt(0); if(paper.contains(r.commonAncestorContainer)) return r.cloneRange(); }
  if(lastRange && paper.contains(lastRange.startContainer) && paper.contains(lastRange.endContainer)) return lastRange.cloneRange();
  const r = document.createRange(); r.selectNodeContents(paper.lastElementChild || paper); r.collapse(false); return r;
}
function liveSel(){
  const s = getSelection();
  if(s.rangeCount){ const r = s.getRangeAt(0); if(!r.collapsed && paper.contains(r.commonAncestorContainer) && r.toString().trim()) return r.cloneRange(); }
  return null;
}
function setCaret(r){
  const s = getSelection(); s.removeAllRanges(); s.addRange(r); lastRange = r.cloneRange();
  if(!narrow()) paper.focus({preventScroll: true});
}
function caretBlock(){
  const r = caretRange();
  let n = r.endContainer;
  if(n === paper) n = paper.childNodes[Math.max(0, Math.min(r.endOffset, paper.childNodes.length) - 1)];
  return blockOf(n);
}
const plain = () => paper.innerText.replace(/ /g, ' ');
const countChars = () => plain().replace(/\n/g, '').length;

/* ================= 번개: 커서 자리에서 주르륵 이어 쓰기 ================= */
let gen = null, lastSug = null;
const rejected = new Map();   // 같은 자리에서 작가가 지운 제안들 → 다음 요청에 '버린 방향'으로 보낸다
const addRej = (key, t) => { if(!t) return; const a = rejected.get(key) || []; if(!a.includes(t)) a.push(t); rejected.set(key, a.slice(-6)); };
function pickFrags(x){
  const fs = (x.frags || []).slice(-30); let total = 0; const out = [];
  for(let i = fs.length - 1; i >= 0; i--){ total += Math.min(300, fs[i].t.length); if(total > 4000) break; out.unshift(fs[i]); }
  return out.map((f, i) => ({num: i + 1, id: f.id, k: f.k || [], t: f.t}));
}
function fragLines(frags){
  const L = [];
  if(!frags.length) return L;
  L.push('', '[조각] 작가가 모아 둔 소재');
  for(const f of frags) L.push('{' + f.num + '} ' + (f.k && f.k.length ? '핵심어: ' + f.k.join(', ') : '핵심어 없음') + ' | ' + clip(f.t.replace(/\s+/g, ' '), 300));
  return L;
}
function contextAt(b, r){
  const rh = document.createRange(); rh.setStart(b, 0); rh.setEnd(r.endContainer, r.endOffset);
  const head = rh.toString().replace(/ /g, ' ');
  const rt = document.createRange(); rt.setStart(r.endContainer, r.endOffset); rt.setEnd(b, b.childNodes.length);
  const rest = norm(rt.toString().replace(/ /g, ' '));
  const bs = blocks(), i = bs.indexOf(b);
  const prev = []; let len = head.length, chap = '';
  for(let k = i - 1; k >= 0; k--){
    if(isEmpty(bs[k])) continue;
    const t = norm(textOf(bs[k]));
    if(len + t.length > 3000) break;
    prev.unshift(t); len += t.length + 1;
  }
  for(let k = i - 1; k >= 0; k--) if(!isEmpty(bs[k]) && isChap(bs[k])){ chap = norm(textOf(bs[k])); break; }
  const after = []; let al = rest.length; if(rest) after.push(rest);
  for(let k = i + 1; k < bs.length && al < 400 && after.length < 3; k++){ if(isEmpty(bs[k])) continue; const t = norm(textOf(bs[k])); after.push(t); al += t.length; }
  const h = head.replace(/^\s+/, '');
  const before = prev.join('\n') + (prev.length && h ? '\n' : '') + h;
  const last = head.replace(/\s+$/, '').slice(-1);
  return {
    head, before, after: clip(after.join('\n'), 500), chap: chap && !prev.includes(chap) ? chap : '',
    newPara: !head.trim(), mid: !!head.trim() && !TERM.includes(last) && !CLOSE.includes(last) && last !== '"' && last !== "'" && !ENDED.test(head.replace(/\s+$/, ''))
  };
}
function boltPrompt(c, frags, rej, len){
  proseDirty = true;
  const k = kindId(), D = KIND[k], para = len === 'para', unit = para ? D.unitP : D.unitS, line = D.line;
  const L = [];
  L.push(D.head + ' [원고] 끝의 ▶ 자리에 바로 이어질 ' + unit + josa(unit, '을', '를') + ' 써 줘.', '');
  if(line) L.push('- 반드시 ▶ 뒤에 올 새 줄을 쓴다. [원고]에 이미 있는 줄을 다시 쓰지 않는다. 줄마다 줄바꿈으로 나눈다.');
  else L.push('- 반드시 ▶ 뒤에 올 새 문장을 쓴다. 마침표나 몇 글자만 붙이고 끝내지 않는다. [원고]에 이미 있는 문장을 다시 쓰지 않는다.');
  if(k === 'novel'){
    L.push('- 작가의 문체를 그대로 따른다: 어휘, 어미, 시제, 시점, 문장 길이와 호흡, 대사 따옴표 방식. 원고에 따옴표가 아직 없으면 굽은 큰따옴표(“ ”)로 쓴다.');
    L.push('- 바로 다음 순간을 쓴다. 장면을 건너뛰거나 이야기를 서둘러 매듭짓거나 교훈으로 정리하지 않는다.');
  } else if(k === 'script'){
    L.push('- 작가의 형식을 그대로 따른다: 씬 제목(S#, 장소, 시간대) 표기, 지문과 대사의 구분, 인물 이름과 대사 줄 모양, 말투. 원고에 쓰인 형식이 없으면 흔한 한국 시나리오 형식(씬 제목 / 지문 / 인물 이름과 대사)으로 쓴다.');
    L.push('- 한 줄이 지문 하나이거나 대사 하나다. 지문에는 눈에 보이고 귀에 들리는 것만 쓰고, 인물의 속마음을 설명하지 않는다.');
    L.push('- 바로 다음 순간을 쓴다. 장면을 서둘러 매듭짓거나 결말로 몰지 않는다. 대사 따옴표는 원고 방식을 따른다.');
  } else if(k === 'outline'){
    L.push('- 작가의 형식을 그대로 따른다: 번호 매기기(1. / 1) / 가. 등), 글머리 기호, 들여쓰기, 항목의 길이와 말투(명사형, 짧은 문장 등). 번호가 있으면 이어서 매긴다.');
    L.push('- 개요는 뼈대다. 줄글로 풀어 쓰지 않고, 서론·결론·요약으로 닫지 않는다. 이미 있는 항목과 겹치지 않는 다음 항목을 쓴다.');
  } else if(k === 'mail'){
    L.push('- 어조(존댓말·격식), 호칭, 어미, 문장 길이를 그대로 따른다.');
    L.push('- 날짜, 금액, 이름, 일정, 첨부, 약속 같은 사실은 [원고]에 있는 것만 쓰고 지어내지 않는다. 모르는 사실이 필요한 자리는 건너뛰고 쓸 수 있는 내용만 쓴다. 서명과 맺음 인사는 작가가 아직 쓰지 않았으면 쓰지 않는다.');
  } else {
    L.push('- 작가의 문체를 그대로 따른다: 어휘, 어미, 시제, 인칭, 문장 길이와 호흡.');
    L.push('- 논지를 이어 간다. 이미 한 말을 되풀이하거나 서둘러 결론을 내리지 않는다. 근거로 삼는 사실, 수치, 인용은 [원고]에 있는 것만 쓰고 지어내지 않는다.');
  }
  if(c.mid && !line) L.push('- ▶ 앞 문장이 아직 끝나지 않았다. 그 문장을 자연스럽게 마저 잇고, 이어서 새 문장을 ' + (para ? '3~5개' : '한두 개') + ' 더 쓴다.');
  else if(!c.newPara) L.push('- ▶ 앞 문장은 끝났다(마침표가 빠졌을 수 있다). 그 문장에는 손대지 말고 다음 문장부터 쓴다.');
  if(c.newPara) L.push(line ? '- ▶는 새 줄의 첫머리다. 앞 줄에는 손대지 않는다.' : '- ▶는 새 문단의 첫머리다.');
  if(c.after) L.push('- ▶ 뒤에 [뒤 문맥]이 이미 있다. 거기로 자연스럽게 닿게 쓰고, 뒤 문맥의 내용을 미리 써 버리지 않는다.');
  if(frags.length) L.push('- [조각]은 작가가 모아 둔 소재다. 이 자리에 꼭 맞을 때만 살짝 쓴다.');
  if(rej.length) L.push('- [버린 방향]은 작가가 이 자리에서 지운 제안이다. 그 내용, 사건, 방향과 겹치지 않는 다른 길로 쓴다.');
  L.push(line ? '- 답에는 이어질 줄만 쓴다. 설명, 제목, 머리말, 따옴표로 감싸기, ▶ 표시, 마크다운 서식(굵게, 제목 기호)은 쓰지 않는다. 글머리 기호나 번호는 [원고]에서 쓰는 모양 그대로만 쓴다.' : '- 답에는 이어질 본문만 쓴다. 설명, 제목, 머리말, 따옴표로 감싸기, ▶ 표시, 마크다운을 쓰지 않는다.');
  L.push(...fragLines(frags));
  L.push(...stormForBolt());
  if(rej.length){ L.push('', '[버린 방향]'); rej.forEach(t => L.push('- ' + clip(t, 300))); }
  if(c.chap) L.push('', '[지금 장] ' + c.chap);
  L.push('', '[원고]', c.before + (line && c.before ? '\n' : '') + '▶');
  if(c.after) L.push('', '[뒤 문맥]', c.after);
  return L.join('\n');
}
const cleanGen = (t, lines) => {
  const x = String(t || '').replace(/```[a-zA-Z]*\n?/g, '').replace(/▶/g, '');
  if(!lines) return x.replace(/\s*\n+\s*/g, ' ').replace(/^\s+/, '');
  return x.replace(/\r/g, '').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/^\s+/, '').replace(/\n{2,}/g, '\n');
};
/* AI가 곧은 따옴표(")로 쓴 대사를, 원고가 쓰는 따옴표 모양에 맞춘다. 원고에 아직 따옴표가 없으면 한글 프로그램처럼 굽은 따옴표(“ ”)로 */
function quoteStyle(before){
  const n = re => (before.match(re) || []).length;
  const curly = n(/[“”]/g), straight = n(/"/g), corner = n(/[「」]/g);
  if(corner > curly && corner > straight) return 'corner';
  if(straight > curly) return 'straight';
  return 'curly';
}
function fitQuotes(text, before){
  const st = quoteStyle(before || '');
  if(st === 'straight') return text;
  const O = st === 'corner' ? '「' : '“', C = st === 'corner' ? '」' : '”';
  const para = String(before || '').split('\n').pop();
  let open = (para.split(O).length - 1) > (para.split(C).length - 1);
  let out = '';
  for(const ch of text){
    if(ch === '"'){ out += open ? C : O; open = !open; }
    else { if(ch === O || ch === '“' || ch === '「') open = true; else if(ch === C || ch === '”' || ch === '」') open = false; out += ch; }
  }
  return out;
}
/* AI가 쓴 말줄임표(…, ..., ……)를 원고가 쓰는 가운데 말줄임표에 맞춘다. 원고에 ⋯가 없으면 그대로.
   원고에서 ⋯⋯(점 여섯)를 주로 쓰면 ⋯⋯로, ⋯ 하나를 주로 쓰면 ⋯로. AI가 이미 ⋯로 쓴 것은 건드리지 않는다 */
function dotStyle(text){
  const runs = String(text || '').match(/⋯+/g) || [];
  if(!runs.length) return '';
  return runs.filter(x => x.length >= 2).length * 2 >= runs.length ? '⋯⋯' : '⋯';
}
const fitDots = (text, unit) => !unit ? text : String(text).replace(/(?:[…⋯]|\.{2,})+/g, m => /^⋯+$/.test(m) ? m : unit);
const keyOf = before => norm(before).slice(-150);
function keepVisible(el){
  const rc = el.getBoundingClientRect(), box = scroller.getBoundingClientRect();
  const over = rc.bottom - (box.bottom - 110);
  if(over > 0) scroller.scrollTop += over;
}
/* AI 오류 → 사람 말. 키가 없으면 설정 창을 연다 */
function aiFail(e, ms){
  if(e && e.code === 'cancelled') return;
  if(e && (e.code === 'no_key' || e.code === 'no_model')){ openAi(e.code === 'no_key' ? '번개를 치려면 먼저 Gemini API 키가 필요합니다. 무료로 받을 수 있습니다.' : ''); return; }
  toast(AI.errorText(e), ms || 8000);
}
let liveT = null, liveAt = 0;
function showLive(on, text){
  $('#live').hidden = !on; $('#boltBtn').classList.toggle('busy', !!on); clearInterval(liveT);
  if(!on) return;
  liveAt = Date.now(); const base = text || '쓰는 중…'; $('#liveText').textContent = base;
  liveT = setInterval(() => { const s = Math.round((Date.now() - liveAt) / 1000); $('#liveText').textContent = s >= 3 ? base + ' ' + s + '초' : base; }, 1000);
}
function stopGen(){ if(gen) gen.ctl.abort(); }
$('#stopBtn').onclick = stopGen;

async function bolt(){
  if(gen || !W.cur() || !prefs.bolt) return;
  if(!AI.hasKey()){ openAi('번개를 치려면 먼저 Gemini API 키가 필요합니다. 무료로 받을 수 있습니다.'); return; }
  if(!$('#tidyDlg').hidden) return;
  if(lastSug && (!lastSug.span.isConnected || !norm(lastSug.span.textContent))){ addRej(lastSug.key, lastSug.text); lastSug = null; }
  hideSug(); W.closePops();
  await commitIme();
  normalizePaper();
  let r = caretRange();
  r.collapse(false);
  let b = blockOf(r.endContainer === paper ? paper.childNodes[Math.max(0, r.endOffset - 1)] : r.endContainer);
  if(!b){ b = paper.lastElementChild; r = document.createRange(); r.selectNodeContents(b); r.collapse(false); }
  if(r.endContainer === paper){ r = document.createRange(); r.selectNodeContents(b); r.collapse(false); }
  const LINE = kindDef().line;
  if(LINE){ r = document.createRange(); r.selectNodeContents(b); r.collapse(false); }   // 줄 단위 글은 늘 줄 끝에서 새 줄로 잇는다
  const c = contextAt(b, r);
  if(LINE){ c.mid = false; c.newPara = true; }
  const key = keyOf(c.before);
  const prompt = boltPrompt(c, pickFrags(lt), rejected.get(key) || [], prefs.len);
  const dots = dotStyle(paper.textContent);

  const span = document.createElement('span'); span.className = 'lt-new lt-live wait';
  const tail = document.createTextNode(' ');
  const spans = [span], blks = [];
  if(isEmpty(b)){ b.textContent = ''; if(LINE) b.append(span); else b.append(span, tail); }
  else if(LINE){ const nb = document.createElement('div'); nb.appendChild(span); b.after(nb); blks.push(nb); }
  else { r.insertNode(tail); r.insertNode(span); }
  keepVisible(span);
  const prevChar = c.head.slice(-1);
  let lead = null;
  const put = t => {
    const s = fitDots(fitQuotes(cleanGen(t, LINE), c.before), dots); if(!s) return;
    if(LINE){
      const lines = s.replace(/\n+$/, '').split('\n');
      while(spans.length < lines.length){
        const d = document.createElement('div'), sp = document.createElement('span'); sp.className = 'lt-new lt-live';
        d.appendChild(sp); spans[spans.length - 1].parentNode.after(d); blks.push(d); spans.push(sp);
      }
      lines.forEach((ln, i) => { spans[i].textContent = ln; });
      span.classList.remove('wait'); return;
    }
    if(lead === null) lead = prevChar && !/\s/.test(prevChar) && !/^[.,!?…⋯·:;)\]}'"”’」』〉》~]/.test(s) ? ' ' : '';
    span.classList.remove('wait'); span.textContent = lead + s;
  };
  const ctl = new AbortController();
  gen = {ctl, span};
  showLive(true, '생각하는 중 · ' + AI.model().replace(/^gemini-/, ''));
  try{
    let started = false;
    const res = await AI.generate(prompt, {signal: ctl.signal, tier: prefs.tier === 'deep' ? 'mid' : 'fast', onText: ({text}) => { if(!started){ started = true; showLive(true, '쓰는 중…'); } put(text); keepVisible(span); }});
    put(res.text);
    if(res.fallback) toast('고른 모델이 무료 한도에 닿아 ' + res.fallback + '로 대신 썼습니다.', 5000);
    if(res.truncated) toast('길이 제한에 걸려 중간에 멈췄습니다.');
  }catch(e){
    if(e && e.text && e.code !== 'refused') put(e.text);
    aiFail(e, 7000);
  }finally{
    gen = null; showLive(false);
    span.classList.remove('lt-live', 'wait');
    spans.forEach(x => x.classList.remove('lt-live', 'wait'));
    if(!norm(spans.map(x => x.textContent).join(''))){
      const back = document.createRange();
      if(LINE){ blks.forEach(x => x.remove()); span.remove(); back.selectNodeContents(b); back.collapse(false); }
      else { back.setStartBefore(span); back.collapse(true); span.remove(); tail.remove(); }
      setCaret(back);
    } else {
      const text = LINE ? spans.map(x => norm(x.textContent)).join('\n') : norm(span.textContent);
      lastSug = {span, spans, blks, home: b, line: LINE, tail, text, key};
      const at = document.createRange();
      if(LINE){ const lastD = spans[spans.length - 1].parentNode; at.selectNodeContents(lastD); at.collapse(false); }
      else { at.setStart(tail, tail.length); at.collapse(true); }
      setCaret(at);
      showSug(); W.onEdit();
    }
  }
}
function showSug(){ $('#sug').hidden = false; }
function hideSug(){ $('#sug').hidden = true; }
function dropSug(reject){
  if(!lastSug) return;
  const {span, spans, blks, home, line, tail, text, key} = lastSug;
  if(reject) addRej(key, text);
  if(span.isConnected){
    const r = document.createRange();
    if(line){
      (spans || [span]).forEach(x => x.remove()); (blks || []).forEach(x => x.remove());
      if(home && home.isConnected){ r.selectNodeContents(home); r.collapse(false); } else r.setStart(paper, 0), r.collapse(true);
    } else {
      r.setStartBefore(span); r.collapse(true);
      span.remove(); if(tail.isConnected && /^ ?$/.test(tail.data)) tail.remove();
    }
    setCaret(r);
  }
  lastSug = null; hideSug(); W.onEdit();
}
$('#sugDrop').onclick = () => dropSug(true);
$('#sugKeep').onclick = () => {
  if(lastSug && lastSug.span.isConnected){
    for(const sp of lastSug.spans || [lastSug.span]){ if(!sp.isConnected) continue; const t = document.createTextNode(sp.textContent); sp.replaceWith(t); t.parentNode && t.parentNode.normalize(); }
  }
  lastSug = null; hideSug(); W.onEdit();
};
document.addEventListener('pointerdown', e => { if(!$('#sug').hidden && !e.target.closest('#sug') && !e.target.closest('#boltBtn')) hideSug(); }, true);
/* 이어 쓴 문장 뒤의 줄바꿈 없는 칸(&nbsp;)은 작가가 이어 쓰기 시작하면 보통 띄어쓰기로 바꾼다 */
function fixGap(){
  const s = getSelection(); if(!s.rangeCount) return;
  const n = s.anchorNode;
  if(!n || n.nodeType !== 3 || !paper.contains(n) || s.anchorOffset < 2) return;
  if(n.data[0] !== ' ' || /\s/.test(n.data[1]) || !n.previousSibling || n.previousSibling.nodeName !== 'SPAN') return;
  n.replaceData(0, 1, ' ');
}

/* ================= 쓰기 ================= */
paper.addEventListener('beforeinput', e => { if(gen) e.preventDefault(); });
let composing = false;
paper.addEventListener('compositionstart', () => { composing = true; });
paper.addEventListener('compositionend', () => { composing = false; setTimeout(fixGap, 0); });
/* 한글 입력기가 마지막 글자를 아직 확정하지 않은 채로 번개가 글을 끼워 넣으면, 크롬이 끼워 넣은 글 전체를 '입력 중'으로 보고 실선 밑줄을 그린다.
   그래서 번개 전에 입력을 먼저 확정한다 (편집 칸에서 나갔다 들어오면 확정됨) */
async function commitIme(){
  if(!composing) return;
  const sel = getSelection(), rg = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  paper.blur(); await new Promise(r => setTimeout(r, 0));
  paper.focus({preventScroll: true}); composing = false;
  if(rg && paper.contains(rg.endContainer)){ sel.removeAllRanges(); sel.addRange(rg); }
}
/* ================= 문장 부호 자동 바꿈 =================
   " → “ ” , ' → ‘ ’ , <제목> → 〈제목〉 , <<제목>> → 《제목》, { } → 『 』,
   ... → ⋯ (점 여섯 개는 ⋯⋯) , ,, → · , %% → ※ (직접 칠 때만. 붙여넣기·불러온 글은 건드리지 않는다).
   휴대폰 입력기가 ... 대신 …를 넣어도 같게 바꾼다 */
let typoBusy = false;
function typoAt(ch){
  if(!prefs.smartq || gen || typoBusy || !ch || !'"\'>.…,{}%'.includes(ch)) return;
  const sel = getSelection(); if(!sel.rangeCount || !sel.isCollapsed) return;
  const node = sel.anchorNode, off = sel.anchorOffset;
  if(!node || node.nodeType !== 3 || !paper.contains(node) || node.data[off - 1] !== ch) return;
  const before = node.data.slice(0, off - 1), prev = before.slice(-1);
  let from = off - 1, rep = null;
  if(ch === '.'){ if(before.endsWith('..')){ from = off - 3; rep = '⋯'; } }
  else if(ch === '…') rep = '⋯';
  else if(ch === ','){ if(prev === ','){ from = off - 2; rep = '·'; } }   // 쉼표 두 번 = 가운뎃점
  else if(ch === '%'){ if(prev === '%'){ from = off - 2; rep = '※'; } }   // 퍼센트 두 번 = 참고표(당구장 표시, 작가 요청 2026-12-28)
  else if(ch === '{') rep = '『';   // 중괄호는 글에 쓸 일이 없어 누르는 즉시 겹낫표로
  else if(ch === '}') rep = '』';
  else if(ch === '>'){
    const t = before + '>';
    let m = /<<([^<>]+)>>$/.exec(t);
    if(m){ from = m.index; rep = '《' + m[1] + '》'; }
    else if((m = /(^|[^<])<([^<>]+)>$/.exec(t))){ from = m.index + m[1].length; rep = '〈' + m[2] + '〉'; }
  } else if(ch === '"' || ch === '\''){
    let open = !prev || /[\s(\[{“‘「『〈《—–-]/.test(prev);
    if(!open){
      const blk = blockOf(node), r = document.createRange();
      if(blk){ r.setStart(blk, 0); r.setEnd(node, off - 1); const tx = r.toString(), O = ch === '"' ? '“' : '‘', C = ch === '"' ? '”' : '’';
        open = (tx.split(O).length - 1) <= (tx.split(C).length - 1); }
    }
    rep = ch === '"' ? (open ? '“' : '”') : (open ? '‘' : '’');
  }
  if(!rep) return;
  const r = document.createRange(); r.setStart(node, from); r.setEnd(node, off);
  sel.removeAllRanges(); sel.addRange(r);
  typoBusy = true;   // 바꿔 넣은 글자가 다시 이 함수로 들어오지 않게
  try{ document.execCommand('insertText', false, rep); } finally { typoBusy = false; }
}
paper.addEventListener('input', e => { if(e.inputType === 'insertText' && !e.isComposing && e.data && e.data.length === 1) typoAt(e.data); });
paper.addEventListener('compositionend', () => setTimeout(() => { const s = getSelection(), n = s.rangeCount && s.anchorNode; if(n && n.nodeType === 3 && s.isCollapsed) typoAt(n.data[s.anchorOffset - 1]); }, 0));
paper.addEventListener('input', e => {
  hideSug();
  if(undoSt){ undoSt = null; if($('#noticeText').textContent === undoMsg) $('#notice').hidden = true; }
  if(!e.isComposing) fixGap();
});
const SHEETS = ['tidyDlg', 'fragDlg', 'stormDlg', 'aiDlg'];
const sheetOpen = () => SHEETS.find(id => !$('#' + id).hidden) || null;
document.addEventListener('keydown', e => {
  if(e.key === 'Escape'){
    if(gen){ e.preventDefault(); e.stopPropagation(); stopGen(); return; }
    if(!$('#sug').hidden && lastSug){ e.preventDefault(); e.stopPropagation(); dropSug(true); return; }
    const id = sheetOpen();
    if(id){ e.preventDefault(); e.stopPropagation(); closeSheet(id); W.unparkCaret($('#' + id)); return; }
  }
  if(gen && paper.contains(document.activeElement) && !e.ctrlKey && !e.metaKey && e.key.length === 1) e.preventDefault();
}, true);
$('#boltBtn').addEventListener('pointerdown', e => e.preventDefault());
$('#boltBtn').onclick = () => { if(gen) stopGen(); else bolt(); };

/* ================= 시트 열고 닫기 ================= */
function openSheet(id){ W.closePops(); W.parkCaret(); for(const x of SHEETS) if(x !== id) $('#' + x).hidden = true; hideSug(); $('#' + id).hidden = false; if(narrow()) app.classList.remove('drawer'); }
const app = $('#app');
function closeSheet(id){
  $('#' + id).hidden = true;
  if(id === 'tidyDlg'){ if(tidy && tidy.ctl) tidy.ctl.abort(); finishTidy(); }
  if(id === 'stormDlg' && lt.storm && lt.storm.ctDirty) runReflect();
  if(id === 'aiDlg') aiClosed();
}
for(const id of SHEETS) $('#' + id).addEventListener('click', e => { if(e.target.id === id) closeSheet(id); });
$('#tidyClose').onclick = () => closeSheet('tidyDlg');
$('#fragClose').onclick = () => closeSheet('fragDlg');
$('#stormClose').onclick = () => closeSheet('stormDlg');
$('#aiClose').onclick = () => closeSheet('aiDlg');

/* ================= build: 쓴 데까지 정리 ================= */
const MAX = 4000, CTX = 500;
function ctxText(bs, i, dir){
  const out = []; let len = 0;
  for(; i >= 0 && i < bs.length && out.length < 3; i += dir){
    if(isEmpty(bs[i])) continue;
    const t = norm(textOf(bs[i])); out.push(t); len += t.length;
    if(len >= CTX || (dir < 0 && isChap(bs[i]))) break;
  }
  if(dir < 0) out.reverse();
  const txt = out.join('\n'), cap = CTX * 1.5;
  return txt.length > cap ? (dir < 0 ? '…' + txt.slice(-cap) : txt.slice(0, cap) + '…') : txt;
}
function computeRange(endB, selR, x){
  const bs = blocks();
  let s = -1, e = -1, how = 'auto';
  if(selR){
    const a = blockOf(selR.startContainer === paper ? paper.childNodes[selR.startOffset] : selR.startContainer);
    const z = blockOf(selR.endContainer === paper ? paper.childNodes[Math.max(0, selR.endOffset - 1)] : selR.endContainer);
    s = bs.indexOf(a); e = bs.indexOf(z);
    if(s < 0 || e < s) selR = null; else how = 'sel';
  }
  if(!selR){
    e = endB ? bs.indexOf(endB) : -1;
    if(e < 0) e = bs.length - 1;
    while(e >= 0 && isEmpty(bs[e])) e--;
    if(e < 0) return {empty: 'none'};
    if(x.mark && norm(textOf(bs[e])) === x.mark) return {empty: 'done'};
    s = e;
    let chars = textOf(bs[e]).length;
    while(s > 0){
      const p = bs[s - 1];
      if(x.mark && norm(textOf(p)) === x.mark){ how = 'mark'; break; }
      if(isChap(p)){ how = 'chap'; break; }
      const l = textOf(p).length;
      if(chars + l > MAX){ how = 'cap'; break; }
      chars += l; s--;
    }
    if(s === 0 && how === 'auto') how = 'start';
  }
  const paras = []; let n = 0, chars = 0;
  for(let i = s; i <= e; i++){
    const b = bs[i]; if(isEmpty(b)) continue;
    const raw = textOf(b), lead = (raw.match(/^\s+/) || [''])[0], text = raw.trim();
    if(isSep(b)){ paras.push({i, text, lead, sep: true, sents: []}); continue; }
    const sents = (kindId() === 'outline' ? [text] : splitSents(text)).map(t => ({n: ++n, t}));   // 개요는 한 줄이 한 항목('1.' 앞에서 끊지 않는다)
    chars += text.length;
    paras.push({i, text, lead, sents});
  }
  if(!n) return {empty: 'none'};
  return {how, paras, n, chars, before: ctxText(bs, s - 1, -1), after: ctxText(bs, e + 1, 1)};
}
function tidyPrompt(se, frags){
  proseDirty = true;
  const needKw = frags.some(f => !f.k || !f.k.length);
  const L = [];
  const kd = kindDef(), kk = kindId();
  L.push((kk === 'novel' ? '소설가' : kk === 'script' ? '시나리오 작가' : kk === 'mail' ? '작성자' : kk === 'essay' ? '필자' : '작가') + '가 생각과 문장을 뒤섞어 빠르게 쓴 ' + kd.thing + '을 정리해 줘. 가장 중요한 것은 작가의 ' + (kk === 'outline' || kk === 'script' ? '형식과 문체' : '문체') + '를 지키는 것이다.', '');
  L.push('1. [원문]의 번호 붙은 문장을 하나씩 판단한다.');
  L.push('- 그대로 둘 문장 → [번호] =');
  L.push('- 고칠 문장 → [번호] 뒤에 고친 뒤의 문장 전체를 적는다. 오탈자, 맞춤법, 띄어쓰기, 어색한 연결만 고친다. 어휘, 어미, 시제, 시점, 문장 길이, 대사 따옴표 방식은 작가의 것을 따르고 내용은 바꾸지 않는다.' + (kk === 'mail' || kk === 'essay' ? ' 날짜, 금액, 이름, 수치, 존댓말·격식도 바꾸지 않는다.' : kk === 'outline' || kk === 'script' ? ' 번호, 글머리 기호, 들여쓰기, 씬 제목·지문·대사의 형식도 바꾸지 않는다.' : ''));
  L.push('- 겹치거나 군더더기인 문장 → [번호] 삭제');
  if(kk !== 'outline') L.push('- ' + (kk === 'novel' ? '소설 문장' : '본문') + '이 아니라 작가가 스스로에게 남긴 생각이나 메모 → [번호] 메모 | 핵심어, 핵심어');
  if(frags.length) L.push('- [조각]의 소재가 그 자리에 꼭 맞을 때만 새 문장을 넣는다 → [번호+] {조각번호} 뒤에 넣을 문장 전체를 적는다. 그 번호 문장 바로 뒤에 들어간다. 전체에서 많아야 두 개.');
  if(needKw) L.push('2. [조각] 가운데 "핵심어 없음"인 것마다 핵심어를 2~4개 붙인다.');
  L.push('', '답은 아래 형식만 쓴다. 설명, 인사, 마크다운, 코드 블록은 쓰지 않는다. [정리]에는 원문의 모든 번호를 차례대로 적는다.');
  L.push('[정리]', '[1] =', '[2] …', '…', '', '예) 원문이 「[1] 바람이 분다. [2] 나는 문을 닷았다.」라면 [정리]는 「[1] =」 「[2] 나는 문을 닫았다.」 두 줄이다. 이 예의 문장을 답에 옮겨 쓰지 않는다.');
  if(needKw) L.push('[조각 핵심어]', '{조각번호} 핵심어, 핵심어');
  L.push(...fragLines(frags));
  if(se.before) L.push('', '[앞 문맥] 참고만 하고 고치지 않는다', se.before);
  L.push('', '[원문]');
  for(const p of se.paras){ if(p.sep) L.push('(장면 구분 ' + p.text + ')'); else L.push(p.sents.map(s => '[' + s.n + '] ' + s.t).join(' ')); }
  if(se.after) L.push('', '[뒤 문맥] 참고만 하고 고치지 않는다', se.after);
  return L.join('\n');
}
const HOW = {sel: '고른 부분', mark: '지난번 정리한 다음부터 여기까지', chap: '이 장 처음부터 여기까지', cap: '여기까지 4,000자 안쪽 (앞쪽은 길어서 뺐습니다)', start: '원고 처음부터 여기까지', auto: '여기까지'};
const KINDS = {edit: '손질', del: '삭제', memo: '조각으로', mat: '소재 넣기'};
const KIND_HELP = {edit: '맞춤법·띄어쓰기·어색한 연결 손질', del: '겹치거나 군더더기라 빼자는 문장', memo: '본문이 아닌 메모라서 조각함으로 옮길 것', mat: '조각의 소재를 살려 새로 넣자는 문장'};
let tidy = null;
const tidyBusy = () => !!(tidy && (tidy.ctl || tidy.live));
function renderRange(){
  const ps = tidy.paras.filter(p => !p.sep), head = ps[0].text, tail = ps[ps.length - 1].text;
  const quote = ps.length === 1 && head.length <= 40 ? '「' + head + '」' : '「' + clip(head, 18) + '」 … 「' + (tail.length > 18 ? '…' + tail.slice(-18) : tail) + '」';
  $('#tidyRange').innerHTML = '<span class="w">' + esc(HOW[tidy.how] || HOW.auto) + '</span><span class="q">' + esc(quote) + '</span><span class="n">' + tidy.chars.toLocaleString() + '자 · ' + tidy.n + '문장</span>';
}
async function startTidy(){
  if(!W.cur() || gen) return;
  if(!AI.hasKey()){ openAi('build를 쓰려면 먼저 Gemini API 키가 필요합니다. 무료로 받을 수 있습니다.'); return; }
  hideSug(); normalizePaper(); await W.flush();
  const selR = liveSel() || (lastRange && !lastRange.collapsed ? lastRange : null);
  const r = computeRange(caretBlock(), selR, lt);
  openSheet('tidyDlg');
  $('#tidyErr').textContent = ''; $('#tidyReview').hidden = true; $('#tidyFoot').hidden = true; $('#tidyWait').hidden = true;
  if(r.empty){
    tidy = null;
    $('#tidyRange').innerHTML = r.empty === 'done'
      ? '<span class="q">지난번 정리한 뒤로 새로 쓴 글이 없습니다.</span><span class="w">다른 부분을 정리하려면 글을 끌어서 고른 뒤 다시 누르세요.</span>'
      : '<span class="q">정리할 글이 없습니다.</span><span class="w">몇 줄 쓴 뒤 다시 눌러 주세요.</span>';
    return;
  }
  tidy = Object.assign({fragMap: pickFrags(lt), ms: W.cur().id}, r);
  renderRange();
  runTidy();
}
async function runTidy(){
  if(!tidy) return;
  const t = tidy;
  if(t.live && Object.keys(t.dec || {}).length) return;   // 이미 반영한 제안이 있으면 다시 정리하지 않는다(닫고 다시 build)
  t.live = false; t.dec = {};
  t.ctl = new AbortController();
  $('#tidyErr').textContent = ''; $('#tidyReview').hidden = true; $('#tidyFoot').hidden = true; $('#tidyWait').hidden = false;
  $('#tidyProg').textContent = '읽는 중…';
  try{
    const res = await AI.generate(tidyPrompt(t, t.fragMap), {signal: t.ctl.signal, tier: stTier(), temperature: 0.3, maxTokens: 16384, onText: ({text}) => {
      const done = (text.match(/^\s*\[\s*\d+\s*\]/gm) || []).length;
      $('#tidyProg').textContent = '정리하는 중… ' + Math.min(done, t.n) + ' / ' + t.n + '문장';
    }});
    if(tidy !== t) return;
    const p = parseResp(res.text, t.n);
    if(!p.hits){ $('#tidyErr').textContent = '답의 형식을 알아보지 못했습니다. 원고는 그대로입니다. 「다시 정리」를 눌러 주세요.'; $('#tidyFoot').hidden = false; return; }
    const dots = dotStyle(paper.textContent);   // 말줄임표 모양만 바뀐 문장은 고친 문장으로 치지 않게
    if(dots){ for(const op of Object.values(p.ops)) if(op.k === 'edit') op.t = fitDots(op.t, dots); p.ins.forEach(x => { x.t = fitDots(x.t, dots); }); }
    const all = {}; t.paras.forEach(pa => pa.sents.forEach(s => { all[s.n] = s.t; }));
    let missing = 0, odd = 0;
    for(let n = 1; n <= t.n; n++){
      const op = p.ops[n];
      if(!op) missing++;
      else if(op.k === 'edit'){
        if(norm(op.t) === norm(all[n])) p.ops[n] = {k: 'same'};
        else if(!editOk(all[n], op.t)){ p.ops[n] = {k: 'same'}; odd++; }   // 예시를 베꼈거나 번호가 밀린 답
      }
    }
    const ni = p.ins.length; p.ins = p.ins.filter(x => insOk(x.t)); odd += ni - p.ins.length;
    p.missing = Object.keys(p.ops).length ? missing : 0; p.odd = odd;
    t.parsed = p;
    tidyBegin(t);
    $('#tidyReview').hidden = false; $('#tidyFoot').hidden = false;
    $('#tidyBody').scrollTop = 0;
  }catch(e){
    if(tidy !== t) return;
    if(e && e.code === 'cancelled') $('#tidyErr').textContent = '정리를 멈췄습니다. 원고는 그대로입니다.';
    else if(e && (e.code === 'no_key' || e.code === 'no_model')){ $('#tidyErr').textContent = AI.errorText(e); }
    else $('#tidyErr').textContent = AI.errorText(e);
    $('#tidyFoot').hidden = false;
  }finally{ if(tidy === t){ t.ctl = null; $('#tidyWait').hidden = true; } }
}
$('#tidyStop').onclick = () => { if(tidy && tidy.ctl) tidy.ctl.abort(); };
$('#tidyAgain').onclick = runTidy;
$('#tidyBtn').onclick = startTidy;
/* ---- build 답 검사 ----
   AI가 답 형식의 예시 문구(「고친 문장」 등)를 그대로 베끼거나 번호가 밀려 다른 문장을 보내면 받지 않는다.
   손질은 오탈자·띄어쓰기·어색한 연결만 고치는 것이라, 원문과 많이 다르면 믿지 않는다 */
const ECHO = /^[\s(\[<〈「『"“]*(고친|고칠|고쳐\s*쓴|수정(한|된)?|바꾼|정리한|넣을|새)\s*(뒤의\s*)?(문장|부분|내용|글)/;
function bigramDice(a, b){
  const g = s => { const m = new Map(); for(let i = 0; i < s.length - 1; i++){ const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const A = g(a), B = g(b); let c = 0, na = 0, nb = 0;
  for(const v of A.values()) na += v;
  for(const v of B.values()) nb += v;
  for(const [k, v] of A) c += Math.min(v, B.get(k) || 0);
  return na + nb ? 2 * c / (na + nb) : 0;
}
function editOk(a, b){
  const A = norm(a), B = norm(b);
  if(!B || (ECHO.test(B) && !ECHO.test(A))) return false;
  const d = cdiff(A, B);
  if(d) return d.sim >= 0.6 || Math.max(A.length, B.length) * (1 - d.sim) <= 3.01;
  return bigramDice(A, B) >= 0.75;
}
const insOk = s => { const t = norm(s); return t.length >= 2 && !ECHO.test(t) && !/^\{?\s*\d+\s*\}?$/.test(t); };

/* ---- 본문 문단 안의 글자 자리 ----
   문단(블록)의 글자를 차례로 늘어놓고 글자마다 어느 글 마디의 몇째 글자인지 적어 둔다(<br>은 줄바꿈 한 글자).
   문장을 통째로 갈아 끼우지 않고 바뀐 글자만 고쳐서, 같은 문단의 기울임·굵게 같은 서식이 남게 한다 */
function flatMap(b){
  const pts = [], ch = [];
  const walk = n => {
    for(const c of n.childNodes){
      if(c.nodeType === 3){ for(let i = 0; i < c.data.length; i++){ pts.push({n: c, o: i}); ch.push(c.data[i]); } }
      else if(c.nodeType === 1){ if(c.tagName === 'BR'){ pts.push({n: c, br: true}); ch.push('\n'); } else walk(c); }
    }
  };
  walk(b);
  return {s: ch.join('').replace(/\u00a0/g, ' '), pts};
}
/* 문장마다 문단 안의 [시작, 끝) 자리. 빈칸은 견주지 않는다(문단 글은 innerText, 여기는 글 마디라 빈칸이 조금 다를 수 있음) */
function sentSpans(S, sents){
  const idx = [], c = [];
  for(let i = 0; i < S.length; i++) if(!/\s/.test(S[i])){ idx.push(i); c.push(S[i]); }
  const C = c.join(''); let from = 0;
  return sents.map(s => {
    const tc = String(s.t || '').replace(/\s+/g, '');
    if(!tc) return null;
    const ci = C.indexOf(tc, from);
    if(ci < 0) return null;
    from = ci + tc.length;
    return {a: idx[ci], z: idx[ci + tc.length - 1] + 1};
  });
}
/* P번째 글자 바로 앞(= P-1번째 글자 바로 뒤)에 넣는다. 글자 마디 안이면 그 마디에 넣어 서식을 잇는다 */
function putAt(b, fm, P, what){
  const prev = P > 0 ? fm.pts[P - 1] : null;
  if(typeof what === 'string'){
    if(prev && !prev.br){ prev.n.insertData(prev.o + 1, what); return; }
    what = document.createTextNode(what);
  }
  if(!prev){ b.insertBefore(what, b.firstChild); return; }
  if(prev.br){ prev.n.parentNode.insertBefore(what, prev.n.nextSibling); return; }
  const r = document.createRange(); r.setStart(prev.n, prev.o + 1); r.collapse(true); r.insertNode(what);
}
function cutAt(fm, P, Q){
  if(Q <= P) return;
  const s = fm.pts[P], e = fm.pts[Q - 1], r = document.createRange();
  if(s.br) r.setStartBefore(s.n); else r.setStart(s.n, s.o);
  if(e.br) r.setEndAfter(e.n); else r.setEnd(e.n, e.o + 1);
  r.deleteContents();
}
/* 한 문단에 고른 제안들을 넣는다. ops는 원래 자리 기준이므로 뒤에서부터(같은 자리면 지우기·고치기 먼저, 넣기 나중) */
function applyOps(b, fm, ops){
  ops.sort((x, y) => y.p - x.p || (x.ins != null) - (y.ins != null));
  for(const op of ops){
    if(op.ins != null){
      const f = document.createDocumentFragment();
      if(op.lead) f.appendChild(document.createTextNode(' '));
      const sp = document.createElement('span'); sp.className = 'lt-new'; sp.textContent = op.ins; f.appendChild(sp);   // AI가 새로 쓴 문장은 번개처럼 점선 밑줄
      putAt(b, fm, op.p, f);
      continue;
    }
    if(op.rep != null){
      const A = fm.s.slice(op.p, op.q).replace(/\n/g, ' '), d = cdiff(A, op.rep);
      if(!d){ cutAt(fm, op.p, op.q); putAt(b, fm, op.p, op.rep); continue; }
      const ed = []; let i = 0;
      for(const o of d.ops){
        if(o.t === '=') i += o.s.length;
        else if(o.t === '-'){ ed.push({p: op.p + i, q: op.p + i + o.s.length}); i += o.s.length; }
        else ed.push({p: op.p + i, ins: o.s});
      }
      ed.sort((x, y) => y.p - x.p || (x.ins != null) - (y.ins != null));
      for(const e of ed){ if(e.ins != null) putAt(b, fm, e.p, e.ins); else cutAt(fm, e.p, e.q); }
      continue;
    }
    cutAt(fm, op.p, op.q);
  }
  b.querySelectorAll('*').forEach(e => { if(e.isConnected && e.tagName !== 'BR' && !e.textContent && !e.querySelector('br,img')) e.remove(); });
}

/* ---- 제안을 하나씩: 누르는 즉시 본문·조각함에 들어간다 ----
   정리 결과가 온 때의 원고(html0)와 조각(frags0)을 두고, 고를 때마다 html0에서 지금까지 고른 것을 모두 다시 넣는다.
   그래서 어느 카드든 「되돌리기」로 따로 무를 수 있다. 고르지 않은 제안은 본문 그대로다 */
const KNAME = {edit: '손질', del: '삭제 제안', memo: '메모 같은 문장', mat: '소재 넣기'};
const DONE = {apply: '반영함', keep: '그대로 둠', brick: '조각함으로 옮김'};
function tidyBegin(t){
  const p = t.parsed, bs = blocks();
  t.at = []; let from = 0;
  for(const para of t.paras){
    let f = -1;
    if(bs[para.i] && para.i >= from && norm(textOf(bs[para.i])) === norm(para.text)) f = para.i;
    else for(let j = from; j < bs.length; j++) if(norm(textOf(bs[j])) === norm(para.text)){ f = j; break; }
    t.at.push(f); if(f >= 0) from = f + 1;
  }
  t.items = [];
  t.paras.forEach((para, k) => {
    if(para.sep) return;
    const b = t.at[k] >= 0 ? bs[t.at[k]] : null, sp = b ? sentSpans(flatMap(b).s, para.sents) : [];
    para.sents.forEach((s, j) => {
      const op = p.ops[s.n], lost = !b || !sp[j];
      if(op && op.k !== 'same') t.items.push({id: 's' + s.n, k, j, kind: op.k, t: s.t, nt: op.t || '', kw: op.kw || [], lost, fid: newId()});
      p.ins.forEach((x, i) => { if(x.after === s.n) t.items.push({id: 'i' + i, k, j, kind: 'mat', t: '', nt: x.t, frag: x.frag, kw: [], lost}); });
    });
  });
  const kw = p.kw || {}; let kwSet = false;   // 핵심어가 없던 조각에 붙인다(본문과 상관없음)
  for(const num in kw){ const fm = (t.fragMap || []).find(f => f.num === +num); const f = fm && lt.frags.find(x => x.id === fm.id); if(f && !(f.k && f.k.length) && kw[num].length){ f.k = kw[num]; kwSet = true; } }
  if(kwSet) saveLt();
  t.dec = {}; t.when = Date.now();
  t.html0 = paper.innerHTML; t.txt = norm(paper.textContent); t.frags0 = clone(lt.frags); t.mark0 = lt.mark;
  t.live = true; t.gone = false; t.cnt = null;
  renderReview();
}
function tidyReplay(){
  const t = tidy;
  paper.innerHTML = t.html0;
  const bs = blocks(), refs = [], newFrags = [], used = new Map(), cnt = {edit: 0, del: 0, brick: 0, mat: 0};
  t.paras.forEach((para, k) => {
    const b = t.at[k] >= 0 ? bs[t.at[k]] : null; refs[k] = b;
    if(!b || para.sep) return;
    const its = t.items.filter(it => it.k === k && !it.lost && t.dec[it.id] && t.dec[it.id] !== 'keep');
    if(!its.length) return;
    const fm = flatMap(b), sp = sentSpans(fm.s, para.sents);
    const cut = new Set(), ins = new Map(), ops = [];
    for(const it of its){
      const r = sp[it.j]; if(!r) continue;
      const d = t.dec[it.id];
      if(it.kind === 'mat'){
        const l = ins.get(it.j) || []; l.push(it.nt); ins.set(it.j, l); cnt.mat++;
        const f = (t.fragMap || []).find(x => x.num === it.frag); if(f) used.set(f.id, (used.get(f.id) || 0) + 1);
      } else if(d === 'apply' && it.kind === 'edit'){ ops.push({p: r.a, q: r.z, rep: it.nt}); cnt.edit++; }
      else {   // 삭제 반영, 또는 브릭스로(손질·삭제·메모 모두): 본문에서 그 문장을 뺀다
        cut.add(it.j);
        if(d === 'brick'){ newFrags.push({id: it.fid, t: it.t, k: it.kw.slice(), at: t.when, src: 'memo', used: 0}); cnt.brick++; } else cnt.del++;
      }
    }
    /* 빼는 문장은 이어진 것끼리 한 덩어리로(뒤에 소재를 넣는 문장에서 끊는다). 앞에 글이 있으면 앞 빈칸까지, 문단 첫머리면 뒤 빈칸까지 뺀다 */
    const S = fm.s;
    for(let j = 0; j < para.sents.length; j++){
      if(!cut.has(j) || !sp[j]) continue;
      let m = j; while(!ins.has(m) && cut.has(m + 1) && sp[m + 1]) m++;
      let a = sp[j].a, z = sp[m].z, i = a - 1;
      while(i >= 0 && /\s/.test(S[i])) i--;
      if(i >= 0) a = i + 1;
      else if(!ins.has(m)){ let q = z; while(q < S.length && /\s/.test(S[q])) q++; if(q < S.length) z = q; }
      ops.push({p: a, q: z});
      if(ins.has(m) && i < 0) ins.set(m, ins.get(m).map((x, n) => ({t: x, noLead: n === 0})));
      j = m;
    }
    for(const [j, l] of ins) l.slice().reverse().forEach(x => { const o = typeof x === 'string' ? {t: x} : x; ops.push({p: sp[j].z, ins: o.t, lead: !o.noLead}); });
    applyOps(b, fm, ops);
    if(!norm(b.textContent)) b.remove();
  });
  normalizePaper();
  let mark = null;
  for(let k = refs.length - 1; k >= 0 && !mark; k--){ const b = refs[k]; if(b && b.isConnected && !isEmpty(b)) mark = norm(textOf(b)); }
  if(!mark){ const f = t.at.find(x => x >= 0); let q = f > 0 ? bs[f - 1] : null; while(q && isEmpty(q)) q = q.previousElementSibling; mark = q ? norm(textOf(q)) : null; }
  t.mark = mark; t.refs = refs; t.cnt = cnt;
  lt.frags = clone(t.frags0).map(f => used.has(f.id) ? Object.assign(f, {used: (f.used || 0) + used.get(f.id)}) : f).concat(newFrags);
  t.txt = norm(paper.textContent);
  lastSug = null; W.onEdit(); W.outline(); saveLt(); renderFragCount();
}
function tidyDecide(id, act){
  const t = tidy; if(!t || !t.live || t.gone) return;
  if(norm(paper.textContent) !== t.txt){   // 그사이 다른 기기에서 원고가 바뀌어 다시 그려졌으면 덮어쓰지 않는다
    t.gone = true; renderReview();
    $('#tidyErr').textContent = '그사이 원고가 바뀌어 더 반영하지 않습니다. 지금까지 반영한 것은 그대로 있습니다. 닫고 build를 다시 눌러 주세요.';
    return;
  }
  if(act === 'undo') delete t.dec[id]; else t.dec[id] = act;
  tidyReplay();
  const el = $('#tidyDoc').querySelector('[data-id="' + id + '"]'), it = t.items.find(x => x.id === id);
  if(el && it){ el.outerHTML = cardHtml(it); const ne = $('#tidyDoc').querySelector('[data-id="' + id + '"] button'); if(ne && !narrow()) ne.focus({preventScroll: true}); }
  renderSum();
  const b = it && t.refs[it.k];   // 본문에서 그 자리를 보여 준다(PC에서는 창 왼쪽에 본문이 보인다)
  if(b && b.isConnected) b.scrollIntoView({block: 'center'});
}
function fragLabel(num){ const f = (tidy.fragMap || []).find(x => x.num === num); if(!f) return '소재'; return '조각 ' + num + (f.k && f.k.length ? ' · ' + f.k.slice(0, 2).join(', ') : ''); }
function cardHtml(it){
  const t = tidy, d = t.dec[it.id], para = t.paras[it.k], prev = para.sents[it.j - 1], next = para.sents[it.j + 1];
  const cx = (s, tail) => s ? '<span class="tc-c">' + esc(tail ? (s.t.length > 22 ? '…' : '') + s.t.slice(-22) : s.t.slice(0, 22) + (s.t.length > 22 ? '…' : '')) + '</span>' : '';
  let body;
  if(it.kind === 'edit') body = diffHtml(it.t, it.nt);
  else if(it.kind === 'mat') body = cx(para.sents[it.j], true) + ' <ins>' + esc(it.nt) + '</ins><span class="tag">' + esc(fragLabel(it.frag)) + '</span>';
  else body = cx(prev, true) + ' <span class="tc-s">' + esc(it.t) + '</span> ' + cx(next, false) + (it.kind === 'memo' && it.kw.length ? '<span class="tag">' + esc(it.kw.join(', ')) + '</span>' : '');
  const acts = it.kind === 'memo' ? [['brick', '브릭스로'], ['keep', '그대로']]
    : it.kind === 'mat' ? [['apply', '반영'], ['keep', '그대로']]
    : [['apply', '반영'], ['keep', '그대로'], ['brick', '브릭스로']];
  let foot;
  if(it.lost) foot = '<span class="tc-st">원고에서 이 문장을 찾지 못해 건너뜁니다</span>';
  else if(d) foot = '<span class="tc-st">' + DONE[d] + '</span>' + (t.gone ? '' : '<button type="button" class="ghost" data-act="undo">되돌리기</button>');
  else foot = t.gone ? '' : acts.map(([a, l], n) => '<button type="button" data-act="' + a + '"' + (n === 0 ? ' class="primary"' : '') + '>' + l + '</button>').join('');
  return '<div class="tc k-' + it.kind + (d ? ' done d-' + d : '') + (it.lost ? ' lost' : '') + '" data-id="' + it.id + '"><div class="tc-h">' + KNAME[it.kind] + '</div><p class="tc-t">' + body + '</p><div class="tc-b">' + foot + '</div></div>';
}
function renderSum(){
  const t = tidy, live = t.items.filter(x => !x.lost), left = live.filter(x => !t.dec[x.id]).length, p = t.parsed;
  $('#tidySum').textContent = live.length ? '제안 ' + live.length + '개 · 남은 것 ' + left + '개' : '고칠 곳이 없다는 답입니다. 문장은 그대로 둡니다.';
  const notes = [];
  if(p.missing) notes.push('답에 빠진 문장 ' + p.missing + '개');
  if(p.odd) notes.push('원문과 너무 달라 믿기 어려운 제안 ' + p.odd + '개');
  $('#missing').hidden = !notes.length;
  $('#missing').textContent = notes.length ? notes.join(', ') + '는 받지 않고 본문 그대로 둡니다.' : '';
  $('#tidyAgain').hidden = Object.keys(t.dec).length > 0;
}
function renderReview(){
  $('#tidyDoc').innerHTML = tidy.items.map(cardHtml).join('');
  renderSum();
}
$('#tidyDoc').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]'), c = b && b.closest('.tc');
  if(c) tidyDecide(c.dataset.id, b.dataset.act);
});
let undoSt = null, undoMsg = '';
$('#tidyDone').onclick = () => closeSheet('tidyDlg');
/* 창을 닫으면 끝. 고른 것이 있으면 지난번 정리한 자리를 남기고, 한꺼번에 되돌릴 수 있게 알림을 띄운다 */
function finishTidy(){
  const t = tidy;
  if(!t || !t.live) return;
  t.live = false; tidy = null;
  if(!Object.keys(t.dec).length || t.gone) return;
  lt.mark = t.mark; saveLt();
  const c = t.cnt || {}, parts = [];
  for(const [k, l] of [['edit', '손질'], ['del', '삭제'], ['brick', '브릭스로'], ['mat', '소재 넣기']]) if(c[k]) parts.push(l + ' ' + c[k]);
  if(!parts.length) return;
  let last = null; for(let k = t.refs.length - 1; k >= 0 && !last; k--){ const x = t.refs[k]; if(x && x.isConnected) last = x; }
  if(last){ const r = document.createRange(); r.selectNodeContents(last); r.collapse(false); setCaret(r); last.scrollIntoView({block: 'center'}); }
  undoMsg = '정리를 반영했습니다 · ' + parts.join(' · ') + '.';
  undoSt = {html: t.html0, frags: t.frags0, mark: t.mark0};
  notice(undoMsg, '모두 되돌리기', () => {
    if(!undoSt) return;
    paper.innerHTML = undoSt.html; lt.frags = undoSt.frags; lt.mark = undoSt.mark; undoSt = null;
    $('#notice').hidden = true; W.onEdit(); W.outline(); saveLt(); renderFragCount(); toast('정리하기 전으로 되돌렸습니다', 3000);
  });
}

/* ================= bricks: 조각함 ================= */
function renderFragCount(){ const n = lt ? lt.frags.length : 0; $('#fragN').textContent = n ? String(n) : ''; }
const fmtDay = t => { const d = new Date(t); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; };
function renderFrags(){
  const ul = $('#frags'); ul.textContent = '';
  const fs = lt.frags;
  renderFragCount();
  if(!fs.length){ ul.innerHTML = '<li class="hint">아직 조각이 없습니다. 위에 생각을 적어 두거나, build할 때 원고 속 메모를 조각으로 옮길 수 있습니다.</li>'; return; }
  for(const f of fs.slice().reverse()){
    const li = document.createElement('li'); li.className = 'f';
    if(f.k && f.k.length){ const kk = document.createElement('div'); kk.className = 'fk'; f.k.forEach(w => { const s = document.createElement('span'); s.textContent = w; kk.appendChild(s); }); li.appendChild(kk); }
    const t = document.createElement('p'); t.className = 'ft'; t.textContent = f.t; li.appendChild(t);
    const m = document.createElement('div'); m.className = 'fm';
    const info = document.createElement('span');
    info.textContent = fmtDay(f.at) + ' · ' + (f.src === 'memo' ? '원고에서 옮김' : '직접 적음') + (f.used ? ' · 본문에 ' + f.used + '번 씀' : '');
    const put = document.createElement('button'); put.type = 'button'; put.className = 'ghost fput'; put.textContent = '본문에 넣기';
    put.title = '조각함을 열기 전 커서가 있던 자리에 넣습니다';
    put.onclick = () => insertFrag(f);
    const del = document.createElement('button'); del.type = 'button'; del.className = 'ghost fdel'; del.textContent = '삭제';
    let armT;
    del.onclick = () => {
      if(!del.classList.contains('arm')){ del.classList.add('arm'); del.textContent = '정말 삭제'; armT = setTimeout(() => { del.classList.remove('arm'); del.textContent = '삭제'; }, 3000); return; }
      clearTimeout(armT); lt.frags = lt.frags.filter(x => x.id !== f.id); saveLt(); renderFrags();
    };
    const bx = document.createElement('span'); bx.className = 'fbtns'; bx.append(put, del);
    m.append(info, bx); li.appendChild(m); ul.appendChild(li);
  }
}
/* 조각을 본문에 넣기: 조각함을 열기 전 커서가 있던 자리에. 붙여 넣기와 같은 방식이라 Ctrl+Z로 되돌릴 수 있고, 줄바꿈은 새 문단이 된다 */
function insertFrag(f){
  const r0 = lastRange && paper.contains(lastRange.startContainer) && paper.contains(lastRange.endContainer) ? lastRange.cloneRange() : null;
  if(!r0){ toast('본문에서 넣을 자리를 먼저 누른 뒤 다시 열어 주세요', 3500); return; }
  const txt = String(f.t || '').trim();
  if(!txt) return;
  r0.collapse(false);
  const b = blockOf(r0.endContainer);
  let before = '', after = '';
  if(b){
    const rb = document.createRange(); rb.selectNodeContents(b); rb.setEnd(r0.endContainer, r0.endOffset); before = rb.toString().slice(-1);
    const ra = document.createRange(); ra.selectNodeContents(b); ra.setStart(r0.endContainer, r0.endOffset); after = ra.toString().slice(0, 1);
  }
  const lead = before && !/\s/.test(before) ? ' ' : '', tail = after && !/[\s.,!?…⋯”’)」』〉》]/.test(after) ? ' ' : '';
  closeSheet('fragDlg');
  paper.focus({preventScroll: true});
  const s = getSelection(); s.removeAllRanges(); s.addRange(r0);
  document.execCommand('insertText', false, lead + txt + tail);
  const lf = lt.frags.find(x => x.id === f.id); if(lf) lf.used = (lf.used || 0) + 1;
  saveLt();
  toast('조각을 본문에 넣었습니다', 2500);
}
function saveNote(){
  const ta = $('#note'), t = ta.value.trim();
  ta.value = '';
  if(!t || !W.cur()) return;
  lt.frags.push({id: newId(), t, k: [], at: Date.now(), src: 'note', used: 0});
  saveLt(); renderFrags(); toast('조각으로 저장했습니다', 2500);
}
$('#fragBtn').onclick = () => { openSheet('fragDlg'); renderFrags(); if(!narrow()) $('#note').focus(); };
$('#noteSave').onclick = saveNote;

/* ================= 스토밍: 넣은 내용·조각함·자료 → 기승전결(8단계) 개요 · 인물표 · 연표 =================
   쌓아 가는 정리: storming을 누르면 브레인스토밍 칸에 새로 넣은 내용과 조각함·자료(고르면 본문도)를 지금까지 정리한 개요에 합쳐
   다시 기승전결로 정리하고, 칸은 비워 「넣은 내용」(inputs)에 남긴다. 만들 것(make)은 개요·인물·연표에서 고른다.
   lt.storm = {brain, readMs, make: {out, cast, time}, band, inputs: [{at, t}], target, endroll, cur, out, hist, cast, time, sync, ctDirty, outAt, ctAt, view, at}
   out  = {read, logline, kw: [], people: [{name, role, note}], phases: {reason: {t, s, b: []}, …}, pin: {칸: true}}
   cast = [{id, name, role, age, desc, want, lack, arc, rel, mine}]   time = [{id, when, what, who, ph, mine}]
   개요는 결말을 못 박는 틀이 아니라 작가가 길을 찾을 때 보는 지도다. */
const PH = [
  {k: 'reason', n: '리즌', g: '기', w: 5, d: '독자가 작품 세계에 빠져들게 하는 첫머리'},
  {k: 'setup', n: '셋업', g: '기', w: 20, d: '주인공을 중심으로 주요 관계가 서고, 갈등과 엇갈림이 조금씩 드러난다'},
  {k: 'adhoc', n: '애드혹 패러다임', g: '승', w: 10, d: '인물들이 임시로 만든 틀. 관계가 뚜렷해지는 전반부의 클라이맥스'},
  {k: 'sag', n: '새그', g: '승', w: 15, d: '빠른 전개가 멎고 긴장이 풀리며 템포가 늦어진다. 일상이나 축제 같은 장면, 다음 파국의 전조'},
  {k: 'dead', n: '데드 센터', g: '전', w: 15, d: '주인공의 상황이 급전직하한다. 마이너스의 클라이맥스'},
  {k: 'dash', n: '대시업', g: '전', w: 10, d: '밑바닥에서 단숨에 상황을 호전시킨다'},
  {k: 'climax', n: '클라이맥스', g: '결', w: 15, d: '복잡해진 이야기가 단숨에 수렴한다. 가장 많은 지면과 촘촘한 묘사, 갑자기 느려지기도 한다'},
  {k: 'newb', n: '뉴 비기닝', g: '결', w: 5, d: '새로운 일상, 주요 인물의 성장'},
  {k: 'endroll', n: '엔드롤', g: '결', w: 5, d: '이야기가 끝난 뒤의 여운', opt: true}
];
const CURVE = [[0, 0], [5, .25], [9, .31], [13, .24], [17, .33], [21, .27], [25, .32], [35, .5], [38, .12], [42, .16], [46, .1], [50, .13], [58, -.32], [65, -.5], [75, .15], [85, .93], [88, 1], [90, .2], [95, .17], [100, .17]];
const CF = [['role', '자리'], ['age', '나이·신분'], ['desc', '외모·성격'], ['want', '바라는 것'], ['lack', '결핍·비밀'], ['arc', '변화 (처음 → 끝)'], ['rel', '관계']];
let stBusy = null, stRv = null, stCT = null, reflT = null;
const stOpen = new Set(), stAuto = new Set();
const stS = () => { const s = lt.storm || (lt.storm = {brain: '', target: 0, endroll: false, cur: null, out: null, hist: [], cast: null, time: null, sync: null, view: 'out', at: 0}); stMig(s); return s; };
/* 옛 스토밍 기록 맞추기: 본문 읽기는 기본 끔(옛 useMs는 원고를 원고로 읽어 개요 쓰는 경우 끌려가서 버림), 만들 것은 있던 것 기준, 분량 띠는 기본 끔, 고정 칸은 없앰 */
function stMig(s){
  if(!s || s.v2) return;
  s.readMs = false; delete s.useMs;
  s.make = {out: true, cast: !!s.cast, time: !!s.cast};
  s.band = false; s.inputs = Array.isArray(s.inputs) ? s.inputs : [];
  if(s.out) delete s.out.pin;
  s.v2 = 1;
}
const stList = s => PH.filter(p => !p.opt || s.endroll);
const stTotal = s => stList(s).reduce((a, p) => a + p.w, 0);
const stAmt = (p, s) => s.target ? '약 ' + Math.max(1, Math.round(s.target * p.w / stTotal(s))) + '매' : Math.round(p.w / stTotal(s) * 100) + '%';
const phName = (k, s) => { if(k === 'pre') return '이야기 전'; const l = stList(s), i = l.findIndex(p => p.k === k); return i >= 0 ? (i + 1) + '. ' + l[i].n : ''; };
const toStr = v => typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
const toArr = v => Array.isArray(v) ? v : [];
const clone = x => JSON.parse(JSON.stringify(x));
function stNorm(j){
  j = j && typeof j === 'object' ? j : {};
  const o = {read: toStr(j.read), logline: toStr(j.logline), kw: toArr(j.kw).map(toStr).filter(Boolean).slice(0, 15),
    people: toArr(j.people).map(p => ({name: toStr(p && p.name), role: toStr(p && p.role), note: toStr(p && p.note)})).filter(p => p.name).slice(0, 12),
    phases: {}, pin: {}};
  const ph = j.phases && typeof j.phases === 'object' ? j.phases : {};
  for(const p of PH){ const x = ph[p.k]; if(x && typeof x === 'object') o.phases[p.k] = {t: toStr(x.t), s: toStr(x.s), b: toArr(x.b).map(toStr).filter(Boolean).slice(0, 8)}; }
  return o;
}
const derivePeople = cast => (cast || []).filter(c => c.name).map(c => ({name: c.name, role: c.role || '', note: [c.want, c.lack].filter(Boolean).join(' / ')}));
function stFill(s){
  if(!s) return;
  stMig(s);
  if(s.out) s.out.phases = s.out.phases || {};
  if(!Array.isArray(s.cast)) return;
  if(!Array.isArray(s.time)) s.time = [];
  if(!s.sync) s.sync = {cast: clone(s.cast), time: clone(s.time)};
  if(s.out) s.out.people = derivePeople(s.cast);
}
const keyGet = (o, k) => k.startsWith('ph:') ? (o.phases || {})[k.slice(3)] : o[k];
function keySet(o, k, v){ if(k.startsWith('ph:')){ o.phases = o.phases || {}; if(v === undefined) delete o.phases[k.slice(3)]; else o.phases[k.slice(3)] = v; } else o[k] = v; }
const peopleText = ps => (ps || []).map(p => [p.name, p.role, p.note].filter(Boolean).join(' | ')).join('\n');
function keyText(o, k){
  if(!o) return '';
  if(k === 'read' || k === 'logline') return o[k] || '';
  if(k === 'kw') return (o.kw || []).join(', ');
  if(k === 'people') return peopleText(o.people);
  const ph = (o.phases || {})[k.slice(3)];
  return ph ? [ph.t, ph.s].concat((ph.b || []).map(x => '· ' + x)).filter(Boolean).join('\n') : '';
}
function keyLabel(k, s){
  if(k === 'read') return '이야기의 뼈대'; if(k === 'logline') return '로그라인'; if(k === 'kw') return '핵심어'; if(k === 'people') return '인물';
  return phName(k.slice(3), s) || k;
}
const stKeys = s => ['read', 'logline', 'kw', 'people'].concat(stList(s).map(p => 'ph:' + p.k));
function pushHist(s, why, full){
  if(!s.out && !full) return;
  const x = {at: Date.now(), why, out: s.out ? clone(s.out) : null};
  if(full){ x.cast = s.cast ? clone(s.cast) : null; x.time = s.time ? clone(s.time) : null; x.inputs = clone(s.inputs || []); x.brain = s.brain || ''; }   // 초기화 전: 통째로
  s.hist = [x].concat(s.hist || []).slice(0, 10);
}
function msExcerpt(){
  const t = blocks().map(b => norm(textOf(b))).filter(Boolean).join('\n');
  return t.length <= 6000 ? t : t.slice(0, 2500) + '\n…(중략)…\n' + t.slice(-3000);
}
function outJson(s){
  const x = {read: s.out.read, logline: s.out.logline, kw: s.out.kw, people: s.out.people, phases: {}};
  stList(s).forEach(p => { if(s.out.phases[p.k]) x.phases[p.k] = s.out.phases[p.k]; });
  return JSON.stringify(x);
}
const ctJson = (cast, time, withIds) => JSON.stringify({
  cast: (cast || []).map(c => { const o = {}; if(withIds){ o.id = c.id; if(c.mine) o.mine = true; } ['name'].concat(CF.map(f => f[0])).forEach(f => { if(c[f]) o[f] = c[f]; }); return o; }),
  time: (time || []).map(t => { const o = {}; if(withIds){ o.id = t.id; if(t.mine) o.mine = true; } ['when', 'what', 'who', 'ph'].forEach(f => { if(t[f]) o[f] = t[f]; }); return o; })
});
function outFormat(s){ return JSON.stringify({read: '…', logline: '…', kw: ['…'], people: [{name: '…', role: '…', note: '…'}], phases: Object.fromEntries(stList(s).map(p => [p.k, {t: '…', s: '…', b: ['…']}]))}); }
function phaseLines(s){
  const L = ['', '[기승전결과 8단계] 이야기를 기·승·전·결로 나누고, 그 안을 두 단계씩 나눈 틀이다(결에 엔드롤이 붙기도 한다). 결말을 못 박는 틀이 아니라 작가가 길을 찾을 때 보는 지도다.'];
  stList(s).forEach((p, i) => L.push(p.g + ' ' + (i + 1) + '. ' + p.n + ' (키 ' + p.k + ', 분량 ' + Math.round(p.w / stTotal(s) * 100) + '%): ' + p.d));
  L.push('높낮이: 클라이맥스의 정점은 애드혹 패러다임 정점의 두 배쯤이고, 데드 센터는 애드혹 정점만큼 깊이 떨어진다. 0 아래로 떨어지는 단계는 데드 센터뿐이다.');
  return L;
}
/* ================= 스토밍 자료: 글 파일·그림 =================
   lt.mats = [{id, k: 't'(글)|'i'(그림), n(이름), at, mt(고친 때), ch(글자 수), w, h, memo, off(읽지 않음), del(지운 때)}]
   목록은 원고 기록과 함께 드라이브로 오간다(app.js mergeLt가 자료마다 합치고, 지운 표시는 남긴다).
   내용(뽑은 글, 줄인 그림)은 이 기기 IndexedDB 'wongo-mats'와 드라이브 'LWRITE/스토밍 자료 (지우지 마세요)'에 자료마다 한 파일.
   스토밍(개요·인물·연표)을 부를 때 켜 둔 자료를 함께 보낸다: 글은 다 합쳐 앞에서부터 MAT_TXT자, 그림은 MAT_IMG장까지 */
const MAT_TXT = 60000, MAT_IMG = 10, MAT_PX = 1600;
const MDB = {
  db: null,
  open(){
    return this.db || (this.db = new Promise((ok, bad) => {
      const q = indexedDB.open('wongo-mats', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('m', {keyPath: 'id'});
      q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); MDB.db = null; }; ok(q.result); };
      q.onerror = () => { MDB.db = null; bad(q.error); };
    }));
  },
  async run(mode, fn){
    const db = await this.open();
    return new Promise((ok, bad) => {
      const t = db.transaction('m', mode), r = fn(t.objectStore('m'));
      t.oncomplete = () => ok(r ? r.result : undefined); t.onerror = () => bad(t.error); t.onabort = () => bad(t.error);
    });
  },
  get(id){ return this.run('readonly', st => st.get(id)).catch(() => null); },
  put(x){ return this.run('readwrite', st => st.put(x)); },
  del(id){ return this.run('readwrite', st => st.delete(id)).catch(() => {}); },
  all(){ return this.run('readonly', st => st.getAll()).catch(() => []); }
};
const matsLive = () => (lt.mats || []).filter(x => !x.del);
const isImgFile = f => /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || '');
const fmtChars = n => n >= 10000 ? (Math.round(n / 1000) / 10).toString() + '만 자' : n.toLocaleString() + '자';
async function shrinkImage(f){
  let src;
  try{ src = await createImageBitmap(f); }
  catch(e){
    src = await new Promise((ok, bad) => {
      const u = URL.createObjectURL(f), im = new Image();
      im.onload = () => { ok(im); setTimeout(() => URL.revokeObjectURL(u), 0); };
      im.onerror = () => { URL.revokeObjectURL(u); bad(new Error('img')); };
      im.src = u;
    });
  }
  const w0 = src.naturalWidth || src.width, h0 = src.naturalHeight || src.height;
  if(!w0 || !h0) throw new Error('img');
  const k = Math.min(1, MAT_PX / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(src, 0, 0, w, h);
  if(src.close) src.close();
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
  if(!blob) throw new Error('img');
  return {blob, w, h};
}
async function fileText(f){
  const B = window.__books;
  let paras;
  if(await B.isEpubFile(f)) paras = (await B.epubBook(f)).paras.filter(p => !p.pg);
  else if((await B.sniff(f)) === 'pdf') paras = (await B.pdfBook(f)).paras;
  else paras = await B.readTextDoc(f);
  const t = paras.map(p => B.paraText(p)).join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if(!t) throw new Error('empty');
  return t;
}
const blobB64 = b => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => bad(r.error); r.readAsDataURL(b); });
let matReading = 0;
async function addMats(files){
  files = [...(files || [])];
  if(!files.length || !ltId || !W.cur() || W.cur().id !== ltId) return;
  const ms = ltId;
  for(const f of files){
    matReading++; setMatNote('「' + f.name + '」 읽는 중…');
    try{
      const id = newId(), now = Date.now(), img = isImgFile(f);
      let meta, rec;
      if(img){ const p = await shrinkImage(f); meta = {id, k: 'i', n: f.name, at: now, mt: now, w: p.w, h: p.h}; rec = {id, ms, k: 'i', blob: p.blob, up: false, at: now}; }
      else { const t = await fileText(f); meta = {id, k: 't', n: f.name, at: now, mt: now, ch: t.length}; rec = {id, ms, k: 't', text: t, up: false, at: now}; }
      if(ltId !== ms) break;   // 읽는 사이 다른 원고로 옮겨 갔으면 그만
      await MDB.put(rec);
      (lt.mats || (lt.mats = [])).push(meta); markLt();
    }catch(e){
      toast('「' + f.name + '」 ' + (isImgFile(f) ? '그림을 읽지 못했습니다(이 기기에서 열 수 없는 형식일 수 있습니다)' : '— ' + window.__books.errText(e)), 6000);
    }finally{ matReading--; }
  }
  renderMats(true); matSyncSoon(1500);
}
/* 자료 목록 그리기. 메모를 치는 중이면(force가 아니면) 다시 그리지 않는다 */
let matUrls = [];
async function renderMats(force){
  const ul = $('#stMatList'); if(!ul) return;
  if(!force && ul.contains(document.activeElement)) return;
  const list = matsLive(), ms = ltId;
  const recs = await Promise.all(list.map(m => MDB.get(m.id)));
  if(ltId !== ms) return;
  matUrls.forEach(u => URL.revokeObjectURL(u)); matUrls = [];
  ul.innerHTML = '';
  list.forEach((m, i) => {
    const r = recs[i];
    const li = document.createElement('li'); li.className = 'mat' + (m.off ? ' off' : ''); li.dataset.id = m.id;
    li.innerHTML = '<div class="mat-th"></div><div class="mat-b"><div class="mat-n"></div><div class="mat-i"></div>'
      + '<input class="mat-memo" type="text" maxlength="300" aria-label="자료 메모" placeholder="AI에게 알려 줄 메모 (비워도 됨)"></div>'
      + '<div class="mat-c"><label class="mat-on" title="스토밍할 때 이 자료를 함께 읽습니다"><input type="checkbox"> 읽기</label><button type="button" class="ghost fdel">삭제</button></div>';
    const th = li.querySelector('.mat-th');
    if(m.k === 'i' && r && r.blob){ const u = URL.createObjectURL(r.blob); matUrls.push(u); const im = document.createElement('img'); im.alt = ''; im.src = u; th.appendChild(im); }
    else th.textContent = m.k === 'i' ? '그림' : '글';
    li.querySelector('.mat-n').textContent = m.n;
    li.querySelector('.mat-n').title = m.n;
    li.querySelector('.mat-i').textContent = (m.k === 'i' ? '그림' + (m.w ? ' · ' + m.w + '×' + m.h : '') : '글 · ' + fmtChars(m.ch || 0)) + (r ? '' : ' · 이 기기에 아직 없음(드라이브에서 받으면 읽힘)');
    const memo = li.querySelector('.mat-memo'); memo.value = m.memo || '';
    memo.addEventListener('input', () => { m.memo = memo.value; m.mt = Date.now(); markLt(); });
    const on = li.querySelector('.mat-on input'); on.checked = !m.off;
    on.onchange = () => { m.off = !on.checked; if(!m.off) delete m.off; m.mt = Date.now(); li.classList.toggle('off', !on.checked); markLt(); matNote(); };
    const del = li.querySelector('.fdel'); let armT;
    del.onclick = () => {
      if(!del.classList.contains('arm')){ del.classList.add('arm'); del.textContent = '정말 삭제'; armT = setTimeout(() => { del.classList.remove('arm'); del.textContent = '삭제'; }, 3000); return; }
      clearTimeout(armT);
      m.del = m.mt = Date.now(); markLt(); MDB.del(m.id);
      renderMats(true); matSyncSoon(1500);
    };
    ul.appendChild(li);
  });
  matNote();
}
let matNoteTxt = '';
function setMatNote(t){ matNoteTxt = t || ''; matNote(); }
function matNote(){
  const el = $('#stMatNote'); if(!el) return;
  if(matReading && matNoteTxt){ el.textContent = matNoteTxt; return; }
  const on = matsLive().filter(m => !m.off), ch = on.filter(m => m.k === 't').reduce((a, m) => a + (m.ch || 0), 0), im = on.filter(m => m.k === 'i').length;
  const L = [];
  if(ch > MAT_TXT) L.push('글 자료가 길어 스토밍에는 앞에서부터 ' + fmtChars(MAT_TXT) + '까지만 읽힙니다.');
  if(im > MAT_IMG) L.push('그림은 위에서부터 ' + MAT_IMG + '장까지만 함께 보냅니다.');
  el.textContent = L.join(' ');
}
/* 드라이브와 맞추기(지금 원고): 지운 자료는 이 기기와 드라이브에서 치우고, 안 올린 것은 올리고, 이 기기에 없는 것은 받는다 */
const matDrive = () => { const D = W.Drive && W.Drive.mats; return D && D.ready() ? D : null; };
const matQ = id => "trashed=false and appProperties has { key='kind' and value='mat' } and appProperties has { key='matId' and value='" + String(id).replace(/'/g, '') + "' }";
let matSyncT = null, matSyncing = null;
function matSyncSoon(ms){ clearTimeout(matSyncT); matSyncT = setTimeout(() => { matSync(); }, ms == null ? 2000 : ms); }
function matSync(){ return matSyncing || (matSyncing = matSync1().finally(() => { matSyncing = null; })); }
async function matSync1(){
  const ms = ltId; if(!ms) return;
  const metas = (lt.mats || []).slice(), D = matDrive();
  let got = false;
  const gone = new Set(lsGet('mat-gone', []));
  try{
    for(const m of metas.filter(x => x.del)){
      await MDB.del(m.id);
      if(D && !gone.has(m.id)){
        for(const f of await D.find(matQ(m.id), 'id')) await D.patch(f.id, {trashed: true});
        gone.add(m.id); lsSet('mat-gone', [...gone].slice(-500));
      }
    }
    for(const m of metas.filter(x => !x.del)){
      const r = await MDB.get(m.id);
      if(r && r.up) continue;
      if(!D) continue;
      const ex = await D.find(matQ(m.id), 'id');
      if(r){
        if(!ex.length){
          const dir = await D.folder(), title = ($('#title').value || '').trim().slice(0, 40);
          const mime = r.k === 'i' ? 'image/jpeg' : 'text/plain';
          const name = (title ? '「' + title + '」 ' : '') + m.n.replace(/[\\/]/g, ' ').slice(0, 100) + (r.k === 'i' ? (/\.jpe?g$/i.test(m.n) ? '' : '.jpg') : (/\.txt$/i.test(m.n) ? '' : '.txt'));
          await D.upload(null, {name, parents: [dir], mimeType: mime, appProperties: {kind: 'mat', matId: m.id, wpId: ms}}, r.k === 'i' ? r.blob : new Blob([r.text], {type: 'text/plain;charset=utf-8'}), mime);
        }
        await MDB.put(Object.assign({}, r, {up: true}));
      } else if(ex.length){
        const b = await D.media(ex[0].id);
        await MDB.put(m.k === 'i' ? {id: m.id, ms, k: 'i', blob: new Blob([b], {type: 'image/jpeg'}), up: true, at: m.at} : {id: m.id, ms, k: 't', text: await b.text(), up: true, at: m.at});
        got = true;
      }
    }
    // 이 원고 목록에 없는 자료(다른 기기에서 지운 뒤 지운 표시마저 없는 것)는 한 시간 지나면 이 기기에서 치운다
    const ids = new Set(metas.map(x => x.id)), old = Date.now() - 3600e3;
    for(const r of await MDB.all()) if(r.ms === ms && !ids.has(r.id) && r.up && (r.at || 0) < old) await MDB.del(r.id);
  }catch(e){ if(e && e.code === 'notfound' && D) D.forget(); }
  if(got && ltId === ms && !$('#stormDlg').hidden) renderMats();
}
/* 스토밍에 보낼 자료: 글은 프롬프트 줄로, 그림은 프롬프트 뒤에 붙일 조각으로 */
async function matsFor(){
  const list = matsLive().filter(m => !m.off);
  if(!list.length) return {lines: [], parts: [], miss: [], n: 0};
  if((await Promise.all(list.map(m => MDB.get(m.id)))).some(r => !r)) await matSync();   // 이 기기에 없는 것은 먼저 받아 본다
  const lines = [], parts = [], miss = [];
  let budget = MAT_TXT, ti = 0, ii = 0;
  for(const m of list){
    const r = await MDB.get(m.id);
    if(!r){ miss.push(m.n); continue; }
    const head = '「' + m.n + '」' + (m.memo && m.memo.trim() ? ' — 작가 메모: ' + m.memo.trim() : '');
    if(m.k === 't'){
      if(budget <= 0) continue;
      let t = r.text || '', cut = '';
      if(t.length > budget){ cut = '\n(…뒷부분 ' + fmtChars(t.length - budget) + '는 길어서 뺐다)'; t = t.slice(0, budget); }
      budget -= t.length; ti++;
      lines.push('', '[글 자료 ' + ti + '] ' + head, t + cut);
    } else {
      if(ii >= MAT_IMG || !r.blob) continue;
      ii++;
      parts.push({text: '[그림 자료 ' + ii + '] ' + head}, {inline_data: {mime_type: 'image/jpeg', data: await blobB64(r.blob)}});
    }
  }
  if(ii) lines.push('', '[그림 자료] 그림 ' + ii + '장이 이 글 맨 뒤에 붙어 있다. 그림마다 앞에 이름과 작가 메모가 있다. 그림에서 보이는 장소·사물·인물의 생김새·빛과 분위기를 구체적으로 읽어 쓴다.');
  if(ti || ii) lines.unshift('', '[자료] 작가가 붙인 참고 자료다. 인물·장소·사건·분위기·디테일을 여기서 가져다 쓰되, 자료를 요약해 옮기지 말고 이야기에 녹인다. 자료와 브레인스토밍이 어긋나면 브레인스토밍을 따른다.');
  return {lines, parts, miss, n: ti + ii};
}
$('#stMatDev').onclick = () => $('#stMatIn').click();
$('#stMatIn').onchange = () => { const fs = [...$('#stMatIn').files]; $('#stMatIn').value = ''; addMats(fs); };
$('#stMatDrv').onclick = () => { if(W.Drive && W.Drive.pickMat) W.Drive.pickMat(fs => addMats(fs)); };
// 그림을 브레인스토밍 칸에 붙여 넣거나, 파일을 브레인스토밍 쪽으로 끌어다 놓아도 자료가 된다
$('#stBrain').addEventListener('paste', e => {
  const fs = [...((e.clipboardData && e.clipboardData.files) || [])].filter(isImgFile);
  if(fs.length){ e.preventDefault(); addMats(fs.map((f, i) => f.name && f.name !== 'image.png' ? f : new File([f], '붙여 넣은 그림 ' + new Date().toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit'}).replace(/\s/g, '') + (i ? '-' + (i + 1) : '') + '.png', {type: f.type}))); }
});
$('#stInBox').addEventListener('dragover', e => { if(e.dataTransfer && [...e.dataTransfer.types].includes('Files')){ e.preventDefault(); $('#stInBox').classList.add('drop'); } });
$('#stInBox').addEventListener('dragleave', e => { if(!$('#stInBox').contains(e.relatedTarget)) $('#stInBox').classList.remove('drop'); });
$('#stInBox').addEventListener('drop', e => { $('#stInBox').classList.remove('drop'); const fs = [...((e.dataTransfer && e.dataTransfer.files) || [])]; if(fs.length){ e.preventDefault(); addMats(fs); } });
document.addEventListener('wongo:synced', () => { if(ltId && (lt.mats || []).length) matSyncSoon(3000); });

/* 스토밍에 실을 재료: 새로 넣은 내용, 조각함(늘), 자료, 본문(고를 때만 — 개요를 본문에 쓰는 경우도 있어 '원고'라고 못 박지 않음) */
function stFragLines(){
  const fs = (lt.frags || []).slice(-80), L = []; let total = 0;
  for(let i = fs.length - 1; i >= 0; i--){ const t = norm(fs[i].t || ''); if(!t) continue; total += Math.min(1500, t.length); if(total > 20000) break; L.unshift('- ' + (fs[i].k && fs[i].k.length ? '(' + fs[i].k.join(', ') + ') ' : '') + clip(t, 1500)); }
  return L.length ? ['', '[조각함] 작가가 모아 둔 소재. 이야기에 들어갈 자리를 찾아 넣는다'].concat(L) : [];
}
function materialLines(s, mx, newText){
  const L = ['', '[새로 넣은 내용]', newText == null ? (s.brain.trim() || '(없음)') : (newText || '(없음 — 지금 개요와 조각함·자료를 다시 정리)')];
  L.push(...stFragLines());
  if(mx && mx.lines.length) L.push(...mx.lines);
  if(s.readMs){
    const ex = msExcerpt(), title = $('#title').value.trim();
    if(ex) L.push('', '[본문] 작가가 이 문서에 쓰고 있는 글이다(원고일 수도, 작가가 직접 짠 개요일 수도 있다)' + (title ? ' 「' + title + '」' : ''), ex);
  }
  return L;
}
function stormPrompt(s, mode, ask, mx, newText){
  const L = [];
  L.push(mode === 'ask' ? stWho() + '가 세운 개요를 작가의 지시대로 고쳐 줘.'
    : mode === 'merge' ? '[지금까지 정리한 개요]에 [새로 넣은 내용]과 [조각함]·자료를 합쳐 ' + stNoun() + ' 개요를 기승전결(8단계)로 다시 정리해 줘.'
    : stWho() + '가 넣은 내용과 [조각함]·자료를 읽고 ' + stNoun() + ' 개요를 기승전결(8단계)로 정리해 줘.');
  L.push(...phaseLines(s));
  L.push('', '쓰는 법');
  if(mode !== 'ask'){
    L.push('- 작가가 적은 인물, 사건, 장면, 이미지, 문장을 빠짐없이 살려 이야기 속 제자리 단계에 넣는다. 작가가 쓴 것과 어긋나게 바꾸지 않는다.');
    L.push('- 작가가 넣지 않은 사건을 지어내지 않는다. 아직 내용이 없는 단계는 t를 "(아직 없음)"으로 적고 s와 b는 비운다. 앞뒤를 잇는 데 꼭 필요한 연결만 짧게 메운다.');
    if(mode === 'merge'){
      L.push('- [지금까지 정리한 개요]는 작가가 앞서 넣은 내용을 정리하고 작가가 직접 고친 것이다. 그 내용을 빼거나 뜻을 바꾸지 말고, [새로 넣은 내용]을 이야기 속 제자리에 합친다. 새 내용이 지금 개요와 어긋나면 새 내용을 따른다.');
      L.push('- 새 내용이 이야기의 다른 부분(예: 2부)이면 그 부분의 단계를 채우고, 합치면서 단계 사이로 옮겨야 할 사건은 옮긴다. 앞서 "(아직 없음)"이던 단계도 새 내용이 있으면 채운다.');
    }
  }
  L.push('- read: 이 이야기의 뼈대를 한두 문장으로. "무엇이 결핍된 인물이 어떤 장애물을 만나 무엇을 얻거나 잃는 이야기" 같은 꼴');
  L.push('- logline: 한 문장 로그라인');
  L.push('- kw: 핵심어 5~10개');
  L.push('- people: 주요 인물 2~6명. name, role(이야기 속 자리), note(바라는 것, 결핍, 비밀 따위를 한두 구절로)');
  L.push('- phases: 단계마다 t(한 줄 요약), s(줄거리 2~4문장), b(그 단계에 꼭 들어갈 장면이나 요소 2~4개)');
  L.push('- 문장은 담백한 한국어로 쓴다. 교훈이나 평가를 덧붙이지 않는다.');
  if(s.target) L.push('- 목표 분량은 원고지 ' + s.target + '매다. 단계마다 분량에 맞는 만큼의 사건을 잡는다.');
  if(mode === 'ask') L.push('- [지금 개요]를 [작가의 지시]대로 고친다. 지시와 상관없는 칸은 글자 하나 바꾸지 말고 그대로 적는다. 한 칸을 고쳐서 다른 칸과 어긋나면 그 칸도 맞춰 고친다.');
  if(s.cast && mode !== 'new') L.push('- [인물표]와 [연표]는 작가가 정리한 것이다. 개요가 이것과 어긋나지 않게 한다(새로 넣은 내용과 어긋나면 새 내용을 따른다).');
  L.push('', '답은 JSON 하나만 쓴다. 형식:', outFormat(s));
  if(mode !== 'new' && s.out){
    L.push('', mode === 'merge' ? '[지금까지 정리한 개요]' : '[지금 개요]', outJson(s));
    if(s.cast){ const ct = JSON.parse(ctJson(s.cast, s.time, false)); L.push('', '[인물표]', JSON.stringify(ct.cast), '', '[연표]', JSON.stringify(ct.time)); }
  }
  if(mode === 'ask') L.push('', '[작가의 지시]', ask);
  else L.push(...materialLines(s, mx, newText));
  return L.join('\n');
}
function donePrompt(s, mx, newText, want){
  const both = want.cast && want.time, what = both ? '인물표와 연표' : want.cast ? '인물표' : '연표';
  const L = [(s.out ? stNoun() + ' 개요와 넣은 내용을 바탕으로 ' : stWho() + '가 넣은 내용과 조각함·자료를 바탕으로 ') + what + '를 정리해 줘.', ''];
  if(want.cast) L.push('- cast(인물표): 나오는 주요 인물과 꼭 필요한 주변 인물. 항목은 name, role(이야기 속 자리), age(나이·신분), desc(외모와 성격 한두 문장), want(바라는 것), lack(결핍이나 비밀), arc(이야기 처음과 끝의 변화를 "처음 → 끝" 꼴로), rel(다른 인물과의 관계).');
  if(want.time) L.push('- time(연표): 이야기 속 사건을 실제로 일어난 시간 순서대로 적는다(서술 순서가 아님). 이야기가 시작되기 전의 일도 필요한 만큼 넣는다. 항목은 when(때: 정해져 있으면 구체적으로, 아니면 "이야기 3년 전", "첫날 밤"처럼), what(일어난 일 한 문장), who(관련 인물 이름, 쉼표로), ph(이야기 전 일이면 "pre", 아니면 그 일이 놓이는 단계 키).');
  L.push('- 작가가 넣은 것을 바탕으로 하고, 없는 사실은 지어내지 않는다. 모르는 칸은 비운다.');
  if(s.cast) L.push('- [지금 인물표]·[지금 연표]에 새 내용을 합쳐 고친다. "mine": true 인 항목은 작가가 고친 것이니 그대로 적는다. 있던 항목은 id를 그대로 적고, 새 항목은 id를 비운다.');
  const fmt = {};
  if(want.cast) fmt.cast = [{id: '', name: '…', role: '…', age: '…', desc: '…', want: '…', lack: '…', arc: '… → …', rel: '…'}];
  if(want.time) fmt.time = [{id: '', when: '…', what: '…', who: '…', ph: 'pre'}];
  L.push('', '답은 JSON 하나만 쓴다. 형식:', JSON.stringify(fmt));
  L.push(...phaseLines(s));
  if(s.out) L.push('', '[개요]', outJson(s));
  if(s.cast){ const ct = JSON.parse(ctJson(s.cast, s.time, true)); if(want.cast) L.push('', '[지금 인물표]', JSON.stringify(ct.cast)); if(want.time) L.push('', '[지금 연표]', JSON.stringify(ct.time)); }
  L.push(...materialLines(s, mx, newText));
  return L.join('\n');
}
function reflectPrompt(s, before, after){
  const L = ['작가가 ' + stNoun() + '의 인물표와 연표를 고쳤다. 고친 내용이 개요에 들어가도록 개요를 고쳐 줘.', ''];
  L.push('- [고치기 전]과 [고친 뒤]를 견주어 바뀐 것만 반영한다. 바뀐 것과 상관없는 칸은 글자 하나 바꾸지 말고 그대로 적는다.');
  L.push('- people은 [고친 뒤]의 인물표를 따른다.');
  L.push('', '답은 개요 JSON 하나만 쓴다. 형식:', outFormat(s));
  L.push(...phaseLines(s));
  L.push('', '[지금 개요]', outJson(s));
  L.push('', '[고치기 전]', ctJson(before.cast, before.time, false));
  L.push('', '[고친 뒤]', ctJson(after.cast, after.time, false));
  return L.join('\n');
}
function setProg(t){ $('#stProg').textContent = t || ''; }
function setCT(text, acts){ stCT = {text, acts: acts || []}; const el = $('#stCT'); if(el) el.outerHTML = ctH(); }
function ctH(){
  if(!stCT || !stCT.text) return '<div id="stCT" hidden></div>';
  return '<div id="stCT"><span>' + esc(stCT.text) + '</span>' + stCT.acts.map(a => '<button type="button" data-act="' + a[0] + '">' + esc(a[1]) + '</button>').join('') + '</div>';
}
const stTier = () => prefs.tier === 'deep' ? 'deep' : prefs.tier === 'fast' ? 'fast' : 'mid';
async function sampleOutline(prompt, total, label, ctl, parts){
  return AI.generateJson(prompt, {signal: ctl.signal, tier: stTier(), parts, onText: ({text}) => {
    const n = (text.match(/"t"\s*:/g) || []).length;
    if(n) setProg(label + ' ' + Math.min(n, total) + ' / ' + total + '단계');
  }});
}
function stErr(e){ if(e && (e.code === 'no_key' || e.code === 'no_model')){ openAi('스토밍을 하려면 먼저 Gemini API 키가 필요합니다. 무료로 받을 수 있습니다.'); return AI.errorText(e); } return AI.errorText(e); }
const stMake = s => s.make || {out: true, cast: false, time: false};
async function runStorm(mode, ask){
  if(!W.cur() || stBusy) return;
  const s = stS();
  if(mode === 'ask'){ if(!ask || !s.out) return; }
  const make = stMake(s), newText = mode === 'ask' ? '' : s.brain.trim();
  if(mode !== 'ask'){
    if(!make.out && !make.cast && !make.time){ setProg('만들 것(개요·인물·연표)을 하나 이상 고르세요.'); return; }
    const has = newText || (lt.frags || []).some(f => norm(f.t || '')) || matsLive().some(m => !m.off) || (s.readMs && norm(plain())) || s.out || s.cast;
    if(!has){ setProg('브레인스토밍 칸에 정리할 내용을 넣어 주세요.'); $('#stBrain').focus(); return; }
  }
  if(!AI.hasKey()){ openAi('스토밍을 하려면 먼저 Gemini API 키가 필요합니다. 무료로 받을 수 있습니다.'); return; }
  stRv = null; renderStorm();
  const ctl = new AbortController(), ms = W.cur().id, total = stList(s).length;
  stBusy = {ctl, mode}; renderStormBusy();
  setProg(mode === 'ask' ? '지시를 읽는 중…' : '넣은 내용과 조각함을 읽는 중…');
  let absorbed = false;
  const absorb = () => {   // 새로 넣은 내용은 정리에 들어갔으니 칸을 비우고 「넣은 내용」에 남긴다
    if(absorbed || !newText) return; absorbed = true;
    s.inputs = [{at: Date.now(), t: newText}].concat(s.inputs || []).slice(0, 40);
    if(norm(s.brain) === norm(newText)) s.brain = ''; else s.brain = s.brain.replace(newText, '').trim();
    if(document.activeElement !== $('#stBrain')) $('#stBrain').value = s.brain;
  };
  const done = [];
  try{
    const mx = mode === 'ask' ? {lines: [], parts: [], miss: [], n: 0} : await matsFor();
    if(mx.miss.length) toast('이 기기에 아직 없는 자료는 빼고 읽습니다: ' + mx.miss.map(n => '「' + n + '」').join(', '), 6000);
    if(mx.n) setProg('넣은 내용·조각함과 자료 ' + mx.n + '개를 읽는 중…');
    if(ctl.signal.aborted) throw {code: 'cancelled'};
    if(mode === 'ask' || make.out){
      const m = mode === 'ask' ? 'ask' : s.out ? 'merge' : 'new';
      const j = await sampleOutline(stormPrompt(s, m, ask, mx, newText), total, mode === 'ask' ? '고치는 중…' : '기승전결로 정리하는 중…', ctl, mx.parts);
      if(!W.cur() || W.cur().id !== ms) return;
      const next = stNorm(j);
      if(Object.keys(next.phases).length < Math.min(6, total)) throw {code: 'invalid_json'};
      if(s.cast) next.people = derivePeople(s.cast);
      if(mode === 'ask'){
        const changed = stKeys(s).filter(k => keyText(s.out, k) !== keyText(next, k));
        if(!changed.length){ setProg('바꿀 칸이 없다는 답입니다. 지시를 조금 더 구체적으로 적어 보세요.'); return; }
        stRv = {ms, ask, next, changed, dec: Object.fromEntries(changed.map(k => [k, true]))};
        setProg('바뀐 칸 ' + changed.length + '개입니다. 받을 것만 남기고 「고른 것 반영」을 누르세요.');
        s.view = 'out'; renderStorm(); return;
      }
      if(s.out) pushHist(s, newText ? '새 내용 합치기 전' : '다시 정리 전');
      s.out = next; s.outAt = s.at = Date.now(); stAuto.clear();
      absorb(); saveLt(); done.push('개요');
    }
    if(make.cast || make.time){
      setProg(done.length ? '개요를 정리했습니다. 이어서 ' + (make.cast && make.time ? '인물과 연표' : make.cast ? '인물' : '연표') + '를 정리하는 중…' : (make.cast && make.time ? '인물과 연표' : make.cast ? '인물' : '연표') + '를 정리하는 중…');
      const j = await AI.generateJson(donePrompt(s, mx, newText, make), {signal: ctl.signal, tier: stTier(), parts: mx.parts, onText: ({text}) => {
        const c = (text.match(/"name"\s*:/g) || []).length, t = (text.match(/"what"\s*:/g) || []).length;
        if(c || t) setProg('정리하는 중…' + (make.cast ? ' 인물 ' + c + '명' : '') + (make.time ? ' · 연표 ' + t + '줄' : ''));
      }});
      if(!W.cur() || W.cur().id !== ms) return;
      const keys = new Set(['pre'].concat(stList(s).map(p => p.k)));
      const cast = toArr(j && j.cast).map(c => Object.assign({id: toStr(c && c.id), name: toStr(c && c.name)}, Object.fromEntries(CF.map(([f]) => [f, toStr(c && c[f])])))).filter(c => c.name);
      const time = toArr(j && j.time).map(t => ({id: toStr(t && t.id), when: toStr(t && t.when), what: toStr(t && t.what), who: toStr(t && t.who), ph: keys.has(toStr(t && t.ph)) ? toStr(t.ph) : ''})).filter(t => t.what);
      if((make.cast && !cast.length) && (make.time && !time.length) || (make.cast && !make.time && !cast.length) || (!make.cast && make.time && !time.length)) throw {code: 'invalid_json'};
      if(make.cast){ s.cast = ctMerge(s.cast, cast, ['name'].concat(CF.map(f => f[0]))); done.push('인물 ' + s.cast.length + '명'); }
      else if(!s.cast) s.cast = [];
      if(make.time){ s.time = ctMerge(s.time, time, ['when', 'what', 'who', 'ph']); done.push('연표 ' + s.time.length + '줄'); }
      else if(!s.time) s.time = [];
      if(s.out) s.out.people = derivePeople(s.cast);
      s.sync = {cast: clone(s.cast), time: clone(s.time)}; s.ctDirty = false; s.ctAt = s.at = Date.now(); stCT = null;
      absorb(); saveLt();
    }
    s.view = make.out || !s.cast ? 'out' : make.cast ? 'cast' : 'time';
    $('#stInBox').open = false;
    renderStorm(); $('#stormBody').scrollTop = 0;
    setProg('정리했습니다: ' + done.join(' · ') + '.' + (newText ? ' 넣은 내용은 「넣은 내용」에 남겼습니다. 다음 내용을 넣고 다시 누르면 합쳐서 정리합니다.' : ''));
  }catch(e){
    if(absorbed){ saveLt(); renderStorm(); }
    const pre = done.length ? '정리한 것(' + done.join(' · ') + ')은 남았지만, ' : '';
    if(e && e.code === 'cancelled') setProg(pre + '멈췄습니다.' + (done.length ? '' : ' 개요는 그대로입니다.'));
    else setProg(pre + (e && e.code === 'invalid_json' ? '답을 읽지 못했습니다. 다시 눌러 주세요.' : stErr(e)));
  }finally{ stBusy = null; renderStormBusy(); }
}
function ctMerge(oldL, newL, fields){
  const kf = fields[0] === 'name' ? 'name' : 'what';
  const byId = new Map((oldL || []).map(x => [x.id, x])), byKey = new Map((oldL || []).map(x => [norm(x[kf]), x])), used = new Set(), out = [];
  for(const n of newL){
    let o = (n.id && byId.get(n.id)) || byKey.get(norm(n[kf]));
    if(o && used.has(o.id)) o = null;
    if(o && o.mine){ out.push(o); used.add(o.id); continue; }
    const x = {id: o ? o.id : newId() + out.length}; fields.forEach(f => { x[f] = n[f] || ''; });
    if(o) used.add(o.id);
    out.push(x);
  }
  (oldL || []).forEach((o, i) => { if(o.mine && !used.has(o.id)) out.splice(Math.min(i, out.length), 0, o); });
  return out;
}
function ctDirty(){ const s = stS(); s.ctDirty = true; s.at = Date.now(); markLt(); if(s.out && (!stBusy || stBusy.mode !== 'reflect')) setCT('인물·연표가 바뀌었습니다. 칸에서 나오면 개요에 반영합니다.'); }
function reflectSoon(ms){ clearTimeout(reflT); reflT = setTimeout(runReflect, ms == null ? 1500 : ms); }
async function runReflect(){
  clearTimeout(reflT);
  if(!W.cur()) return;
  const s = stS();
  if(!s.ctDirty || !s.out || !s.cast) return;
  if(stBusy){ reflectSoon(2500); return; }
  if(!AI.hasKey()){ setCT('Gemini API 키를 넣어야 개요에 반영됩니다.', [['reflect', '다시 반영']]); return; }
  const before = s.sync || {cast: [], time: []}, after = {cast: clone(s.cast), time: clone(s.time || [])};
  s.ctDirty = false;
  const ctl = new AbortController(), ms = W.cur().id;
  stBusy = {ctl, mode: 'reflect'}; renderStormBusy();
  setCT('인물·연표에서 고친 것을 개요에 반영하는 중…');
  try{
    const j = await sampleOutline(reflectPrompt(s, before, after), stList(s).length, '개요에 반영하는 중…', ctl);
    if(!W.cur() || W.cur().id !== ms) return;
    const next = stNorm(j);
    if(Object.keys(next.phases).length < Math.min(6, stList(s).length)) throw {code: 'invalid_json'};
    next.people = derivePeople(s.cast);
    const changed = stKeys(s).filter(k => k !== 'people' && keyText(s.out, k) !== keyText(next, k));
    s.sync = after;
    if(changed.length){
      pushHist(s, '인물·연표 반영 전');
      for(const k of changed) keySet(s.out, k, clone(keyGet(next, k)));
      changed.forEach(k => stAuto.add(k));
    }
    s.out.people = derivePeople(s.cast);
    s.outAt = Date.now(); s.ctAt = s.outAt + 1; s.at = s.ctAt; saveLt();
    setProg('');
    if(changed.length) setCT('개요 ' + changed.length + '칸에 반영했습니다: ' + changed.map(k => keyLabel(k, s)).join(', ') + '.', [['showAuto', '바뀐 칸 보기'], ['undoReflect', '되돌리기']]);
    else setCT('고친 내용은 개요와 어긋나지 않아서 개요는 그대로 두었습니다.');
    renderStorm();
  }catch(e){
    s.ctDirty = true;
    if(e && e.code === 'cancelled') setCT('반영을 멈췄습니다.', [['reflect', '다시 반영']]);
    else setCT('개요에 반영하지 못했습니다. ' + (e && e.code === 'invalid_json' ? '답을 읽지 못했습니다.' : AI.errorText(e)), [['reflect', '다시 반영']]);
  }finally{ stBusy = null; renderStormBusy(); }
}
function renderStormBusy(){
  const busy = !!stBusy;
  $('#stGo').disabled = busy; $('#stStop').hidden = !busy;
  ['#stAskBtn', '#stReset'].forEach(id => { const b = $(id); if(b) b.disabled = busy; });
}
const taH = (k, v, ph, label, cls, attr) => '<textarea class="st-ta' + (cls ? ' ' + cls : '') + '" rows="1" ' + (attr || 'data-key') + '="' + k + '" aria-label="' + esc(label) + '" placeholder="' + esc(ph || '') + '">' + esc(v || '') + '</textarea>';
const newH = k => stAuto.has(k) ? '<span class="st-new">방금 반영</span>' : '';
function mapH(s){
  const list = stList(s), tot = stTotal(s), sx = 600 / tot, Y = y => (60 - y * 46).toFixed(1);
  let x0 = 0, seps = '', band = '';
  list.forEach(p => { if(p.k === s.cur) band = '<rect class="band" x="' + (x0 * sx).toFixed(1) + '" y="0" width="' + (p.w * sx).toFixed(1) + '" height="100"/>'; x0 += p.w; if(x0 < tot) seps += '<line x1="' + (x0 * sx).toFixed(1) + '" x2="' + (x0 * sx).toFixed(1) + '" y1="4" y2="96"/>'; });
  const pts = CURVE.filter(p => p[0] <= tot).map(([x, y]) => (x * sx).toFixed(1) + ',' + Y(y)).join(' ');
  const groups = [['기', 25], ['승', 25], ['전', 25], ['결', tot - 75]];
  return '<div class="st-map"><div class="st-groups">' + groups.map(([g, w]) => '<span style="flex:' + w + ' 1 0">' + g + '</span>').join('') + '</div>'
    + '<svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">' + band + '<line class="zero" x1="0" x2="600" y1="60" y2="60"/>' + seps + '<polyline class="cv" points="' + pts + '"/></svg>'
    + '<div class="st-segs" role="group" aria-label="단계 펼치기">' + list.map((p, i) => '<button type="button" data-seg="' + p.k + '" style="flex:' + p.w + ' 1 0" class="' + (p.k === s.cur ? 'cur ' : '') + (s.out.phases[p.k] ? 'has' : '') + '" title="' + (i + 1) + '. ' + p.n + '" aria-label="' + (i + 1) + '. ' + p.n + ' 펼치기">' + (i + 1) + '</button>').join('') + '</div></div>';
}
/* 초기화 단추: 그래프 오른쪽 아래, 이야기의 뼈대 칸 오른쪽 위(개요가 없으면 인물·연표 보기 맨 위 오른쪽) */
const resetH = () => '<div class="st-reset"><button id="stReset" class="ghost fdel" type="button"' + (stBusy ? ' disabled' : '') + ' title="넣은 내용과 정리한 개요·인물·연표를 비웁니다(지난 판에 남음)">초기화</button></div>';
function outViewH(s){
  const o = s.out, list = stList(s);
  let h = mapH(s) + resetH();
  h += '<div class="st-card"><h3><span class="sp">이야기의 뼈대' + newH('read') + '</span></h3>' + taH('read', o.read, '어떤 결핍을 가진 인물이 어떤 장애물을 만나…', '이야기의 뼈대') + '</div>';
  h += '<div class="st-card"><h3><span class="sp">로그라인' + newH('logline') + '</span></h3>' + taH('logline', o.logline, '한 문장 로그라인', '로그라인') + '</div>';
  if(s.cast && s.cast.length) h += '<div class="st-card"><h3><span class="sp">인물</span><button type="button" data-view="cast">인물표 열기</button></h3><p class="st-people">' + esc((o.people || []).map(p => p.name + (p.role ? ' · ' + p.role : '')).join('   ')) + '</p></div>';
  else h += '<div class="st-card"><h3><span class="sp">인물 · 한 줄에 한 사람 (이름 | 자리 | 메모)</span></h3>' + taH('people', peopleText(o.people), '이름 | 자리 | 바라는 것·결핍', '인물', 'ui') + '</div>';
  h += '<div class="st-card"><h3><span class="sp">핵심어 · 쉼표로 나눔' + newH('kw') + '</span></h3>' + taH('kw', (o.kw || []).join(', '), '핵심어', '핵심어', 'ui') + '</div>';
  let g = '';
  list.forEach((p, i) => {
    if(p.g !== g){ g = p.g; h += '<div class="st-grp"><b>' + g + '</b><span>' + list.filter(x => x.g === g).map(x => esc(x.n)).join(' · ') + '</span></div>'; }
    const ph = o.phases[p.k] || {t: '', s: '', b: []}, cur = s.cur === p.k;
    h += '<details class="st-ph' + (cur ? ' cur' : '') + '" data-ph="' + p.k + '"' + (stOpen.has(p.k) ? ' open' : '') + '>'
      + '<summary><span class="st-n">' + (i + 1) + '</span><span class="st-nm">' + esc(p.n) + (cur ? '<span class="st-here">지금 여기</span>' : '') + newH('ph:' + p.k) + '</span><span class="st-w">' + stAmt(p, s) + '</span><span class="st-t">' + esc(ph.t) + '</span></summary>'
      + '<div class="st-body"><p class="st-def">' + esc(p.d) + '</p>'
      + '<div class="st-lb">한 줄</div>' + taH('ph:' + p.k + ':t', ph.t, '이 단계를 한 줄로', p.n + ' 한 줄')
      + '<div class="st-lb">줄거리</div>' + taH('ph:' + p.k + ':s', ph.s, '이 단계에서 일어나는 일', p.n + ' 줄거리')
      + '<div class="st-lb">꼭 들어갈 장면 · 한 줄에 하나</div>' + taH('ph:' + p.k + ':b', (ph.b || []).join('\n'), '장면이나 요소', p.n + ' 꼭 들어갈 장면', 'ui')
      + '<div class="st-acts"><button type="button" data-cur="' + p.k + '" aria-pressed="' + cur + '">' + (cur ? '지금 여기 풀기' : '지금 여기') + '</button></div></div></details>';
  });
  h += '<div class="st-ask"><input id="stAsk" type="text" placeholder="말로 고치기: 예) 데드 센터에서 주인공이 무엇을 잃는지 더 분명하게" aria-label="말로 고치기" autocomplete="off"><button id="stAskBtn" type="button"' + (stBusy ? ' disabled' : '') + '>고치기</button></div>';
  h += histH(s);
  return h;
}
/* 지난 판: 정리하거나 고칠 때마다 앞 판을 열 개까지. 하나씩 지우거나 모두 지울 수 있다 */
function histH(s){
  const hist = s.hist || [];
  return '<details class="st-hist"' + (stOpen.has('hist') ? ' open' : '') + '><summary>지난 판' + (hist.length ? ' ' + hist.length : '') + '</summary>' + (hist.length
    ? '<ul>' + hist.map((x, i) => '<li><span>' + esc(fmtWhen(x.at)) + ' · ' + esc(x.why || '') + '</span><span class="st-hb"><button type="button" data-restore="' + i + '">이 판으로</button><button type="button" class="ghost fdel" data-hdel="' + i + '">지우기</button></span></li>').join('') + '</ul>'
      + '<div class="st-acts"><button type="button" class="ghost fdel" id="stHistClear">지난 판 모두 지우기</button></div>'
    : '<p class="hint">정리하거나 고칠 때마다 앞 판을 열 개까지 남겨 둡니다.</p>') + '</details>';
}
/* 넣은 내용: storming에 들어간 브레인스토밍. 펼쳐 보고, 칸에 다시 넣거나 지운다 */
function inputsH(s){
  const xs = s.inputs || [];
  if(!xs.length) return '';
  return '<details class="st-log"' + (stOpen.has('log') ? ' open' : '') + '><summary>넣은 내용 ' + xs.length + '</summary><ul>' + xs.map((x, i) => '<li><details><summary><span class="st-lt">' + esc(fmtWhen(x.at)) + '</span><span class="st-lx">' + esc(clip(norm(x.t), 60)) + '</span></summary><div class="st-lfull">' + esc(x.t) + '</div>'
    + '<div class="st-acts"><button type="button" data-iback="' + i + '">칸에 다시 넣기</button><button type="button" class="ghost fdel" data-idel="' + i + '">지우기</button></div></details></li>').join('') + '</ul></details>';
}
function castViewH(s){
  let h = '<p class="hint st-vhint">' + (s.out ? '고치고 칸에서 나오면 개요에 저절로 반영됩니다. ' : '') + '내가 고친 인물은 다시 정리해도 그대로 둡니다.</p>';
  for(const c of s.cast){
    h += '<details class="st-ph st-c" data-cast="' + c.id + '"' + (stOpen.has('c:' + c.id) ? ' open' : '') + '><summary><span class="st-nm" data-cname="' + c.id + '">' + esc(c.name || '이름 없음') + '</span><span class="st-w" data-crole="' + c.id + '">' + esc(c.role) + '</span>' + (c.mine ? '<span class="st-mine">내가 고침</span>' : '<span></span>') + '<span class="st-t">' + esc(c.desc || c.want) + '</span></summary><div class="st-body">'
      + '<div class="st-lb">이름</div>' + taH(c.id + ':name', c.name, '이름', '이름', '', 'data-ck')
      + CF.map(([f, lb]) => '<div class="st-lb">' + lb + '</div>' + taH(c.id + ':' + f, c[f], lb, c.name + ' ' + lb, '', 'data-ck')).join('')
      + '<div class="st-acts"><button type="button" class="fdel" data-cdel="' + c.id + '">이 인물 지우기</button></div></div></details>';
  }
  h += '<div class="st-acts"><button type="button" id="stCastAdd">+ 인물 더하기</button></div>';
  return h;
}
function timeViewH(s){
  const opts = [['', '단계 없음'], ['pre', '이야기 전']].concat(stList(s).map((p, i) => [p.k, (i + 1) + '. ' + p.n]));
  let h = '<p class="hint st-vhint">이야기 속에서 실제로 일어난 차례입니다.' + (s.out ? ' 고치고 칸에서 나오면 개요에 저절로 반영됩니다.' : '') + '</p><div class="tl-list">';
  for(const t of s.time){
    h += '<div class="tl' + (t.ph === s.cur && t.ph ? ' cur' : '') + '" data-tl="' + t.id + '"><input class="tl-when" type="text" data-tk="' + t.id + ':when" value="' + esc(t.when) + '" placeholder="때" aria-label="때" autocomplete="off">'
      + taH(t.id + ':what', t.what, '일어난 일', '일어난 일', '', 'data-tk')
      + '<div class="tl-meta"><select data-tk="' + t.id + ':ph" aria-label="단계">' + opts.map(([v, l]) => '<option value="' + v + '"' + (t.ph === v ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>'
      + '<input type="text" data-tk="' + t.id + ':who" value="' + esc(t.who) + '" placeholder="누가" aria-label="누가" autocomplete="off">'
      + (t.mine ? '<span class="st-mine">내가 고침</span>' : '')
      + '<span class="tl-btns"><button type="button" class="ghost" data-tadd="' + t.id + '" title="아래에 한 줄 더하기" aria-label="아래에 한 줄 더하기">+ 줄</button><button type="button" class="ghost fdel" data-tdel="' + t.id + '" title="이 줄 지우기" aria-label="이 줄 지우기">지우기</button></span></div></div>';
  }
  h += '</div><div class="st-acts"><button type="button" id="stTimeAdd">+ 맨 끝에 한 줄</button></div>';
  return h;
}
function renderStorm(){
  if(!W.cur()) return;
  const s = stS(), mk = stMake(s);
  if(document.activeElement !== $('#stBrain')) $('#stBrain').value = s.brain || '';
  $('#stReadMs').checked = !!s.readMs;
  $('#stMkOut').checked = !!mk.out; $('#stMkCast').checked = !!mk.cast; $('#stMkTime').checked = !!mk.time;
  $('#stBand').checked = !!s.band;
  if(document.activeElement !== $('#stTarget')) $('#stTarget').value = s.target || '';
  $('#stEnd').checked = !!s.endroll;
  const has = !!(s.out || (s.cast && s.cast.length) || (s.time && s.time.length));
  $('#stGoNote').textContent = has ? '새로 넣은 내용을 지금까지 정리한 것에 합쳐 다시 정리합니다' : '넣은 내용과 조각함을 기승전결로 정리합니다';
  $('#stLogBox').innerHTML = inputsH(s);
  $('#stHistBox').innerHTML = s.out ? '' : ((s.hist || []).length ? histH(s) : '');
  renderRv(s);
  const out = $('#stOut');
  out.hidden = !has;
  if(!has){ out.innerHTML = ''; $('#stInBox').hidden = false; $('.st-go').hidden = false; renderStormBtn(); renderBand(); return; }
  const views = [['out', '개요', !!s.out], ['cast', '인물 ' + (s.cast || []).length, !!(s.cast && s.cast.length)], ['time', '연표 ' + (s.time || []).length, !!(s.time && s.time.length)]].filter(v => v[2]);
  let view = s.view || 'out'; if(!views.some(v => v[0] === view)) view = s.view = views[0][0];
  $('#stInBox').hidden = view !== views[0][0]; $('.st-go').hidden = view !== views[0][0];
  let h = '';
  if(views.length > 1) h += '<div class="seg st-tabs" role="tablist" aria-label="스토밍 보기">' + views.map(([v, l]) => '<button type="button" role="tab" class="seg-b' + (v === view ? ' on' : '') + '" aria-selected="' + (v === view) + '" data-view="' + v + '">' + l + '</button>').join('') + '</div>';
  h += ctH();
  if(view !== 'out' && !s.out) h += resetH();
  h += view === 'cast' ? castViewH(s) : view === 'time' ? timeViewH(s) : outViewH(s);
  if(view !== 'out' && !s.out) h += histH(s);
  const askVal = $('#stAsk') ? $('#stAsk').value : '';
  out.innerHTML = h;
  if(askVal && $('#stAsk')) $('#stAsk').value = askVal;
  out.querySelectorAll('details[open] .st-ta, .st-card .st-ta, .tl .st-ta').forEach(grow);
  renderStormBtn(); renderBand();
}
function grow(t){ t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
function renderRv(s){
  const box = $('#stRv');
  if(!stRv || !W.cur() || stRv.ms !== W.cur().id || !s.out){ box.hidden = true; box.innerHTML = ''; return; }
  let h = '<p class="hint" style="margin:0 0 8px">「' + esc(stRv.ask) + '」대로 바뀐 칸입니다. 칸을 누르면 받기와 버리기가 바뀝니다.</p>';
  for(const k of stRv.changed){
    const on = !!stRv.dec[k];
    h += '<div class="st-rv' + (on ? '' : ' off') + '" data-rv="' + k + '" role="switch" tabindex="0" aria-checked="' + on + '"><h3><span class="sp">' + esc(keyLabel(k, s)) + ((s.out.pin || {})[k] ? ' · 고정한 칸' : '') + '</span><span class="tag">' + (on ? '받기' : '버리기') + '</span></h3><div class="doc">' + diffHtml(keyText(s.out, k), keyText(stRv.next, k)) + '</div></div>';
  }
  h += '<div class="st-acts"><button type="button" id="stRvNo">그만두기</button><button type="button" class="primary" id="stRvOk">고른 것 반영</button></div>';
  box.innerHTML = h; box.hidden = false;
}
function applyRv(){
  const s = stS();
  if(!stRv || !s.out) return;
  const acc = stRv.changed.filter(k => stRv.dec[k]);
  if(acc.length){
    pushHist(s, '말로 고치기 전: ' + clip(stRv.ask, 24));
    for(const k of acc) keySet(s.out, k, clone(keyGet(stRv.next, k)));
    if(s.cast) s.out.people = derivePeople(s.cast);
    s.outAt = s.at = Date.now(); saveLt();
  }
  stRv = null;
  renderStorm();
  if($('#stAsk')) $('#stAsk').value = '';
  setProg(acc.length ? acc.length + '칸을 고쳤습니다. 앞 판은 「지난 판」에 있습니다.' : '고치지 않았습니다.');
}
$('#stRv').addEventListener('click', e => {
  if(e.target.id === 'stRvOk'){ applyRv(); return; }
  if(e.target.id === 'stRvNo'){ stRv = null; renderStorm(); setProg('고치지 않았습니다.'); return; }
  const c = e.target.closest('.st-rv'); if(!c || !stRv) return;
  const k = c.dataset.rv; stRv.dec[k] = !stRv.dec[k]; renderRv(stS());
});
$('#stRv').addEventListener('keydown', e => { const c = e.target.closest('.st-rv'); if(c && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); c.click(); } });
$('#stOut').addEventListener('input', e => {
  const s = stS(); if(!s.out && !s.cast && !s.time) return;
  const t = e.target, v = t.value;
  if(t.dataset.key && s.out){
    const key = t.dataset.key;
    let top = key;
    if(key === 'kw') s.out.kw = v.split(/[,，、\n]/).map(x => x.trim()).filter(Boolean).slice(0, 15);
    else if(key === 'people') s.out.people = v.split('\n').map(l => { const [name, role, note] = l.split(/[|｜]/).map(x => (x || '').trim()); return {name: name || '', role: role || '', note: note || ''}; }).filter(p => p.name);
    else if(key.startsWith('ph:')){
      const [, k, f] = key.split(':'); top = 'ph:' + k;
      const ph = s.out.phases[k] || (s.out.phases[k] = {t: '', s: '', b: []});
      if(f === 'b') ph.b = v.split('\n').map(x => x.replace(/^\s*[·•\-*]\s*/, '').trim()).filter(Boolean);
      else ph[f] = v.trim();
      if(f === 't'){ const sum = t.closest('details').querySelector('.st-t'); if(sum) sum.textContent = ph.t; }
    } else s.out[key] = v.trim();
    if(stAuto.delete(top)){ const n = t.closest('.st-card, details') && t.closest('.st-card, details').querySelector('.st-new'); if(n) n.remove(); }
    s.outAt = s.at = Date.now(); if(t.tagName === 'TEXTAREA') grow(t); markLt();
    return;
  }
  if(t.dataset.ck && s.cast){
    const [id, f] = t.dataset.ck.split(':'), c = s.cast.find(x => x.id === id); if(!c) return;
    c[f] = v.trim(); c.mine = true;
    if(f === 'name'){ const n = $('#stOut').querySelector('[data-cname="' + id + '"]'); if(n) n.textContent = c.name || '이름 없음'; }
    if(f === 'role'){ const n = $('#stOut').querySelector('[data-crole="' + id + '"]'); if(n) n.textContent = c.role; }
    if(s.out) s.out.people = derivePeople(s.cast);
    grow(t); ctDirty(); return;
  }
  if(t.dataset.tk && s.time){
    const [id, f] = t.dataset.tk.split(':'), x = s.time.find(y => y.id === id); if(!x) return;
    x[f] = f === 'ph' ? v : v.trim(); x.mine = true;
    if(t.tagName === 'TEXTAREA') grow(t);
    ctDirty();
    if(f === 'ph') reflectSoon();
  }
});
$('#stOut').addEventListener('focusin', e => { if(e.target.closest('[data-ck],[data-tk]')) clearTimeout(reflT); });
$('#stOut').addEventListener('focusout', e => { if(e.target.closest('[data-ck],[data-tk]') && W.cur() && stS().ctDirty) reflectSoon(); });
$('#stOut').addEventListener('click', e => {
  const s = stS(); if(!s.out && !s.cast && !s.time) return;
  const t = e.target;
  const vw = t.closest('[data-view]');
  if(vw){ s.view = vw.dataset.view; renderStorm(); $('#stormBody').scrollTop = 0; return; }
  const act = t.closest('[data-act]');
  if(act){
    const a = act.dataset.act;
    if(a === 'reflect'){ s.ctDirty = true; runReflect(); }
    else if(a === 'showAuto'){ s.view = 'out'; stAuto.forEach(k => { if(k.startsWith('ph:')) stOpen.add(k.slice(3)); }); renderStorm(); const f = $('#stOut').querySelector('.st-new'); if(f) f.scrollIntoView({block: 'center'}); }
    else if(a === 'undoReflect'){
      const i = (s.hist || []).findIndex(x => x.why === '인물·연표 반영 전');
      if(i === 0){ s.out = clone(s.hist[0].out); s.out.people = derivePeople(s.cast); s.hist.shift(); stAuto.clear(); s.outAt = s.at = Date.now(); saveLt(); stCT = null; renderStorm(); setProg('개요를 반영 전으로 되돌렸습니다. 인물·연표는 고친 그대로입니다.'); }
    }
    return;
  }
  const cur = t.closest('[data-cur]');
  if(cur){ s.cur = s.cur === cur.dataset.cur ? null : cur.dataset.cur; s.at = Date.now(); saveLt(); renderStorm(); return; }
  const seg = t.closest('[data-seg]');
  if(seg){ const k = seg.dataset.seg, d = $('#stOut').querySelector('details[data-ph="' + k + '"]'); if(d){ d.open = true; d.scrollIntoView({block: 'start', behavior: 'smooth'}); } return; }
  if(t.id === 'stAskBtn'){ const a = $('#stAsk').value.trim(); if(a) runStorm('ask', a); else $('#stAsk').focus(); return; }
  if(t.id === 'stCastAdd'){ const c = {id: newId(), name: '', mine: true}; CF.forEach(([f]) => { c[f] = ''; }); (s.cast || (s.cast = [])).push(c); stOpen.add('c:' + c.id); renderStorm(); const ta = $('#stOut').querySelector('[data-ck="' + c.id + ':name"]'); if(ta) ta.focus(); return; }
  const cdel = t.closest('[data-cdel]');
  if(cdel){
    if(!cdel.classList.contains('arm')){ cdel.classList.add('arm'); cdel.textContent = '정말 지우기'; setTimeout(() => { cdel.classList.remove('arm'); cdel.textContent = '이 인물 지우기'; }, 3000); return; }
    s.cast = s.cast.filter(c => c.id !== cdel.dataset.cdel); if(s.out) s.out.people = derivePeople(s.cast); ctDirty(); renderStorm(); reflectSoon(); return;
  }
  const tadd = t.closest('[data-tadd]');
  if(tadd || t.id === 'stTimeAdd'){
    const x = {id: newId(), when: '', what: '', who: '', ph: s.cur || '', mine: true};
    const i = tadd ? s.time.findIndex(y => y.id === tadd.dataset.tadd) : -1;
    if(i >= 0) s.time.splice(i + 1, 0, x); else s.time.push(x);
    renderStorm(); const w = $('#stOut').querySelector('[data-tk="' + x.id + ':when"]'); if(w) w.focus(); return;
  }
  const tdel = t.closest('[data-tdel]');
  if(tdel){ s.time = s.time.filter(y => y.id !== tdel.dataset.tdel); ctDirty(); renderStorm(); reflectSoon(); return; }
});
$('#stOut').addEventListener('keydown', e => { if(e.target.id === 'stAsk' && e.key === 'Enter' && !e.isComposing){ e.preventDefault(); const a = e.target.value.trim(); if(a) runStorm('ask', a); } });
$('#stOut').addEventListener('toggle', e => {
  const d = e.target; if(!d.matches || !d.matches('details.st-ph')) return;
  const k = d.dataset.ph || (d.dataset.cast && 'c:' + d.dataset.cast);
  if(d.open){ stOpen.add(k); d.querySelectorAll('.st-ta').forEach(grow); } else stOpen.delete(k);
}, true);
$('#stBrain').addEventListener('input', () => { stS().brain = $('#stBrain').value; markLt(); });
$('#stBrain').addEventListener('keydown', e => { if((e.ctrlKey || e.metaKey) && e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); runStorm('run'); } });
$('#stReadMs').onchange = () => { stS().readMs = $('#stReadMs').checked; stS().at = Date.now(); markLt(); };
[['#stMkOut', 'out'], ['#stMkCast', 'cast'], ['#stMkTime', 'time']].forEach(([id, k]) => { $(id).onchange = () => { const s = stS(); s.make = Object.assign({}, stMake(s), {[k]: $(id).checked}); s.at = Date.now(); markLt(); }; });
$('#stBand').onchange = () => { const s = stS(); s.band = $('#stBand').checked; s.at = Date.now(); markLt(); renderBand(); };
/* 두 번 눌러야 하는 단추(지우기·초기화): 첫 번째엔 글이 바뀌고 3초 뒤 돌아온다 */
function armed(b, txt){ if(b.classList.contains('arm')) return true; const t0 = b.textContent; b.classList.add('arm'); b.textContent = txt; setTimeout(() => { if(b.isConnected){ b.classList.remove('arm'); b.textContent = t0; } }, 3000); return false; }
function restoreHist(i){
  const s = stS(), item = (s.hist || [])[i]; if(!item) return;
  s.hist.splice(i, 1);
  if(s.out || s.cast || (s.inputs || []).length) pushHist(s, '되돌리기 전', !!item.inputs);
  if(item.inputs){   // 초기화 전 판: 통째로
    s.out = item.out ? clone(item.out) : null; s.cast = item.cast ? clone(item.cast) : null; s.time = item.time ? clone(item.time) : null;
    s.inputs = clone(item.inputs); if(item.brain && !(s.brain || '').trim()) s.brain = item.brain;
    s.sync = s.cast ? {cast: clone(s.cast), time: clone(s.time || [])} : null; s.ctDirty = false;
  } else s.out = clone(item.out);
  if(s.cast && s.out) s.out.people = derivePeople(s.cast);
  stAuto.clear(); stRv = null; stCT = null; s.outAt = s.at = Date.now(); saveLt(); renderStorm();
  setProg(fmtWhen(item.at) + ' 판으로 되돌렸습니다.'); $('#stormBody').scrollTop = 0;
}
$('#stormDlg').addEventListener('click', e => {
  const t = e.target, s = stS();
  if(stBusy && t.closest('[data-restore],[data-hdel],#stHistClear,#stReset')) return;
  const rs = t.closest('[data-restore]'); if(rs){ restoreHist(+rs.dataset.restore); return; }
  const hd = t.closest('[data-hdel]');
  if(hd){ if(!armed(hd, '정말 지우기')) return; (s.hist || []).splice(+hd.dataset.hdel, 1); s.at = Date.now(); saveLt(); stOpen.add('hist'); renderStorm(); return; }
  if(t.id === 'stHistClear'){ if(!armed(t, '한 번 더 누르면 모두 지웁니다')) return; s.hist = []; s.at = Date.now(); saveLt(); renderStorm(); setProg('지난 판을 모두 지웠습니다.'); return; }
  const ib = t.closest('[data-iback]');
  if(ib){ const x = (s.inputs || [])[+ib.dataset.iback]; if(!x) return; s.brain = ((s.brain || '').trim() ? s.brain.trim() + '\n\n' : '') + x.t; $('#stBrain').value = s.brain; s.at = Date.now(); markLt(); $('#stInBox').open = true; $('#stBrain').focus(); setProg('넣은 내용을 칸에 다시 넣었습니다. 고친 뒤 storming을 누르면 다시 합쳐 정리합니다.'); return; }
  const idl = t.closest('[data-idel]');
  if(idl){ if(!armed(idl, '정말 지우기')) return; (s.inputs || []).splice(+idl.dataset.idel, 1); s.at = Date.now(); saveLt(); stOpen.add('log'); renderStorm(); return; }
  if(t.id === 'stReset'){
    if(!armed(t, '한 번 더 누르면 비웁니다')) return;
    pushHist(s, '초기화 전', true);
    Object.assign(s, {out: null, cast: null, time: null, sync: null, cur: null, ctDirty: false, inputs: [], brain: '', view: 'out', outAt: 0, ctAt: 0, at: Date.now()});
    stRv = null; stCT = null; stAuto.clear(); clearTimeout(reflT);
    $('#stBrain').value = ''; saveLt(); $('#stInBox').open = true; renderStorm();
    setProg('스토밍을 비웠습니다. 넣은 내용과 정리한 것은 「지난 판」에 남아 있어 되돌릴 수 있습니다.'); return;
  }
});
$('#stormDlg').addEventListener('toggle', e => { const d = e.target; if(!d.matches) return; const k = d.matches('details.st-hist') ? 'hist' : d.matches('details.st-log') ? 'log' : null; if(k){ if(d.open) stOpen.add(k); else stOpen.delete(k); } }, true);
$('#stTarget').addEventListener('input', () => { stS().target = Math.max(0, Math.min(5000, parseInt($('#stTarget').value, 10) || 0)); markLt(); renderStorm(); });
$('#stEnd').onchange = () => { stS().endroll = $('#stEnd').checked; markLt(); renderStorm(); };
$('#stGo').onclick = () => runStorm('run');
$('#stStop').onclick = () => { if(stBusy) stBusy.ctl.abort(); };
function openStorm(k){
  if(!W.cur()) return;
  openSheet('stormDlg');
  if(k) stS().view = 'out';
  renderStorm(); renderMats(true); if((lt.mats || []).length) matSyncSoon(300);
  if(k){ const d = $('#stOut').querySelector('details[data-ph="' + k + '"]'); if(d){ d.open = true; setTimeout(() => d.scrollIntoView({block: 'start'}), 0); } }
  else if(!stS().out && !narrow()) $('#stBrain').focus();
}
$('#stormBtn').onclick = () => openStorm();
function renderStormBtn(){ $('#stormBtn').classList.toggle('has', !!(lt.storm && lt.storm.out)); }

/* ================= 위치 띠 ================= */
let bandT = null, bandChars = null;
function bandSoon(){ clearTimeout(bandT); bandT = setTimeout(renderBand, 250); }
function charsToCaret(){
  const sl = getSelection(); if(!sl.rangeCount) return null;
  const r = sl.getRangeAt(0); if(!paper.contains(r.endContainer)) return null;
  const rr = document.createRange(); rr.setStart(paper, 0); rr.setEnd(r.endContainer, r.endOffset);
  return rr.toString().replace(/\n/g, '').length;
}
function renderBand(){
  const b = $('#band'), s = lt && lt.storm;
  if(!s || !s.out || !s.band){ b.hidden = true; b.innerHTML = ''; return; }   // 본문 아래 분량 표시는 스토밍에서 켤 때만
  const l = stList(s), tot = stTotal(s);
  const c = charsToCaret(); if(c != null) bandChars = c;
  const chars = bandChars != null ? Math.min(bandChars, countChars()) : countChars();
  const mae = chars / 200, target = s.target || 0, pct = target ? Math.min(100, mae / target * 100) : null;
  let amtK = null;
  if(pct != null){ let acc = 0; for(const p of l){ acc += p.w / tot * 100; if(pct <= acc + 1e-9){ amtK = p.k; break; } } if(!amtK) amtK = l[l.length - 1].k; }
  const ci = l.findIndex(p => p.k === s.cur), ai = l.findIndex(p => p.k === amtK);
  let h = '<div class="band-segs" role="group" aria-label="스토밍 단계">' + l.map((p, i) => '<button type="button" data-band="' + p.k + '" style="flex:' + p.w + ' 1 0" class="' + (p.k === s.cur ? 'cur' : '') + '" data-tip="' + (i + 1) + '. ' + esc(p.n) + (p.k === s.cur ? ' · 지금 여기' : '') + '" data-tip-d="' + esc((s.out.phases[p.k] || {}).t || p.d) + '" aria-label="' + (i + 1) + '. ' + esc(p.n) + ' 펼치기">' + (i + 1) + '</button>').join('');
  if(pct != null) h += '<i class="band-at" style="left:' + pct.toFixed(2) + '%" aria-hidden="true"></i>';
  h += '</div><span class="band-tx"><b>' + (ci >= 0 ? '지금 ' + (ci + 1) + '. ' + esc(l[ci].n) : '지금 여기 없음') + '</b> · ' + (target ? mae.toFixed(1) + ' / ' + target + '매' : '원고지 ' + mae.toFixed(1) + '매')
    + (ci >= 0 && ai >= 0 && ai !== ci ? '<span class="band-gap"> · 분량으로는 ' + (ai + 1) + '. ' + esc(l[ai].n) + ' 자리</span>' : '') + '</span>';
  b.innerHTML = h; b.hidden = false;
}
$('#band').addEventListener('click', e => { const k = e.target.closest('[data-band]'); if(k) openStorm(k.dataset.band); });
document.addEventListener('selectionchange', () => { if(lt.storm && lt.storm.out && document.activeElement === paper) bandSoon(); });
document.addEventListener('wongo:stats', () => { if(lt.storm && lt.storm.out) bandSoon(); });
/* 번개에 실을 개요: '지금 여기'가 있으면 그 단계와 그 단계의 연표를 자세히, 없으면 단계마다 한 줄씩 */
function stormForBolt(){
  const s = lt.storm;
  if(!s || !s.out) return [];
  const o = s.out, list = stList(s), L = ['', '[개요] 작가가 세운 지도다. 지금 대목이 어디로 가는지 참고만 하고, 뒤 단계의 사건을 앞당겨 쓰지 않는다.'];
  if(o.logline) L.push('로그라인: ' + o.logline);
  if(s.cast && s.cast.length) L.push('인물: ' + s.cast.map(c => c.name + (c.role ? '(' + c.role + ')' : '') + [c.age, c.desc, c.want && '바람: ' + c.want, c.lack && '결핍: ' + c.lack].filter(Boolean).map(x => ' ' + clip(x, 80)).join('')).join(' / '));
  else if(o.people && o.people.length) L.push('인물: ' + o.people.map(p => p.name + (p.role ? '(' + p.role + ')' : '') + (p.note ? ' ' + p.note : '')).join(' / '));
  const i = list.findIndex(p => p.k === s.cur);
  if(i >= 0){
    const p = list[i], ph = o.phases[p.k] || {};
    L.push('지금 단계: ' + (i + 1) + '. ' + p.n + ' — ' + p.d);
    if(ph.s || ph.t) L.push('이 단계의 줄거리: ' + (ph.s || ph.t));
    if(ph.b && ph.b.length) L.push('이 단계에 들어갈 것: ' + ph.b.join(' / '));
    const tl = (s.time || []).filter(t => t.ph === p.k).slice(0, 8);
    if(tl.length) L.push('이 단계의 연표: ' + tl.map(t => (t.when ? t.when + ' ' : '') + t.what).join(' / '));
    const nx = list[i + 1]; if(nx && o.phases[nx.k] && o.phases[nx.k].t) L.push('다음 단계(' + nx.n + '): ' + o.phases[nx.k].t);
  } else list.forEach((p, k) => { const ph = o.phases[p.k]; if(ph && ph.t) L.push((k + 1) + '. ' + p.n + ': ' + ph.t); });
  return L.map(x => clip(x, 900));
}

/* ================= 라이트닝 설정: Gemini API 키 · 모델 · 번개 속도 ================= */
let aiMsgT = null;
function aiMsg(text, err){ const m = $('#aiMsg'); m.textContent = text || ''; m.classList.toggle('err', !!err); }
function renderModels(list, picked){
  const sel = $('#aiModel'); sel.innerHTML = '';
  if(!list.length){ sel.innerHTML = '<option value="">(키를 넣고 「확인」을 누르면 목록이 옵니다)</option>'; sel.disabled = true; return; }
  sel.disabled = false;
  const cur = picked || AI.model();
  const sorted = list.slice().sort((a, b) => { const ia = AI.info(a.id), ib = AI.info(b.id); const ra = (ia.kind === 'flash-lite' ? 3 : ia.kind === 'flash' ? 2 : ia.kind === 'pro' ? 1 : 0), rb = (ib.kind === 'flash-lite' ? 3 : ib.kind === 'flash' ? 2 : ib.kind === 'pro' ? 1 : 0); return rb - ra || ib.ver - ia.ver || a.id.localeCompare(b.id); });
  for(const m of sorted){
    const o = document.createElement('option'); o.value = m.id;
    const i = AI.info(m.id);
    o.textContent = m.id + (i.kind === 'flash-lite' ? ' · 하루 한도 넉넉' : i.kind === 'pro' ? ' · 무료 등급에서 안 될 수 있음' : '');
    if(m.id === cur) o.selected = true;
    sel.appendChild(o);
  }
  if(!sel.value && sorted.length){ sel.value = sorted[0].id; }
}
function renderAi(){
  const has = AI.hasKey();
  $('#aiKey').value = AI.key();
  $('#aiState').textContent = has ? (AI.model() ? '쓰는 모델: ' + AI.model() : '키는 있는데 모델이 없습니다. 「확인」을 눌러 목록을 받아 주세요.') : '아직 키가 없습니다.';
  $('#aiForget').hidden = !has;
  renderModels(AI.models(), AI.model());
}
let aiBusy = false;
async function aiCheck(){
  if(aiBusy) return;
  const k = $('#aiKey').value.trim();
  if(!k){ aiMsg('키를 붙여 넣어 주세요.', true); $('#aiKey').focus(); return; }
  if(!/^[A-Za-z0-9_.\-]{20,}$/.test(k)){ aiMsg('키 모양이 아닙니다. AI Studio에서 복사한 키를 그대로 붙여 넣어 주세요 (AQ. 또는 AIza로 시작합니다).', true); return; }
  aiBusy = true; $('#aiCheck').disabled = true; aiMsg('키를 확인하고 모델 목록을 받는 중…');
  try{
    const list = await AI.listModels(k);
    if(!list.length) throw {code: 'model'};
    AI.setKey(k); AI.setModels(list);
    const keep = AI.model() && list.some(m => m.id === AI.model()) ? AI.model() : AI.pickModel(list.map(m => m.id));
    AI.setModel(keep);
    renderAi();
    aiMsg('키가 맞습니다. 모델 ' + list.length + '개 가운데 「' + keep + '」을(를) 골라 두었습니다. 바꾸려면 목록에서 고르세요.');
    if(aiAfter) aiAfter();
  }catch(e){
    aiMsg(e && e.code === 'auth' ? '이 키로는 들어갈 수 없습니다. 키를 다시 확인하거나 AI Studio에서 새 키를 만들어 주세요.' : e && e.code === 'network' ? '인터넷에 연결되어 있지 않습니다.' : AI.errorText(e), true);
  }finally{ aiBusy = false; $('#aiCheck').disabled = false; }
}
let aiAfter = null;
function openAi(why, after){
  aiAfter = after || null;
  openSheet('aiDlg');
  if(why){ $('#setAi').open = true; $('#setReset').open = false; }
  renderAi();
  aiMsg(why || '');
  if(!AI.hasKey()) setTimeout(() => $('#aiKey').focus(), 0);
}
function aiClosed(){ aiAfter = null; }
$('#aiCheck').onclick = aiCheck;
$('#aiKey').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); aiCheck(); } });
$('#aiModel').onchange = () => { AI.setModel($('#aiModel').value); renderAi(); aiMsg('모델을 「' + AI.model() + '」(으)로 바꿨습니다.'); };
$('#aiForget').onclick = () => { AI.setKey(''); AI.setModel(''); AI.setModels([]); renderAi(); aiMsg('이 기기에서 키를 지웠습니다.'); };
$('#aiShow').onclick = () => { const i = $('#aiKey'); i.type = i.type === 'password' ? 'text' : 'password'; $('#aiShow').textContent = i.type === 'password' ? '보기' : '가리기'; };
$('#setBtn').onclick = () => { if(narrow()) app.classList.remove('drawer'); openAi(); };

/* ================= 모드 고르기 (아래쪽 표시줄) ================= */
document.querySelectorAll('#modePop [data-mode]').forEach(b => { b.onclick = () => {
  const m = b.dataset.mode; if(!MODES[m] || !ltId) return;
  if(modeId() !== m){ lt.kind = m; proseDirty = true; markLt(); }
  renderKind(); toast('글 종류 · ' + MODES[m] + (m === 'prose' ? ' · 글을 보고 메일·메모·칼럼을 알아서 구분합니다' : KIND[m].line ? ' · 번개가 새 줄에서 줄 단위로 씁니다' : ''), 2600);
}; });

/* ================= 시작 ================= */
try{ document.execCommand('defaultParagraphSeparator', false, 'div'); }catch(e){}
renderKind();
loadLt();
window.__lightning = {typoAt, fitQuotes, quoteStyle, fitDots, dotStyle, splitSents, parseResp, cdiff, computeRange, stNorm, ctMerge, pickFrags, boltPrompt, tidyPrompt, stormPrompt, prefs, kindId, KIND, setKindForTest: k => { lt.kind = k; renderKind(); }};
})();
