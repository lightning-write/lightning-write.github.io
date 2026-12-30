/* 라이트닝 라이트(옛 이름 MYWONGO) — 기기에 먼저 저장하고, 연결되면 구글 드라이브와 맞춘다 */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const paper = $('#paper'), app = $('#app');
const narrow = () => matchMedia('(max-width:820px)').matches;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const hhmm = t => new Date(t).toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit'});

/* ---------- 이 기기 설정 ---------- */
const LS = 'wongo-';
function lsGet(k, d){ try{ const v = localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } }
function lsSet(k, v){ try{ localStorage.setItem(LS + k, JSON.stringify(v)); }catch(e){} }
function lsDel(k){ try{ localStorage.removeItem(LS + k); }catch(e){} }
/* 옛 주소(zax-zac.github.io/Wongo)에서 옮겨 올 때: 주소 끝 #move=… 에 실려 온 그 기기의 서식 설정을 받는다. 이 기기에 이미 있는 값은 덮지 않는다 */
const moved = (() => {
  const m = location.hash.match(/^#move=([A-Za-z0-9_-]+)/);
  if(!m) return false;
  try{
    const j = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
    if(j.prefs && typeof j.prefs === 'object' && lsGet('prefs', null) == null) lsSet('prefs', j.prefs);
  }catch(e){}
  try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
  return true;
})();
const prefs = Object.assign({font: $('#font').options[0].value, fs: 16, lh: 1.9, indent: true, tw: true, focus: false, side: true, ls: 0, wrap: 'char'}, lsGet('prefs', {}));
prefs.ls = 0; prefs.wrap = 'char';  // 자간 0, 글자 단위 줄 나눔으로 고정
const savePrefs = () => lsSet('prefs', prefs);
function applyPrefs(){
  $('#font').value = prefs.font; if($('#font').selectedIndex < 0) $('#font').selectedIndex = 0;
  if(fsTarget !== 'sel'){ $('#fsize').value = prefs.fs; $('#fsVal').textContent = prefs.fs; } $('#lh').value = prefs.lh; $('#lhVal').textContent = (Math.round(prefs.lh * 100) / 100).toFixed(Math.round(prefs.lh * 100) % 10 ? 2 : 1); syncSteps();
  $('#indent').checked = prefs.indent;
  $('#tw').checked = !!prefs.tw;
  paper.classList.toggle('tw', !!prefs.tw);
  paper.style.setProperty('--font', $('#font').value);
  paper.style.setProperty('--fs', prefs.fs + 'px');
  paper.style.setProperty('--lh', prefs.lh);
  paper.classList.toggle('indent', !!prefs.indent);
  paper.style.setProperty('--ls', (prefs.ls / 100) + 'em');
  paper.style.setProperty('--wb', prefs.wrap === 'word' ? 'keep-all' : 'normal');
  document.documentElement.style.setProperty('--wb', prefs.wrap === 'word' ? 'keep-all' : 'normal');   // 스토밍·build·조각·설정 창도 본문과 같은 줄 바꿈
  app.classList.toggle('focus', !!prefs.focus); paintBars();
  app.classList.toggle('side-off', !prefs.side);
}

/* ---------- 기기 저장소 (IndexedDB) ----------
   원고 한 편: {id, title, html, chars, updatedAt, dirty, deleted, fileId, rev}
   dirty = 드라이브에 아직 올라가지 않은 변경이 있음 */
const DB = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((ok, bad) => {
    const r = indexedDB.open('wongo', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if(!d.objectStoreNames.contains('ms')) d.createObjectStore('ms', {keyPath: 'id'});
      if(!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
  }));
  const run = async (name, mode, body) => {
    const d = await open();
    return new Promise((ok, bad) => {
      const t = d.transaction(name, mode); let out;
      t.oncomplete = () => ok(out); t.onerror = () => bad(t.error); t.onabort = () => bad(t.error);
      body(t.objectStore(name), v => { out = v; });
    });
  };
  return {
    all: () => run('ms', 'readonly', (s, set) => { const q = s.getAll(); q.onsuccess = () => set(q.result); }),
    get: id => run('ms', 'readonly', (s, set) => { const q = s.get(id); q.onsuccess = () => set(q.result); }),
    put: rec => run('ms', 'readwrite', s => { s.put(rec); }),
    del: id => run('ms', 'readwrite', s => { s.delete(id); }),
    clear: async () => { await run('ms', 'readwrite', s => { s.clear(); }); await run('kv', 'readwrite', s => { s.clear(); }); },
    /* 읽고-고치고-쓰기를 한 번에: fn이 null이면 지우고, undefined면 그대로 둔다 */
    update: (id, fn) => run('ms', 'readwrite', (s, set) => {
      const q = s.get(id);
      q.onsuccess = () => { const nv = fn(q.result); if(nv === null) s.delete(id); else if(nv !== undefined) s.put(nv); set(nv); };
    })
  };
})();
if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- 상태 ---------- */
let cur = null, list = [], dirty = false, saving = false, timer = null, resetting = false;
const titleVal = () => $('#title').value.trim() || '제목 없는 원고';
function setSave(state, msg){
  const el = $('#saveState');
  el.classList.toggle('err', state === 'error');
  el.textContent = msg || {pending: '입력 중', saving: '저장 중…', saved: '기기에 저장됨', error: '저장 실패'}[state] || '';
  if(state === 'error' && narrow()) toast(el.textContent);
}
function notice(text, btnLabel, onBtn){
  $('#noticeText').textContent = text; $('#notice').hidden = false;
  const b = $('#noticeBtn'); b.hidden = !btnLabel; b.textContent = btnLabel || ''; b.onclick = onBtn || null;
}
$('#noticeClose').onclick = () => { $('#notice').hidden = true; };

/* ---------- 통계 · 목차 ---------- */
const plain = () => paper.innerText.replace(/ /g, ' ');
const countChars = () => plain().replace(/\n/g, '').length;
function stats(){
  const t = plain(), chars = t.replace(/\n/g, '').length;
  $('#sChars').textContent = chars.toLocaleString();
  $('#sNoSp').textContent = t.replace(/\s/g, '').length.toLocaleString();
  $('#sPages').textContent = (chars / 200).toFixed(1);
  paper.classList.toggle('blank', t.trim() === '');
  document.dispatchEvent(new Event('wongo:stats'));
}
const chapRe = /^(제\s*\d+\s*[장화부막편]|\d+\s*[.)]\s|#\s)/;
let olTimer;
function outlineSoon(){ clearTimeout(olTimer); olTimer = setTimeout(outline, 500); }
/* 장면 목록은 원고 목록에서 지금 원고 바로 밑에 붙여 보인다(renderList가 옮겨 붙임).
   접어 두고(기기마다 기억), 「장면」 줄을 누르면 펼친다 */
const olSec = $('#outlineSec'), olUl = $('#outline'), olCnt = $('#olCount'), olTg = $('#olToggle');
function olOpen(on){
  olTg.setAttribute('aria-expanded', String(on)); olUl.hidden = !on; olSec.classList.toggle('open', on);
}
olOpen(!!lsGet('ol-open', false));
olTg.onclick = () => { const on = olTg.getAttribute('aria-expanded') !== 'true'; olOpen(on); lsSet('ol-open', on); };
/* 장면 목록: '제1장'·'1. '·'# '으로 시작하는 장 제목, 기호만 있는 줄(*, ***, ＊ …), 숫자만 있는 줄로 나눈 자리를 모은다.
   나눈 자리가 하나도 없으면 칸째 숨긴다. */
const sceneRe = /^[\s*＊✱✲⁂∗★☆◆◇○●·•~\-–—]+$/;
const numRe = /^(\d{1,3}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]+)\.?$/;
function outline(){
  const ul = olUl; ul.textContent = '';
  const blocks = [...paper.children];
  const textOf = el => el.innerText.replace(/\s+/g, ' ').trim();
  const kindOf = el => { const t = textOf(el); if(!t) return null; if(el.classList.contains('chap') || chapRe.test(t)) return 'chap'; if(numRe.test(t)) return 'num'; if(sceneRe.test(t)) return 'div'; return null; };
  const firstText = (from, to) => { for(let k = from; k < to; k++){ const t = textOf(blocks[k]); if(t && !kindOf(blocks[k])) return {el: blocks[k], t}; } return null; };
  const marks = []; blocks.forEach((el, i) => { const k = kindOf(el); if(k) marks.push({el, i, k}); });
  const items = [];
  if(marks.length){
    let scene = 0;
    const pre = firstText(0, marks[0].i);
    if(pre){ scene = 1; items.push({el: pre.el, t: marks[0].k === 'chap' ? '처음' : '장면 1', s: pre.t}); }
    marks.forEach((m, j) => {
      const end = j + 1 < marks.length ? marks[j + 1].i : blocks.length;
      const f = firstText(m.i + 1, end);
      if(m.k === 'chap'){ scene = f ? 1 : 0; items.push({el: m.el, t: textOf(m.el).replace(/^#\s*/, ''), s: '', chap: true}); }
      else { scene++; items.push({el: m.el, t: m.k === 'num' ? textOf(m.el).replace(/\.$/, '') : '장면 ' + scene, s: f ? f.t : ''}); }
    });
  }
  olSec.hidden = !items.length;
  if(olSec.parentNode && olSec.parentNode.classList && olSec.parentNode.classList.contains('ms-ol')) olSec.parentNode.hidden = !items.length;
  olCnt.textContent = items.length ? String(items.length) : '';
  for(const it of items){
    const li = document.createElement('li'), b = document.createElement('button');
    const t = document.createElement('span'); t.className = 'ol-t' + (it.chap ? ' chap' : ''); t.textContent = it.t.slice(0, 40);
    b.appendChild(t);
    if(it.s){ const s = document.createElement('span'); s.className = 'ol-s'; s.textContent = it.s.slice(0, 40); b.appendChild(s); }
    b.onclick = () => { it.el.scrollIntoView({behavior: 'smooth', block: 'start'}); if(narrow()) drawer(false); };
    li.appendChild(b); ul.appendChild(li);
  }
}

/* ---------- 원고 목록 ---------- */
function fmtWhen(t){
  if(!t) return '';
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? hhmm(t) : (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
}
let trash = [];
async function refreshList(){
  const all = (await DB.all()).filter(r => !r.deleted);
  list = all.filter(r => !r.trashed); trash = all.filter(r => r.trashed);
  renderList(); renderTrash();
}
function renderList(){
  const ul = $('#msList'); ul.textContent = '';
  const items = list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  if(!items.length){ const li = document.createElement('li'); li.className = 'hint'; li.textContent = '원고가 없습니다'; ul.appendChild(li); return; }
  for(const m of items){
    const li = document.createElement('li'); li.className = 'ms' + (cur && cur.id === m.id ? ' on' : '');
    const open = document.createElement('button'); open.className = 'ms-open';
    const t = document.createElement('span'); t.className = 'ms-t'; t.textContent = m.title || '제목 없는 원고';
    const mm = document.createElement('span'); mm.className = 'ms-m';
    mm.textContent = ((m.chars || 0) / 200).toFixed(1) + '매 · ' + fmtWhen(m.updatedAt);
    if(m.dirty && Drive.enabled()){ const dot = document.createElement('span'); dot.className = 'dot'; dot.textContent = ' · 올릴 내용 있음'; mm.appendChild(dot); }
    open.append(t, mm); open.onclick = () => openMs(m.id);
    const del = document.createElement('button'); del.className = 'ms-del'; del.textContent = '삭제'; del.title = '휴지통으로 옮기기';
    del.onclick = () => trashMs(m.id);
    li.append(open, del); ul.appendChild(li);
    if(cur && cur.id === m.id){ const ol = document.createElement('li'); ol.className = 'ms-ol'; ol.hidden = olSec.hidden; ol.appendChild(olSec); ul.appendChild(ol); }   // 장면 목록은 지금 원고 밑에
  }
}

/* ---------- 열기 · 저장 ---------- */
function setContent(html, title){
  paper.innerHTML = html && html.trim() ? html : '<div><br></div>';
  cleanJunk(paper);
  $('#title').value = title && title !== '제목 없는 원고' ? title : '';
  stats(); outline();
  document.dispatchEvent(new Event('wongo:open'));
}
/* 본문을 다시 그릴 때 커서 자리 지키기: 문단 번호·문단 글·문단 안 글자 위치로 적어 두었다가,
   같은 글의 문단(가장 가까운 것)이 있으면 그 문단으로, 없으면 같은 번호 문단으로 돌아간다. 본문에 커서가 없었으면 아무것도 하지 않는다 */
function caretAt(){
  const s = getSelection();
  if(document.activeElement !== paper || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  if(!paper.contains(r.startContainer) || !paper.contains(r.endContainer)) return null;
  const kids = [...paper.children];
  const spot = (node, off) => {
    if(node === paper){ const i = Math.min(off, kids.length - 1); return i < 0 ? null : {i, off: 0, text: kids[i].textContent}; }
    const i = kids.findIndex(k => k.contains(node));
    if(i < 0) return null;
    const pre = document.createRange(); pre.setStart(kids[i], 0); pre.setEnd(node, off);
    return {i, off: pre.toString().length, text: kids[i].textContent};
  };
  const a = spot(r.startContainer, r.startOffset), b = r.collapsed ? a : spot(r.endContainer, r.endOffset);
  return a && b ? {a, b} : null;
}
function caretBack(at){
  if(!at) return;
  const kids = [...paper.children];
  if(!kids.length) return;
  const block = p => {
    let best = -1, bd = Infinity;
    kids.forEach((k, i) => { const d = Math.abs(i - p.i); if(d < bd && k.textContent === p.text){ best = i; bd = d; } });
    return kids[best < 0 ? Math.min(p.i, kids.length - 1) : best];
  };
  const point = (el, off) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n, last = null;
    while((n = w.nextNode())){ if(off <= n.length) return [n, off]; off -= n.length; last = n; }
    return last ? [last, last.length] : [el, 0];
  };
  const ka = block(at.a), kb = at.b === at.a ? ka : block(at.b);
  const r = document.createRange();
  r.setStart(...point(ka, at.a.off));
  if(at.b === at.a) r.collapse(true);
  else { try{ r.setEnd(...point(kb, at.b.off)); }catch(e){} if(r.collapsed && at.b !== at.a) r.collapse(true); }
  if(document.activeElement !== paper) paper.focus({preventScroll: true});
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
async function openMs(id){
  if(cur && cur.id === id){ if(narrow()) drawer(false); return; }
  await flush();
  const r = await DB.get(id);
  if(!r || r.deleted){ await refreshList(); return; }
  cur = {id};
  setContent(r.html, r.title);
  lsSet('last', id);
  renderList();
  setSave('saved', '');
  if(narrow()) drawer(false);
}
function schedule(ms){ clearTimeout(timer); timer = setTimeout(() => flush(), ms); }
function onEdit(){
  if(!cur) return;
  dirty = true; setSave('pending'); stats(); outlineSoon();
  schedule(800);
}
async function flush(){
  if(!cur || !dirty || resetting) return;
  if(saving){ schedule(300); return; }
  saving = true; dirty = false; clearTimeout(timer);
  const id = cur.id, html = paper.innerHTML, title = titleVal(), chars = countChars(), now = Date.now();
  try{
    await DB.update(id, r => Object.assign({id, fileId: null, rev: null}, r || {}, {title, html, chars, updatedAt: now, dirty: true, deleted: false}));
    setSave('saved', '기기에 저장됨 · ' + hhmm(now));
    const m = list.find(x => x.id === id);
    if(m){ Object.assign(m, {title, chars, updatedAt: now, dirty: true}); renderList(); } else refreshList();
    Drive.soon(4000);
  }catch(e){
    dirty = true;
    setSave('error', e && e.name === 'QuotaExceededError' ? '기기 저장 공간이 부족합니다' : '기기에 저장하지 못했습니다');
  }finally{ saving = false; }
  if(dirty) schedule(800);
}
async function newMs(title, html, kind, more){   // more: 이 기기의 기록에만 더 적을 것(자동편집에서 뺀 글 cut)
  await flush();
  const id = newId();
  cur = {id};
  setContent(html || '', title || '');
  dirty = true; await flush();
  if(more) await DB.update(id, r => r ? Object.assign({}, r, more) : undefined);
  if(kind) await saveLt(id, {kind});
  if(kind || more) document.dispatchEvent(new Event('wongo:open'));  // 글 종류는 새 원고를 만들 때 정한다
  lsSet('last', id); await refreshList();
  paper.focus();
}
/* 화면을 바꾸지 않고 원고 만들기·고치기(translate.js가 옮긴 장을 쌓는다). fn(본문 요소)이 거짓을 돌려주면 저장하지 않는다 */
async function addMs(title, html){
  const id = newId(), d = document.createElement('div'); d.innerHTML = html;
  await DB.put({id, title, html, chars: d.textContent.length, updatedAt: Date.now(), lt: null, dirty: true, fileId: null, rev: null});
  await refreshList(); Drive.soon(4000);
  return id;
}
async function editMs(id, fn){
  if(cur && cur.id === id){ if(fn(paper) !== false){ onEdit(); await flush(); } return true; }
  const r = await DB.get(id); if(!r || r.deleted || r.trashed) return false;
  const d = document.createElement('div'); d.innerHTML = r.html || '';
  if(fn(d) === false) return true;
  await DB.update(id, x => x ? Object.assign({}, x, {html: d.innerHTML, chars: d.textContent.length, updatedAt: Date.now(), dirty: true}) : undefined);
  await refreshList(); Drive.soon(4000);
  return true;
}
/* ---------- 휴지통 ---------- */
const TRASH_DAYS = 30;
function renderTrash(){
  const ul = $('#trashList'); ul.textContent = '';
  $('#trashToggle').hidden = !trash.length;
  const tl = trash.length ? '휴지통 (' + trash.length + '편)' : '휴지통';
  $('#trashToggle').title = tl; $('#trashToggle').setAttribute('aria-label', tl);
  if(!trash.length){ $('#trashPanel').hidden = true; $('#trashToggle').setAttribute('aria-expanded', 'false'); return; }
  for(const m of trash.slice().sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0))){
    const li = document.createElement('li'); li.className = 'ms';
    const info = document.createElement('div'); info.className = 'ms-open';
    const t = document.createElement('span'); t.className = 'ms-t'; t.textContent = m.title || '제목 없는 원고';
    const mm = document.createElement('span'); mm.className = 'ms-m';
    const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - (m.trashedAt || Date.now())) / 86400000));
    mm.textContent = ((m.chars || 0) / 200).toFixed(1) + '매 · ' + left + '일 뒤 지워짐';
    info.append(t, mm);
    const btns = document.createElement('div'); btns.className = 'tr-btns';
    const back = document.createElement('button'); back.className = 'tr-btn'; back.textContent = '되살리기';
    back.onclick = () => restoreMs(m.id);
    const del = document.createElement('button'); del.className = 'tr-btn del'; del.textContent = '완전 삭제';
    let armT;
    del.onclick = () => {
      if(!del.classList.contains('arm')){ del.classList.add('arm'); del.textContent = '정말 삭제'; armT = setTimeout(() => { del.classList.remove('arm'); del.textContent = '완전 삭제'; }, 3000); return; }
      clearTimeout(armT); purgeMs([m.id]);
    };
    btns.append(back, del); li.append(info, btns); ul.appendChild(li);
  }
}
$('#trashToggle').onclick = () => {
  const open = $('#trashPanel').hidden;
  $('#trashPanel').hidden = !open; $('#trashToggle').setAttribute('aria-expanded', String(open));
};
let emptyArmT;
$('#trashEmpty').onclick = () => {
  const b = $('#trashEmpty');
  if(!b.classList.contains('arm')){ b.classList.add('arm'); b.textContent = '정말 비우기 (' + trash.length + '편)'; emptyArmT = setTimeout(() => { b.classList.remove('arm'); b.textContent = '휴지통 비우기'; }, 3000); return; }
  clearTimeout(emptyArmT); b.classList.remove('arm'); b.textContent = '휴지통 비우기';
  purgeMs(trash.map(x => x.id));
};
async function openNext(){
  cur = null; dirty = false;
  const next = list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  if(next) await openMs(next.id); else await newMs();
}
async function trashMs(id){
  if(cur && cur.id === id) await flush();
  const r = await DB.get(id); if(!r) return;
  const nothing = !r.fileId && isBlank(r) && ltEmpty(r.lt);
  if(nothing) await DB.del(id);  // 아무것도 안 쓴 새 원고는 바로 지움
  else await DB.update(id, x => x ? Object.assign({}, x, {trashed: true, trashedAt: Date.now(), dirty: true}) : undefined);
  await refreshList();
  if(cur && cur.id === id) await openNext();
  if(!nothing) notice('「' + (r.title || '제목 없는 원고') + '」을(를) 휴지통으로 옮겼습니다.', '되돌리기', () => { $('#notice').hidden = true; restoreMs(id); });
  Drive.soon(1500);
}
async function restoreMs(id){
  await DB.update(id, x => x ? Object.assign({}, x, {trashed: false, trashedAt: null, dirty: true}) : undefined);
  await refreshList();
  await openMs(id);
  setSave('saved', '휴지통에서 되살렸습니다');
  Drive.soon(1500);
}
async function purgeMs(ids){
  for(const id of ids) await DB.update(id, r => !r ? undefined : r.fileId ? Object.assign({}, r, {deleted: true, dirty: false}) : null);
  await refreshList();
  Drive.soon(500);
}
async function purgeOldTrash(){
  const limit = Date.now() - TRASH_DAYS * 86400000;
  const old = (await DB.all()).filter(r => r.trashed && !r.deleted && (r.trashedAt || 0) < limit).map(r => r.id);
  if(old.length) await purgeMs(old);
}
async function removeMs(id){
  await DB.update(id, r => !r ? undefined : r.fileId ? Object.assign({}, r, {deleted: true, dirty: false}) : null);
  if(cur && cur.id === id){ cur = null; dirty = false; }
  await refreshList();
  if(!cur){
    const next = list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    if(next) await openMs(next.id); else await newMs();
  }
  Drive.soon(500);
}

const isBlank = r => !r.chars && (!r.title || r.title === '제목 없는 원고');
/* 라이트닝 자료가 비어 있고 글 종류도 소설(기본)이면 비었다고 본다. 시나리오·산문으로 정했거나 조각·스토밍 개요가 있으면 글 없이도 휴지통으로 보낸다 */
const ltEmpty = lt => !lt || (!(lt.frags || []).length && !(lt.mats || []).some(x => !x.del) && !lt.storm && !lt.mark && (!lt.kind || lt.kind === 'novel'));
/* 라이트닝 자료(조각·정리 위치·스토밍)를 기록에 쓴다. lightning.js가 부른다 */
async function saveLt(id, lt){
  if(!cur || cur.id !== id) return;
  await flush();
  const now = Date.now();
  const r = await DB.update(id, x => x ? Object.assign({}, x, {lt: lt || null, updatedAt: now, dirty: true}) : undefined);
  if(!r) return;
  const m = list.find(x => x.id === id);
  if(m){ Object.assign(m, {updatedAt: now, dirty: true}); renderList(); }
  Drive.soon(4000);
}
/* 라이트닝 자료(조각·정리 위치·스토밍 개요)를 두 기기에서 따로 바꿨을 때:
   조각은 합치고, 정리 위치는 이 기기 것을, 스토밍 개요는 더 나중에 고친 쪽을 쓴다. 모르는 칸도 버리지 않는다 */
function mergeLt(a, b){
  if(!a) return b || null;
  if(!b) return a;
  const m = new Map();
  for(const f of b.frags || []) m.set(f.id, f);
  for(const f of a.frags || []) m.set(f.id, Object.assign({}, m.get(f.id) || {}, f));
  const out = Object.assign({}, b, a, {frags: [...m.values()].sort((x, y) => (x.at || 0) - (y.at || 0)), mark: a.mark || b.mark || null});
  // 스토밍 자료(lightning.js): 목록은 합치고, 같은 자료는 더 나중에 고친 쪽(mt). 지운 표시(del)는 어느 쪽이든 남긴다
  if(a.mats || b.mats){
    const mm = new Map();
    for(const x of b.mats || []) mm.set(x.id, x);
    for(const x of a.mats || []){
      const y = mm.get(x.id);
      mm.set(x.id, !y ? x : Object.assign({}, (x.mt || 0) >= (y.mt || 0) ? x : y, x.del || y.del ? {del: Math.max(x.del || 0, y.del || 0)} : {}));
    }
    out.mats = [...mm.values()].sort((x, y) => (x.at || 0) - (y.at || 0));
  }
  const sa = a.storm, sb = b.storm;
  if(sa || sb) out.storm = !sa ? sb : !sb ? sa : ((sa.at || 0) >= (sb.at || 0) ? sa : sb);
  return out;
}
/* 드라이브에서 바뀐 내용이 들어왔을 때 */
async function onRemote(ch){
  if(cur && ch.added.size && !dirty){
    const r = await DB.get(cur.id);
    if(r && !r.fileId && isBlank(r) && !paper.innerText.trim()){  // 처음 열 때 만든 빈 원고는 치우고 받은 원고를 연다
      await DB.del(cur.id); cur = null;
      await refreshList();
      const next = list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
      if(next) await openMs(next.id); else await newMs();
    }
  }
  await refreshList();
  if(cur && ch.removed.has(cur.id)){
    cur = null; dirty = false;
    const next = list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    if(next) await openMs(next.id); else await newMs();
    notice('지금 열려 있던 원고가 다른 기기에서 삭제되었습니다.');
  } else if(cur && ch.updated.has(cur.id) && !list.find(x => x.id === cur.id)){
    await openNext();
    notice('지금 열려 있던 원고를 다른 기기에서 휴지통으로 옮겼습니다.');
  } else if(cur && ch.updated.has(cur.id) && !dirty){
    const r = await DB.get(cur.id), top = $('#scroll').scrollTop;
    if(r && r.html === paper.innerHTML){ if(document.activeElement !== $('#title')) $('#title').value = r.title && r.title !== '제목 없는 원고' ? r.title : ''; }
    else if(r){
      const at = caretAt();   // 다른 기기에서 고친 본문을 받을 때도 커서는 쓰던 문단·자리에 남긴다(그 문단을 찾아간다)
      setContent(r.html, r.title); $('#scroll').scrollTop = top;
      caretBack(at);
      setSave('saved', '다른 기기의 내용을 받았습니다');
    }
  }
  if(ch.conflicts.length) notice('「' + ch.conflicts.join('」, 「') + '」을(를) 두 기기에서 따로 고쳐서, 다른 기기의 내용은 「… (다른 기기 사본)」으로 따로 남겼습니다. 필요한 부분을 옮긴 뒤 사본을 지우세요.');
}

/* ---------- 메뉴 접기 · 목록 ---------- */
/* 위쪽 상태 표시줄·아래쪽 내비게이션 막대 색: 메뉴가 있을 땐 메뉴 바탕색, 접으면 종이색으로 맞춰 파란 띠가 안 보이게 한다 */
function paintBars(){
  try{
    const m = document.querySelector('meta[name="theme-color"]'); if(!m) return;
    const v = getComputedStyle(document.documentElement).getPropertyValue(app.classList.contains('focus') ? '--paper' : '--chrome').trim();
    if(v) m.setAttribute('content', v);
  }catch(e){}
}
try{ matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintBars); }catch(e){}
function setFocus(on){ prefs.focus = on; savePrefs(); app.classList.toggle('focus', on); paintBars(); $('#fab').classList.remove('away'); fullScreen(on); if(on){ drawer(false); closeMenu(); } }
/* 메뉴를 접어도 브라우저 전체 화면은 켜지 않는다(켜면 '전체 화면을 종료하려면…' 안내가 뜨고 닫히지 않는다). 홈 화면에 설치한 앱은 주소창이 원래 없다. 혹시 이미 전체 화면이면 풀어 준다 */
function fullScreen(on){
  try{ if(document.fullscreenElement) document.exitFullscreen().catch(() => {}); }catch(e){}
}
/* 메뉴 버튼이 글과 겹치지 않게: 아래로 내리면 숨고, 위로 올리면 다시 나타난다 */
let fabTop = 0;
$('#scroll').addEventListener('scroll', () => {
  const t = $('#scroll').scrollTop;
  if(t > fabTop + 4 && t > 40) $('#fab').classList.add('away');
  else if(t < fabTop - 4 || t <= 40) $('#fab').classList.remove('away');
  if(Math.abs(t - fabTop) > 4 || t <= 40) fabTop = t;
}, {passive: true});

function drawer(on){ if(on){ alignSide(); parkCaret(); } app.classList.toggle('drawer', on); }
/* 좁은 화면에서 원고 창(서랍)을 열면 톱니·새 원고 줄이 메뉴 줄과 같은 높이·같은 줄에 오게: 메뉴 줄 자리를 재어 서랍에 넘긴다.
   메뉴가 숨어 있으면(집중 모드) 원래대로 */
function alignSide(){
  const sd = $('#side'), t = $('#tools').getBoundingClientRect();
  if(narrow() && t.height){ sd.style.setProperty('--hd-top', t.top + 'px'); sd.style.setProperty('--hd-h', t.height + 'px'); sd.classList.add('hd-al'); }
  else sd.classList.remove('hd-al');
}
new ResizeObserver(alignSide).observe($('#bar'));
window.addEventListener('resize', alignSide);
alignSide();
$('#hideBtn').onclick = () => setFocus(true);
$('#fab').onclick = () => setFocus(false);
$('#sideBtn').onclick = () => {
  if(narrow()) drawer(!app.classList.contains('drawer'));
  else { prefs.side = !prefs.side; savePrefs(); app.classList.toggle('side-off', !prefs.side); }
};
$('#backdrop').onclick = () => drawer(false);

/* ---------- 도구 ---------- */
$('#tools').addEventListener('mousedown', e => { if(e.target.closest('button')) e.preventDefault(); });
document.querySelectorAll('[data-cmd]').forEach(b => b.addEventListener('click', () => { paper.focus(); document.execCommand(b.dataset.cmd); onEdit(); }));
function curBlock(){
  const s = getSelection(); if(!s.rangeCount) return null;
  let n = s.anchorNode; if(!paper.contains(n)) return null;
  while(n && n.parentNode !== paper) n = n.parentNode;
  return n && n !== paper ? n : null;
}
if($('#chapBtn')) $('#chapBtn').onclick = () => {
  let b = curBlock(); if(!b){ paper.focus(); return; }
  if(b.nodeType !== 1 || /^(BR|B|I|SPAN|STRONG|EM)$/.test(b.tagName)){ const d = document.createElement('div'); paper.insertBefore(d, b); d.appendChild(b); b = d; }
  b.classList.toggle('chap'); onEdit(); outline();
};
$('#font').onchange = () => { prefs.font = $('#font').value; savePrefs(); applyPrefs(); };
$('#fsize').oninput = () => {
  const v = +$('#fsize').value;
  if(fsTarget === 'sel' && fsRange){  // 고른 부분만
    if(!fsSpans) fsSpans = fsWrap(fsRange);
    fsSet(fsSpans, Math.round(v / prefs.fs * 1000) / 1000);
    $('#fsVal').textContent = v; return;
  }
  if(v >= 11 && v <= 30){ prefs.fs = v; savePrefs(); applyPrefs(); }
};
$('#lh').oninput = () => { prefs.lh = +$('#lh').value; savePrefs(); applyPrefs(); };
$('#indent').onchange = () => { prefs.indent = $('#indent').checked; savePrefs(); applyPrefs(); };
$('#tw').onchange = () => { prefs.tw = $('#tw').checked; savePrefs(); applyPrefs(); };
/* 서식: 글자 크기·줄간격은 −/+ 단추로 한 단계씩(꾹 누르면 이어서). 값은 숨은 슬라이더(#fsize, #lh)에 담아
   원래 처리(input: 바로 반영, change: 고른 부분 크기 마무리)를 그대로 쓴다 */
function stepVal(id, d){
  const el = $('#' + id), v0 = +el.value;
  const v = Math.max(+el.min, Math.min(+el.max, Math.round((v0 + d) * 100) / 100));
  if(v === v0) return false;
  el.value = v;
  el.dispatchEvent(new Event('input', {bubbles: true}));
  // 고른 부분 크기는 슬라이더를 놓을 때처럼 마지막 누름 뒤에 한 번만 마무리(change) — 누를 때마다 마무리하면 span이 겹겹이 쌓임
  clearTimeout(stepChgT[id]); stepChgT[id] = setTimeout(() => el.dispatchEvent(new Event('change', {bubbles: true})), 700);
  syncSteps(); return true;
}
const stepChgT = {};
function syncSteps(){
  document.querySelectorAll('[data-step]').forEach(b => {
    const [id, d] = b.dataset.step.split(':'), el = $('#' + id);
    b.disabled = +d < 0 ? +el.value <= +el.min : +el.value >= +el.max;
  });
}
document.querySelectorAll('[data-step]').forEach(b => {
  const [id, d] = b.dataset.step.split(':'); let t1 = null, t2 = null;
  const stop = () => { clearTimeout(t1); clearInterval(t2); t1 = t2 = null; };
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); if(e.button > 0) return;
    stop(); stepVal(id, +d);
    t1 = setTimeout(() => { t2 = setInterval(() => { if(!stepVal(id, +d)) stop(); }, 90); }, 450);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, stop));
  b.addEventListener('click', e => { if(e.detail === 0) stepVal(id, +d); });   // 키보드(Enter·Space)
});
syncSteps();

$('#title').addEventListener('input', onEdit);
/* 새 원고: 글 종류를 먼저 고른다(소설·시나리오·개요·메일·산문). 고른 종류는 원고의 lt.kind로 남는다 */
const newDlg = $('#newDlg');
const closeNew = () => { newDlg.hidden = true; };
$('#newBtn').onclick = () => { closePops(); parkCaret(); newDlg.hidden = false; const f = newDlg.querySelector('[data-kind="novel"]'); if(f && !narrow()) f.focus(); };
newDlg.querySelectorAll('[data-kind]').forEach(b => { b.onclick = async () => { closeNew(); await newMs('', '', b.dataset.kind); if(narrow()) drawer(false); }; });
$('#newClose').onclick = closeNew;
newDlg.addEventListener('click', e => { if(e.target === newDlg) closeNew(); });
document.addEventListener('keydown', e => { if(e.key === 'Escape' && !newDlg.hidden){ closeNew(); unparkCaret(newDlg); e.stopPropagation(); } }, true);

/* ---------- 찾기 ----------
   2026-12-02에 찾기·바꾸기를 뺐다가, 2026-12-21 작가 요청으로 찾기만 다시: 아래 정보란 「공백 포함」 앞 돋보기(또는 Ctrl+F).
   찾기 칸은 정보란 바로 위에 한 줄로 열리며 본문을 그만큼 밀어 올리고, 찾은 곳은 형광색으로 칠한다.
   칠하기는 CSS Custom Highlight(::highlight)로 해서 원고 글(DOM)에는 손대지 않는다 → 저장·되돌리기·동기화와 상관없음 */
const findbox = $('#findbox'), fIn = $('#fFind'), fInfo = $('#fInfo');
const HL = !!(window.CSS && CSS.highlights && window.Highlight);
const FIND_MAX = 3000;
let fHits = [], fCur = -1, fMore = false, fAnchor = null, fT = 0, fObs = null, fAnim = 0;
/* 찾을 말 → 정규식. 글자 그대로 찾되 영문 대소문자는 가리지 않고, 원고에서 저절로 바뀌는 부호는 둘 다 찾는다
   (" → “ ”, ' → ‘ ’, ... → ⋯, << >> → 《 》, < > → 〈 〉, 띄어쓰기 → 일반·붙는 빈칸) */
function findRe(q){
  const esc = s => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
  let s = '', i = 0;
  while(i < q.length){
    const t = q.slice(i);
    if(t.startsWith('...')){ s += '(?:\\.\\.\\.|⋯)'; i += 3; }
    else if(t.startsWith('<<')){ s += '(?:<<|《)'; i += 2; }
    else if(t.startsWith('%%')){ s += '(?:%%|※)'; i += 2; }
    else if(t.startsWith('>>')){ s += '(?:>>|》)'; i += 2; }
    else {
      const c = q[i++];
      s += c === '"' ? '["“”]' : c === "'" ? "['‘’]" : c === '<' ? '[<〈]' : c === '>' ? '[>〉]' : /\s/.test(c) ? '[ \\u00a0]' : esc(c);
    }
  }
  return new RegExp(s, 'gi');
}
/* 문단마다 글을 이어 붙여 찾고(굵게·번개 밑줄 등으로 글이 쪼개져 있어도), 찾은 자리를 Range로. 문단을 넘는 말은 찾지 않는다 */
function findAll(q){
  const re = findRe(q), hits = [];
  fMore = false;
  for(const blk of paper.childNodes){
    const nodes = [];
    let text = '';
    if(blk.nodeType === 3){ nodes.push({n: blk, at: 0}); text = blk.nodeValue; }
    else if(blk.nodeType === 1){
      const w = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
      let n; while((n = w.nextNode())){ nodes.push({n, at: text.length}); text += n.nodeValue; }
    }
    if(!text) continue;
    re.lastIndex = 0;
    let m, k = 0;
    while((m = re.exec(text))){
      if(!m[0]){ re.lastIndex++; continue; }
      const a = m.index, b = a + m[0].length;
      while(k < nodes.length - 1 && nodes[k + 1].at <= a) k++;
      let j = k; while(j < nodes.length - 1 && nodes[j + 1].at < b) j++;
      const r = document.createRange();
      r.setStart(nodes[k].n, a - nodes[k].at); r.setEnd(nodes[j].n, b - nodes[j].at);
      hits.push(r);
      if(hits.length >= FIND_MAX){ fMore = true; return hits; }
    }
  }
  return hits;
}
const startCmp = (r, at) => { try{ return r.compareBoundaryPoints(Range.START_TO_START, at); }catch(e){ return 1; } };
function firstIdx(test){   // test가 처음 참이 되는 찾은 곳(문서 순서). 없으면 맨 앞(한 바퀴 돎)
  let lo = 0, hi = fHits.length;
  while(lo < hi){ const mid = (lo + hi) >> 1; if(test(fHits[mid])) hi = mid; else lo = mid + 1; }
  return lo < fHits.length ? lo : 0;
}
function paintFind(){
  if(HL){
    if(fHits.length) CSS.highlights.set('lw-find', new Highlight(...fHits)); else CSS.highlights.delete('lw-find');
    const c = fHits[fCur];
    if(c){ const h = new Highlight(c); h.priority = 1; CSS.highlights.set('lw-find-cur', h); } else CSS.highlights.delete('lw-find-cur');
  }
  const q = fIn.value, n = fHits.length;
  fInfo.textContent = !q ? '' : n ? (fCur + 1) + '/' + n + (fMore ? '+' : '') : '없음';
  fInfo.classList.toggle('none', !!q && !n);
  $('#fPrev').disabled = $('#fNext').disabled = !n;
}
/* 지금 찾은 곳이 화면 밖(또는 가장자리)이면 화면 가운데로. 휴대폰 자판이 가린 부분은 빼고 잰다 */
function showFind(){
  const r = fHits[fCur]; if(!r) return;
  const sc = $('#scroll'), box = sc.getBoundingClientRect(), vv = window.visualViewport;
  const rs = r.getClientRects(), b = rs.length ? rs[0] : r.getBoundingClientRect();
  const top = Math.max(box.top, vv ? vv.offsetTop : 0), bottom = Math.min(box.bottom, vv ? vv.offsetTop + vv.height : innerHeight);
  const pad = Math.min(60, (bottom - top) / 4);
  if(b.top < top + pad || b.bottom > bottom - pad) sc.scrollTop += (b.top + b.bottom) / 2 - (top + bottom) / 2;
}
/* keep: 원고가 바뀌어(고쳐 쓰기·번개·다른 원고) 다시 찾을 때 — 지금 찾은 곳 근처를 지키고 화면은 움직이지 않는다 */
function runFind(keep){
  clearTimeout(fT); fT = 0;
  const q = fIn.value, at = keep && fHits[fCur] ? fHits[fCur] : fAnchor;
  fHits = q ? findAll(q) : [];
  if(!fHits.length) fCur = -1;
  else if(at) fCur = firstIdx(r => startCmp(r, at) >= 0);
  else { const t = $('#scroll').getBoundingClientRect().top; fCur = firstIdx(r => r.getBoundingClientRect().bottom > t); }   // 커서가 없었으면 지금 보이는 데부터
  if(!keep) showFind();
  paintFind();
}
function stepFind(d){
  if(fT) return runFind(false);   // 막 친 말이면 먼저 찾기만
  const n = fHits.length; if(!n) return;
  fCur = (fCur + d + n) % n;   // 하나뿐이면 화면에 다시 데려오기만
  fAnchor = fHits[fCur].cloneRange(); fAnchor.collapse(true);
  showFind(); paintFind();
}
/* 열고 닫을 때 찾기 칸이 자라는 만큼 본문을 같이 올리고(닫으면 내리고), 아래쪽 글이 제자리에 남게 한다 */
function slideFind(open){
  cancelAnimationFrame(fAnim);
  const sc = $('#scroll'), fb = findbox;
  const from = fb.hidden ? 0 : fb.offsetHeight;
  fb.hidden = false; fb.style.height = '';
  const full = fb.offsetHeight, to = open ? full : 0, s0 = sc.scrollTop;
  const dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160, t0 = performance.now();
  const end = () => { fb.style.height = ''; if(!open) fb.hidden = true; stH(); };
  const step = now => {
    const p = dur ? Math.min(1, (now - t0) / dur) : 1, e = 1 - Math.pow(1 - p, 3);
    const h = from + (to - from) * e;
    fb.style.height = h + 'px';
    sc.scrollTop = s0 + (h - from);
    if(p < 1) fAnim = requestAnimationFrame(step); else end();
  };
  fb.style.height = from + 'px';
  fAnim = requestAnimationFrame(step);
}
function openFind(){
  if(prefs.focus) setFocus(false);
  closePops();
  if(app.classList.contains('drawer')) drawer(false);
  const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0) : null;
  const inPaper = r && paper.contains(r.startContainer) && paper.contains(r.endContainer);
  const t = inPaper ? r.toString().replace(/\u00a0/g, ' ') : '';
  const pick = t.trim() && t.length <= 80 && !/\n/.test(t);   // 본문에서 고른 말이 있으면 그 말로 찾는다
  if(inPaper){ fAnchor = r.cloneRange(); fAnchor.collapse(true); }
  if(pick) fIn.value = t;
  if(findbox.hidden){
    if(!inPaper) fAnchor = null;
    parkCaret();
    slideFind(true);
    $('#findBtn').setAttribute('aria-expanded', 'true');
    if(!fObs) fObs = new MutationObserver(() => { if(!findbox.hidden && fIn.value){ clearTimeout(fT); fT = setTimeout(() => runFind(true), 200); } });
    fObs.observe(paper, {childList: true, subtree: true, characterData: true});
    runFind(false);
  } else if(pick){ parkCaret(); runFind(false); }
  fIn.focus(); fIn.select();
}
/* toPaper: 지금 찾은 말을 고른 채 본문으로 돌아간다(Esc, 또는 PC에서 닫기). 휴대폰에서 닫기를 누르면 자판이 다시 올라오지 않게 그대로.
   찾기 칸을 연 채 본문에 들어가 고쳐 쓰던 중이면(본문에 커서) 그 자리를 그대로 둔다 */
function closeFind(toPaper){
  if(findbox.hidden) return;
  if(document.activeElement === paper) toPaper = false;
  const r = fCur >= 0 ? fHits[fCur] : null;
  clearTimeout(fT); fT = 0;
  if(fObs) fObs.disconnect();
  fHits = []; fCur = -1; fAnchor = null;
  if(HL){ CSS.highlights.delete('lw-find'); CSS.highlights.delete('lw-find-cur'); }
  $('#findBtn').setAttribute('aria-expanded', 'false');
  const inFind = findbox.contains(document.activeElement);
  slideFind(false);
  if(toPaper && r && paper.contains(r.startContainer) && paper.contains(r.endContainer)){
    parked = null;
    paper.focus({preventScroll: true});
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  } else if(toPaper) unparkCaret(findbox);
  else if(inFind) document.activeElement.blur();
}
$('#findBtn').addEventListener('mousedown', e => e.preventDefault());   // 본문에서 고른 말을 그대로 두고(그 말로 찾는다)
$('#findBtn').onclick = () => { if(findbox.hidden) openFind(); else closeFind(matchMedia('(pointer:fine)').matches); };
findbox.querySelectorAll('button').forEach(b => b.addEventListener('mousedown', e => e.preventDefault()));   // 찾을 말 칸에서 포커스를 빼지 않는다(휴대폰 자판 그대로)
$('#fPrev').onclick = () => stepFind(-1);
$('#fNext').onclick = () => stepFind(1);
$('#fClose').onclick = () => closeFind(matchMedia('(pointer:fine)').matches);
fIn.addEventListener('input', () => { clearTimeout(fT); fT = setTimeout(() => runFind(false), 120); });
fIn.addEventListener('keydown', e => {
  if(e.isComposing || e.keyCode === 229) return;   // 한글 조합 중의 Enter는 글자를 끝내는 데 쓴다
  if(e.key === 'Enter'){ e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); }
  else if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeFind(true); }
});
/* 아래쪽 표시줄(과 찾기 칸) 높이를 재서 번개 단추가 그 위에 뜨게 한다(줄이 늘어도 겹치지 않게) */
function stH(){ document.documentElement.style.setProperty('--st-h', ($('#status').offsetHeight + (findbox.hidden ? 0 : findbox.offsetHeight)) + 'px'); }
if(window.ResizeObserver){ const ro = new ResizeObserver(stH); ro.observe($('#status')); ro.observe(findbox); }

/* ---------- 키보드 · 입력 ---------- */
const dlgOpen = () => !!document.querySelector('[role="dialog"]:not([hidden])');   // 창·시트·읽기/번역 화면
document.addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey;
  if(mod && e.key.toLowerCase() === 's'){ e.preventDefault(); flush().then(() => Drive.soon(0)); }
  else if(mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f' && !dlgOpen()){ e.preventDefault(); openFind(); }
  else if(e.key === 'Escape'){
    if(openPop){ const p = openPop; closePops(); unparkCaret(p); }
    else if(app.classList.contains('drawer')){ drawer(false); unparkCaret($('#side')); }
    else if(!findbox.hidden) closeFind(false);   // 찾기 칸을 연 채 본문에서 Esc: 찾기 칸부터 닫는다(커서는 그 자리)
    else setFocus(!prefs.focus);
  }
});
paper.addEventListener('input', e => {
  if(e.inputType === 'insertParagraph'){
    const b = curBlock(), pr = b && b.previousElementSibling;
    if(b && b.nodeType === 1 && pr && b.classList.contains('chap') && pr.classList.contains('chap')){
      if(!pr.innerText.trim()) pr.classList.remove('chap'); else b.classList.remove('chap');
    }
  }
  // 번개로 나온 문장(점선 밑줄)은 작가가 고쳐 쓰면 밑줄이 사라진다
  const sel = getSelection(), an = sel.rangeCount && sel.anchorNode, el = an && (an.nodeType === 1 ? an : an.parentNode);
  const sp = el && el.closest && el.closest('.lt-new');
  if(sp && paper.contains(sp)){ sp.classList.remove('lt-new'); if(!sp.className) sp.removeAttribute('class'); }
  onEdit();
});
paper.addEventListener('paste', e => {
  e.preventDefault();
  document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
});

/* ---------- 원고 맨 앞에서 백스페이스 ----------
   지울 글이 없으면 아무 일도 하지 않는다. 그냥 두면 브라우저가 첫 문단 상자를 지워서,
   커서가 들여쓰기 밖 맨 앞 칸으로 가고 그 뒤로 친 첫 문단이 들여쓰기 없이 써진다 */
const BLOCK_RE = /^(DIV|P|H[1-6]|LI|UL|OL|BLOCKQUOTE)$/;
/* 크롬이 문단을 잇거나 잘라낼 때 앞뒤 모양을 지키려고 남기는 찌꺼기(인라인 style의 span·font, 문단 div의 style)를
   원고를 열 때 걷어 낸다. 쓰는 중에는 DOM을 건드리지 않고(되돌리기가 깨짐) CSS로만 무시한다(index.html #paper span[style]) */
function cleanJunk(root){
  root.querySelectorAll('font').forEach(f => { f.querySelectorAll('b,strong,i,em').forEach(x => x.replaceWith(...x.childNodes)); f.replaceWith(...f.childNodes); });
  root.querySelectorAll('span[style]:not(.fs)').forEach(sp => { sp.removeAttribute('style'); if(!sp.attributes.length) sp.replaceWith(...sp.childNodes); });
  for(const d of root.children) if(d.hasAttribute('style')) d.removeAttribute('style');
  root.normalize();
}
const wsNode = n => n.nodeType === 3 && !n.nodeValue.trim();
function atPaperStart(){
  const s = getSelection(); if(!s.rangeCount || !s.isCollapsed) return false;
  const r = s.getRangeAt(0), c = r.startContainer;
  if(c === paper) return [...paper.childNodes].slice(0, r.startOffset).every(wsNode);
  if(!paper.contains(c)) return false;
  let top = c; while(top.parentNode !== paper) top = top.parentNode;
  for(let n = top.previousSibling; n; n = n.previousSibling) if(!wsNode(n)) return false;
  const pre = document.createRange(); pre.setStart(top, 0); pre.setEnd(c, r.startOffset);
  const f = pre.cloneContents();
  return f.textContent === '' && !f.querySelector('br,img');
}
paper.addEventListener('beforeinput', e => { if(e.inputType === 'deleteContentBackward' && atPaperStart()) e.preventDefault(); });
/* 그래도 문단 상자 밖에 글이 놓이면(전체 선택 후 지우기·잘라내기, 휴대폰 입력기 등) 커서가 있는 줄을 문단 상자로 감싼다.
   손으로 DOM을 고치면 되돌리기가 어긋나므로 브라우저 명령(formatBlock)으로 — 되돌리기 기록에 한 걸음으로 남는다.
   한글 조합 중에는 건드리지 않는다(조합이 깨짐) */
function keepBlock(){
  const s = getSelection(); if(!s.rangeCount) return;
  const n = s.anchorNode;
  if(!n || (n !== paper && !paper.contains(n))) return;
  if(n === paper){ if([...paper.children].some(x => BLOCK_RE.test(x.tagName))) return; }
  else {
    let top = n; while(top.parentNode !== paper) top = top.parentNode;
    if(top.nodeType === 1 && BLOCK_RE.test(top.tagName)) return;
  }
  document.execCommand('formatBlock', false, 'div');
}
/* 잘라내기·지우기 뒤 크롬의 '치던 모양(typing style)' 버리기 ----------
   장 제목 줄처럼 모양이 다른 문단을 통째로 잘라 내거나 지운 뒤 글을 치면, 크롬이 지워진 글의 모양을
   <font color><span style="font-size: 19.2px"><b>…로 새 글에 입혀 글자가 갑자기 커지거나 작아졌다.
   지운 직후 커서 자리를 한 번 다시 놓으면 그 모양이 버려진다(DOM은 건드리지 않아 되돌리기는 그대로).
   휴대폰 입력기를 흔들지 않게, 고른 범위를 지웠거나 문단 끝에서 문단을 이을 때만 */
let delReset = false;
function atBlockEdge(back){
  const s = getSelection(); if(!s.rangeCount) return false;
  const r = s.getRangeAt(0), c = r.startContainer;
  if(c === paper || !paper.contains(c)) return true;
  let top = c; while(top.parentNode !== paper) top = top.parentNode;
  const q = document.createRange();
  if(back){ q.setStart(top, 0); q.setEnd(c, r.startOffset); } else { q.setStart(c, r.startOffset); q.setEnd(top, top.nodeType === 3 ? top.nodeValue.length : top.childNodes.length); }
  return q.toString() === '';
}
paper.addEventListener('beforeinput', e => {
  if(e.isComposing || !/^delete/.test(e.inputType || '')) return;
  const s = getSelection();
  delReset = /ByCut|ByDrag/.test(e.inputType) || (s.rangeCount && !s.isCollapsed) || (/Backward/.test(e.inputType) ? atBlockEdge(true) : atBlockEdge(false));
});
paper.addEventListener('input', e => {
  if(e.isComposing || /^history/.test(e.inputType || '')) return;   // 되돌리기·다시하기가 만든 모양은 그대로 둔다
  keepBlock();
  if(delReset && /^delete/.test(e.inputType || '')){
    const s = getSelection();
    if(s.rangeCount && paper.contains(s.anchorNode)){ const r = s.getRangeAt(0); s.removeAllRanges(); s.addRange(r); }
  }
  delReset = false;
});
paper.addEventListener('compositionend', () => setTimeout(keepBlock, 0));

/* ---------- 쓰는 줄을 화면 가운데에 (타자기 스크롤) ----------
   글을 치거나 키보드로 커서를 옮기면, 커서가 있는 줄을 보이는 화면(휴대폰은 자판을 뺀 부분)의 가운데로 맞춘다.
   마우스·손가락으로 누른 자리는 그대로 둔다. 글이 아직 가운데까지 내려오지 않았으면 위에서부터 쓴다. 서식 메뉴에서 끈다 */
const scroller = $('#scroll');
function caretBox(){
  const s = getSelection(); if(!s.rangeCount) return null;
  const n = s.focusNode, o = s.focusOffset;
  if(!n || (n !== paper && !paper.contains(n))) return null;
  const r = document.createRange(); r.setStart(n, o); r.collapse(true);
  const rs = r.getClientRects(), rc = rs.length ? rs[rs.length - 1] : null;
  if(rc && rc.height) return rc;
  // 빈 줄처럼 커서 자리를 잴 수 없으면 그 자리 글 상자의 한 줄로
  let el = n.nodeType === 1 ? (n.childNodes[o] || n.childNodes[o - 1] || n) : n.parentNode;
  if(el && el.nodeType !== 1) el = el.parentNode;
  if(el && el.nodeName === 'BR') el = el.parentNode;
  if(!el || !el.getBoundingClientRect) return null;
  const b = el.getBoundingClientRect(), lh = parseFloat(getComputedStyle(el).lineHeight) || b.height;
  if(!b.height) return null;
  return b.height <= lh * 1.5 ? b : (o === 0 ? {top: b.top, bottom: b.top + lh} : {top: b.bottom - lh, bottom: b.bottom});
}
function centerCaret(){
  if(!prefs.tw || document.activeElement !== paper) return;
  const rc = caretBox(); if(!rc) return;
  const box = scroller.getBoundingClientRect(), vv = window.visualViewport;
  const top = Math.max(box.top, vv ? vv.offsetTop : 0), bottom = Math.min(box.bottom, vv ? vv.offsetTop + vv.height : innerHeight);
  if(bottom - top < 80) return;
  const d = (rc.top + rc.bottom) / 2 - (top + bottom) / 2;
  if(Math.abs(d) > 2) scroller.scrollTop += d;
}
let twF = 0, navAt = 0;
const twSoon = () => { if(!prefs.tw) return; cancelAnimationFrame(twF); twF = requestAnimationFrame(centerCaret); };
paper.addEventListener('input', twSoon);
paper.addEventListener('keydown', e => { if(/^(Arrow|Page|Home$|End$|Enter$|Backspace$|Delete$)/.test(e.key)) navAt = Date.now(); });
document.addEventListener('selectionchange', () => { if(Date.now() - navAt < 400) twSoon(); });
if(window.visualViewport) visualViewport.addEventListener('resize', () => { if(document.activeElement === paper) setTimeout(twSoon, 80); });
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') flush(); else Drive.soon(300); });
window.addEventListener('pagehide', () => { flush(); });

/* ---------- 문단 모델 (내보내기용) ---------- */
function paragraphs(root){
  const paras = []; let p = null;
  const start = chap => { p = {runs: [], chap}; };
  const end = () => { if(p){ paras.push(p); p = null; } };
  (function walk(node, fmt, chap){
    for(const n of node.childNodes){
      if(n.nodeType === 3){ if(!p) start(chap); if(n.nodeValue) p.runs.push({t: n.nodeValue, b: fmt.b, i: fmt.i, r: fmt.r || 1}); }
      else if(n.nodeType === 1){
        const tag = n.tagName;
        if(tag === 'BR'){ if(!p) start(chap); end(); continue; }
        const f = {b: fmt.b || tag === 'B' || tag === 'STRONG', i: fmt.i || tag === 'I' || tag === 'EM',   // 인라인 style의 굵기·기울임은 크롬 찌꺼기라 보지 않음(화면에서도 무시)
           r: n.classList && n.classList.contains('fs') ? (Number(n.dataset.r) || 1) : (fmt.r || 1)};
        if(/^(DIV|P|H[1-6]|LI)$/.test(tag)){
          end(); const c = chap || n.classList.contains('chap'); const before = paras.length;
          walk(n, f, c);
          if(p) end(); else if(paras.length === before){ start(c); end(); }
        } else walk(n, f, chap);
      }
    }
  })(root, {b: false, i: false, r: 1}, false);
  end();
  return paras;
}
function escapeHtml(s){ return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function parasToHtml(paras){
  return paras.map(p => {
    const inner = p.runs.map(r => { let s = escapeHtml(r.t.replace(/\t/g, ' ')); if(r.i) s = '<i>' + s + '</i>'; if(r.b) s = '<b>' + s + '</b>'; if(r.r && r.r !== 1) s = '<span class="fs" data-r="' + r.r + '" style="font-size:' + r.r + 'em">' + s + '</span>'; return s; }).join('');
    return '<div' + (p.chap ? ' class="chap"' : '') + '>' + (inner || '<br>') + '</div>';
  }).join('');
}

/* ---------- 불러오기 ---------- */
const importErrors = {
  hwp_password: '암호가 걸린 한글 문서는 열 수 없습니다. 한글에서 암호를 풀고 다시 저장해 주세요',
  hwp_distribution: '배포용 문서는 열 수 없습니다. 한글에서 일반 문서로 저장해 주세요',
  hwp_empty: '문서에서 본문을 찾지 못했습니다', hwpx_empty: '문서에서 본문을 찾지 못했습니다',
  unknown_format: '한글 문서 형식이 아닙니다', backup: '라이트닝 라이트 원고 백업 파일이 아닙니다',
  unsupported: 'HWP·HWPX·DOCX·TXT·EPUB·PDF 파일이나 원고 백업(.json)만 불러올 수 있습니다'
};
$('#importBtn').addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); $('#fileIn').click(); } });
let toastT;
function toast(msg, ms){ const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms || 6000); }
$('#toast').addEventListener('click', () => { $('#toast').hidden = true; });
$('#importBtn').addEventListener('click', () => {
  let opened = false;
  const mark = () => { opened = true; };
  window.addEventListener('blur', mark, {once: true});
  document.addEventListener('visibilitychange', mark, {once: true});
  $('#fileIn').addEventListener('change', mark, {once: true});
  setTimeout(() => {
    window.removeEventListener('blur', mark); document.removeEventListener('visibilitychange', mark);
    if(!opened) toast('이 화면에서는 기기의 파일 선택 창이 열리지 않습니다. 크롬이나 사파리에서 열어 주세요.', 10000);
  }, 1500);
});
$('#fileIn').onchange = () => { const fs = [...$('#fileIn').files]; $('#fileIn').value = ''; if(fs.length) importFiles(fs, 'device'); };
/* 편집 모드 불러오기: 한 파일이든 여러 파일이든. from: 'device' | 'drive' (EPUB·PDF를 연 뒤 「한글 파일로 저장」이 어디로 갈지) */
const importErr = e => importErrors[e && e.message] || (window.__books && window.__books.errText ? window.__books.errText(e) : '이 파일을 읽지 못했습니다');
async function readImport(f){   // HWP·HWPX·DOCX·TXT → {title, html}
  const ext = ((f.name.match(/\.([^.]+)$/) || [])[1] || '').toLowerCase();
  const title = f.name.replace(/\.(txt|hwp|hwpx|docx)$/i, '');
  const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
  const binary = (head[0] === 0x50 && head[1] === 0x4B) || (head[0] === 0xD0 && head[1] === 0xCF);
  if(!binary && ext && ext !== 'txt' && ext !== 'text') throw new Error(ext === 'doc' ? 'doc_old' : 'unsupported');
  if(binary) return {title, html: parasToHtml(window.__books ? await window.__books.readTextDoc(f) : await Hangul.read(f))};   // 한글·워드
  const buf = await f.arrayBuffer(); let text;
  try{ text = new TextDecoder('utf-8', {fatal: true}).decode(buf); }catch(e){ text = new TextDecoder('euc-kr').decode(buf); }
  text = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  return {title, html: text.split('\n').map(l => l.trim() ? '<div>' + escapeHtml(l) + '</div>' : '<div><br></div>').join('')};
}
async function importFiles(fs, from){
  setSave('saving', '불러오는 중…');
  const books = [], bad = [], many = fs.length > 1; let n = 0;
  for(const f of fs){
    try{
      if(/\.json$/i.test(f.name)){ n += await importBackup(await f.text()); continue; }
      if(window.__books && await window.__books.isBookFile(f)){ books.push(f); continue; }   // 전자책·PDF는 글을 뽑아 원고로 연다(books.js)
      const {title, html} = await readImport(f);
      await newMs(title, html); n++;
    }catch(e){ bad.push(f.name + ': ' + importErr(e)); }
  }
  if(books.length){   // 한 파일이면 알림(「한글 파일로 저장」·PDF 안내)은 epubsToMs가 띄우고, 여러 파일이면 아래에서 한 번에 알린다
    const q = many ? {bad: []} : null;
    n += (await window.__books.epubsToMs(books, from || 'device', q)) || 0;
    if(q) bad.push(...q.bad);
  }
  if(!many){
    if(bad.length) setSave('error', bad[0].replace(/^[^:]*: /, ''));
    else setSave('saved', /\.json$/i.test(fs[0].name) ? '원고 ' + n + '편을 불러왔습니다' : n ? fs[0].name + ' 불러옴' : '');
    return n;
  }
  setSave(n ? 'saved' : 'error', n ? '원고 ' + n + '편을 불러왔습니다' : '불러온 원고가 없습니다');
  if(bad.length) toast('읽지 못한 파일 ' + bad.length + '개 — ' + bad[0], 10000);
  return n;
}
async function importBackup(text){
  const data = JSON.parse(text);
  const items = Array.isArray(data) ? data : data && Array.isArray(data.manuscripts) ? data.manuscripts : null;
  if(!items) throw new Error('backup');
  let n = 0;
  await flush();
  if(cur){  // 아무것도 쓰지 않은 처음 원고는 치운다
    const r = await DB.get(cur.id);
    if(r && !r.fileId && isBlank(r) && !paper.innerText.trim()){ await DB.del(cur.id); cur = null; }
  }
  for(const m of items){
    if(!m || typeof m.html !== 'string') continue;
    const id = newId() + n;
    await DB.put({id, title: m.title || '제목 없는 원고', html: m.html, chars: m.chars || 0, updatedAt: m.updatedAt || Date.now(), lt: m.lt || null, dirty: true, fileId: null, rev: null});
    n++;
  }
  await refreshList();
  const first = list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  if(first && (!cur || n)){ cur = null; await openMs(first.id); }
  else if(!first) await newMs();
  Drive.soon(500);
  return n;
}

/* ---------- 내보내기 ---------- */
const fileBase = () => titleVal().replace(/[\\/:*?"<>|]/g, '').slice(0, 80) || '원고';
/* PC(크롬·엣지)에서는 '다른 이름으로 저장' 창을 띄우고, 그 밖에는 일반 내려받기 */
async function download(name, blob){
  if(window.showSaveFilePicker && !narrow()){
    try{
      const ext = name.slice(name.lastIndexOf('.'));
      const h = await window.showSaveFilePicker({suggestedName: name, types: [{description: ext.slice(1).toUpperCase() + ' 파일', accept: {[blob.type || 'application/octet-stream']: [ext]}}]});
      const w = await h.createWritable(); await w.write(blob); await w.close();
      return true;
    }catch(e){ if(e && e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
const saved = (ok, msg) => setSave('saved', ok ? msg : '저장을 취소했습니다');
const xmlEsc = s => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function docxBlob(paras, o){
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const sz = Math.round(o.px * 1.5), line = Math.round(Math.max(1, o.lh / 1.3) * 240), ind = sz * 10;
  const body = paras.map(p => {
    const ppr = p.chap
      ? '<w:pPr><w:keepNext/><w:jc w:val="left"/><w:spacing w:before="480" w:after="240" w:line="' + line + '" w:lineRule="auto"/></w:pPr>'
      : '<w:pPr><w:jc w:val="both"/><w:spacing w:after="0" w:line="' + line + '" w:lineRule="auto"/>' + (o.indent ? '<w:ind w:firstLine="' + ind + '" w:firstLineChars="100"/>' : '') + '</w:pPr>';
    const runs = p.runs.map(r => {
      const rpr = (r.b || p.chap ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '') + ((p.chap ? 1.2 : 1) * (r.r || 1) !== 1 ? '<w:sz w:val="' + Math.round(sz * (p.chap ? 1.2 : 1) * (r.r || 1)) + '"/>' : '');
      return '<w:r>' + (rpr ? '<w:rPr>' + rpr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + xmlEsc(r.t) + '</w:t></w:r>';
    }).join('');
    return '<w:p>' + ppr + runs + '</w:p>';
  }).join('');
  const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="' + W + '"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const fa = xmlEsc(o.font), fk = xmlEsc(o.fontKo);
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="' + W + '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="' + fa + '" w:hAnsi="' + fa + '" w:eastAsia="' + fk + '" w:cs="' + fa + '"/>' + (o.ls ? '<w:spacing w:val="' + Math.round(o.px * 0.75 * 20 * o.ls / 100) + '"/>' : '') + '<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:jc w:val="both"/><w:spacing w:after="0" w:line="' + line + '" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>';
  const R = 'http://schemas.openxmlformats.org/package/2006/relationships', OR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="' + R + '"><Relationship Id="rId1" Type="' + OR + 'officeDocument" Target="word/document.xml"/></Relationships>';
  const drels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="' + R + '"><Relationship Id="rId1" Type="' + OR + 'styles" Target="styles.xml"/></Relationships>';
  const enc = new TextEncoder();
  return Hangul.zip([
    {name: '[Content_Types].xml', data: enc.encode(ct)}, {name: '_rels/.rels', data: enc.encode(rels)},
    {name: 'word/document.xml', data: enc.encode(doc)}, {name: 'word/styles.xml', data: enc.encode(styles)},
    {name: 'word/_rels/document.xml.rels', data: enc.encode(drels)}
  ]);
}
const curFont = () => $('#font').selectedOptions[0];
const hwpxBlob = () => Hangul.writeHwpx(paragraphs(paper), {font: curFont().dataset.wk, pt: Math.round(prefs.fs * 0.75 * 2) / 2, lh: prefs.lh, indent: prefs.indent, ls: prefs.ls, wrap: prefs.wrap, title: titleVal()}, HWPX_T);

/* ---------- 아이콘 메뉴 (서식·불러오기·저장) ---------- */
/* 메뉴·창에 들어가면 본문 커서를 거둔다 (작가 제보 2026-12-02 「본문에 커서가 있는 상태에서 메뉴로 들어가면 커서가 그대로 있어」).
   도구 단추는 본문의 고른 부분을 지키려고 누를 때 포커스를 가져가지 않으므로(#tools mousedown), 메뉴·시트·서랍을 열 때 여기서 직접 뺀다.
   그래야 깜빡이는 커서와 휴대폰 자판이 사라지고, 메뉴가 열린 채 친 글자가 뒤의 본문에 들어가지 않는다.
   고른 부분은 문서에 그대로 남으므로(서식의 '고른 부분' 크기, build의 고른 부분) 그대로 쓰고, Esc로 닫으면 커서를 그 자리로 돌려준다 */
let parked = null, leftEd = null;
const isEditor = el => !!el && (el === paper || paper.contains(el) || el.id === 'title');
const isTyping = el => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
function caretSpot(el){
  if(el.id === 'title') return {el, s: el.selectionStart, e: el.selectionEnd, at: Date.now()};
  const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0) : null;
  return {el: paper, r: r && paper.contains(r.commonAncestorContainer) ? r.cloneRange() : null, at: Date.now()};
}
/* 단추에 따라(아래 표시줄의 글 종류, 원고 목록의 단추) 누르는 순간 브라우저가 먼저 본문에서 포커스를 빼므로, 방금 빠진 자리도 받아 둔다 */
document.addEventListener('focusout', e => { if(isEditor(e.target)) leftEd = caretSpot(e.target); });
document.addEventListener('focusin', e => { if(isEditor(e.target)) parked = leftEd = null; });   // 작가가 스스로 본문·제목으로 돌아오면 맡아 둔 자리는 버린다
function parkCaret(){
  const ae = document.activeElement;
  if(isEditor(ae)){ parked = caretSpot(ae); ae.blur(); }
  else if(!parked && leftEd && Date.now() - leftEd.at < 1000) parked = leftEd;
  leftEd = null;
}
const overlayOpen = () => !!(openPop || app.classList.contains('drawer') || !newDlg.hidden || document.querySelector('.sheet:not([hidden])'));
/* Esc로 닫을 때만 부른다(누르거나 「닫기」로 닫을 때는 휴대폰 자판이 다시 올라오지 않게 그대로 둔다).
   from: 방금 닫은 메뉴·창. 아직 다른 메뉴·창(서랍 위의 새 원고 창 등)이 열려 있으면 마지막 것을 닫을 때까지 기다리고,
   그사이 작가가 다른 입력 칸으로 옮겨 갔으면 건드리지 않는다 */
function unparkCaret(from){
  const p = parked;
  if(!p) return;
  if(overlayOpen()) return;
  parked = null;
  if(!p.el.isConnected || p.el.closest('[hidden]')) return;
  const ae = document.activeElement;
  if(isTyping(ae) && !(from && from.contains(ae))) return;
  let r = p.r;
  if(from && from.id === 'fmtPop' && fsRange){   // 고른 부분 크기를 바꾸면 글이 span으로 감싸이므로, 서식 메뉴가 따라간 범위로
    const fr = fsSpans ? fsRangeOf(fsSpans) : fsRange;
    if(fr && paper.contains(fr.startContainer) && paper.contains(fr.endContainer)) r = fr;
  }
  if(p.el === paper){
    if(!r || !paper.contains(r.startContainer) || !paper.contains(r.endContainer)) return;   // 그사이 원고가 바뀌었으면(다른 원고·불러오기) 엉뚱한 자리로 보내지 않는다
    paper.focus({preventScroll: true});
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  } else { p.el.focus({preventScroll: true}); try{ p.el.setSelectionRange(p.s, p.e); }catch(e){} }
}

let openPop = null;
function closePops(){
  if(!openPop) return;
  openPop.hidden = true; $('#popScrim').hidden = true;
  const b = document.querySelector('[data-pop="' + openPop.id + '"]'); if(b) b.setAttribute('aria-expanded', 'false');
  openPop = null;
}
/* 메뉴는 화면 가운데에. 불러오기·저장은 아래 칸이 펼쳐진 높이로 자리를 잡아, 펼치고 접을 때 누른 단추가 움직이지 않게 한다 */
function placePop(pop){
  let h = pop.offsetHeight;
  const st = pop.querySelectorAll('.step2');
  if(st.length && ![...st].some(x => !x.hidden)){ st[0].hidden = false; h = pop.offsetHeight; st[0].hidden = true; }
  pop.style.top = Math.round(Math.max(12, (innerHeight - h) / 2)) + 'px';
}
document.querySelectorAll('.pop').forEach(p => {
  const x = document.createElement('button'); x.type = 'button'; x.className = 'pop-x'; x.textContent = '✕'; x.setAttribute('aria-label', '닫기'); x.onclick = () => closePops(); p.appendChild(x);
});
function togglePop(btn){
  const pop = document.getElementById(btn.dataset.pop);
  if(openPop === pop){ closePops(); return; }
  closePops();
  parkCaret();
  $('#popScrim').hidden = false; pop.hidden = false; openPop = pop; btn.setAttribute('aria-expanded', 'true');
  placePop(pop);
}
document.querySelectorAll('[data-pop]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); togglePop(b); }));
document.addEventListener('click', e => { if(openPop && !e.target.closest('.pop')) closePops(); });
document.querySelectorAll('.pop.menu').forEach(m => m.addEventListener('click', e => { if(e.target.closest('.mi')) setTimeout(closePops, 0); }));
/* 창 폭이 바뀌면(화면 돌림·창 크기) 닫고, 높이만 바뀌면(커서를 거두어 휴대폰 자판이 내려갈 때 등) 열린 메뉴를 제자리에 다시 붙인다 */
let popW = innerWidth;
const popResize = () => {
  if(innerWidth !== popW){ popW = innerWidth; closePops(); return; }
  if(openPop) placePop(openPop);
};
window.addEventListener('resize', popResize);
if(window.visualViewport) visualViewport.addEventListener('resize', popResize);
const closeMenu = closePops;
/* 불러오기·저장 메뉴: 어디(이 기기·드라이브)를 고르면 그 아래에 다음 아이콘이 나온다. 메뉴를 열 때마다 처음부터 */
function setPlace(pop, place){
  pop.querySelectorAll('[data-place]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.place === place)));
  pop.querySelectorAll('.step2').forEach(x => { x.hidden = x.dataset.for !== place; });
}
for(const [btn, id] of [['#openBtn', 'openPop'], ['#exportBtn', 'exportMenu']]){
  const pop = document.getElementById(id);
  pop.querySelectorAll('[data-place]').forEach(b => b.addEventListener('click', () => {
    if(id === 'exportMenu' && b.dataset.place === 'drive' && b.getAttribute('aria-pressed') !== 'true' && !driveReady()) return;
    setPlace(pop, b.getAttribute('aria-pressed') === 'true' ? '' : b.dataset.place);   // 다시 누르면 접힌다
  }));
  $(btn).addEventListener('click', () => setPlace(pop, pop.querySelector('[data-place="drive"]').hidden ? 'device' : ''));   // 드라이브 설정이 없으면 고를 것이 없으니 바로 다음
}

/* ---------- 글자 크기: 슬라이더 하나 ----------
   글을 고른 채 서식을 열면 고른 부분만, 아니면 원고 전체(이 기기 설정)를 바꾼다.
   고른 부분은 <span class="fs" data-r="기준 대비 비율">로 감싸므로 전체 크기를 바꾸면 함께 따라간다. */
var fsTarget = 'all';
let fsLastSel = null, fsRange = null, fsSpans = null, fsSnap = null;
function fsLiveRange(){
  const sel = getSelection();
  if(sel.rangeCount){ const r = sel.getRangeAt(0); if(!r.collapsed && paper.contains(r.commonAncestorContainer)) return r.cloneRange(); }
  return null;
}
document.addEventListener('selectionchange', () => {
  const sel = getSelection(); if(!sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  if(!paper.contains(r.commonAncestorContainer)) return;
  fsLastSel = r.collapsed ? null : r.cloneRange();
});
/* 휴대폰·태블릿에서는 버튼을 누르는 순간 선택이 풀리므로, 손가락이 닿는 때의 선택을 잡아 둔다 */
['pointerdown', 'touchstart', 'mousedown'].forEach(ev => $('#fmtBtn').addEventListener(ev, () => { const r = fsLiveRange() || fsLastSel; if(r) fsSnap = r.cloneRange(); }, {capture: true, passive: true}));
function fsRatioOf(el){
  for(let n = el; n && n !== paper; n = n.parentNode) if(n.classList && n.classList.contains('fs')) return Number(n.dataset.r) || 1;
  return 1;
}
function fsWrap(range){
  const nodes = [], w = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT); let n;
  while((n = w.nextNode())) if(n.nodeValue && range.intersectsNode(n)) nodes.push(n);
  const spans = [];
  for(let t of nodes){
    const s = t === range.startContainer ? range.startOffset : 0;
    const e = t === range.endContainer ? range.endOffset : t.nodeValue.length;
    if(e <= s) continue;
    if(e < t.nodeValue.length) t.splitText(e);
    if(s > 0) t = t.splitText(s);
    const sp = document.createElement('span'); sp.className = 'fs';
    t.parentNode.insertBefore(sp, t); sp.appendChild(t); spans.push(sp);
  }
  return spans;
}
function fsSet(spans, ratio){
  for(const sp of spans){
    const pr = fsRatioOf(sp.parentNode);
    sp.dataset.r = String(ratio);
    sp.style.fontSize = (Math.round(ratio / pr * 1000) / 1000) + 'em';
  }
}
function fsRangeOf(spans){
  const live = spans.filter(sp => sp.isConnected && sp.firstChild);
  if(!live.length) return null;
  const a = live[0].firstChild, z = live[live.length - 1].lastChild, r = document.createRange();
  r.setStart(a, 0); r.setEnd(z, z.nodeType === 3 ? z.nodeValue.length : z.childNodes.length);
  return r;
}
function fsCleanup(){
  paper.querySelectorAll('span.fs').forEach(sp => {
    if(!sp.textContent || Math.abs((Number(sp.dataset.r) || 1) - fsRatioOf(sp.parentNode)) < 0.001) sp.replaceWith(...sp.childNodes);
  });
}
function fsReset(range){
  const sc = range.startContainer, so = range.startOffset, ec = range.endContainer, eo = range.endOffset;
  const mk = () => { const r = document.createRange(); r.setStart(sc, so); r.setEnd(ec, eo); return r; };
  paper.querySelectorAll('span.fs').forEach(sp => {
    if(!sp.isConnected) return;
    const tw = document.createTreeWalker(sp, NodeFilter.SHOW_TEXT), first = tw.nextNode(); if(!first) return;
    let last = first, t; while((t = tw.nextNode())) last = t;
    let cur; try{ cur = mk(); }catch(e){ return; }
    if(cur.comparePoint(first, 0) === 0 && cur.comparePoint(last, last.nodeValue.length) === 0) sp.replaceWith(...sp.childNodes);
  });
  let nr; try{ nr = mk(); }catch(e){ fsCleanup(); return null; }
  const spans = fsWrap(nr); fsSet(spans, 1);
  const after = fsRangeOf(spans); fsCleanup();
  return after;
}
function fsSelPx(){
  const c = fsRange.startContainer, el = c.nodeType === 3 ? c.parentNode : c;
  return Math.round(prefs.fs * fsRatioOf(el));
}
function setFsTarget(t){
  if(t === 'sel' && !fsRange) t = 'all';
  fsTarget = t;
  $('#fsTSel').classList.toggle('on', t === 'sel'); $('#fsTAll').classList.toggle('on', t === 'all');
  $('#selSizeReset').hidden = t !== 'sel';
  const sl = $('#fsize');
  if(t === 'sel'){ sl.min = 10; sl.max = 48; const px = fsSelPx(); sl.value = px; $('#fsVal').textContent = px; }
  else { sl.min = 11; sl.max = 30; sl.value = prefs.fs; $('#fsVal').textContent = prefs.fs; }
  syncSteps();
}
function fsInit(){
  fsRange = fsLiveRange() || (fsSnap && fsSnap.cloneRange()) || null; fsSnap = null; fsSpans = null;
  const n = fsRange ? fsRange.toString().replace(/\s/g, '').length : 0;
  if(!n) fsRange = null;
  $('#fsTargetRow').hidden = !n; $('#fsNote').hidden = !!n;
  $('#fsSelN').textContent = n ? ' ' + n.toLocaleString() + '자' : '';
  setFsTarget(n ? 'sel' : 'all');
}
$('#fmtBtn').addEventListener('click', () => { if(!$('#fmtPop').hidden) fsInit(); else { fsTarget = 'all'; fsRange = null; fsSpans = null; } });
$('#fsTSel').onclick = () => setFsTarget('sel');
$('#fsTAll').onclick = () => { if(fsSpans){ const r = fsRangeOf(fsSpans); fsCleanup(); fsRange = r || fsRange; fsSpans = null; onEdit(); } setFsTarget('all'); };
$('#fsize').addEventListener('change', () => {
  if(fsTarget !== 'sel' || !fsSpans) return;
  const r = fsRangeOf(fsSpans); fsCleanup(); fsRange = r || fsRange; fsSpans = null;
  onEdit();
});
$('#selSizeReset').onclick = () => {
  if(!fsRange) return;
  if(fsSpans){ const r0 = fsRangeOf(fsSpans); fsCleanup(); fsRange = r0 || fsRange; fsSpans = null; }
  fsRange = fsReset(fsRange) || fsRange; fsSpans = null;
  $('#fsize').value = prefs.fs; $('#fsVal').textContent = prefs.fs;
  onEdit();
};


/* 글만 있는 TXT에서도 장이 구분되게, 장 제목(서식)의 위는 두 줄·아래는 한 줄 띄운다. 이미 띄어 있으면 그대로 */
function txtLines(paras){
  const out = [], blank = n => { let k = 0; while(k < out.length && !out[out.length - 1 - k].trim()) k++; if(out.length) for(; k < n; k++) out.push(''); };
  paras.forEach((p, i) => {
    const t = p.runs.map(r => r.t).join(''), was = i && paras[i - 1].chap;
    if(p.chap && t.trim()) blank(was ? 1 : 2); else if(was && t.trim()) blank(1);
    out.push(t);
  });
  return out;
}
/* 형식마다 {name, blob, mime}을 만든다. 이 기기 저장과 드라이브 저장이 같은 것을 쓴다 (전자책·PDF는 books.js) */
const makers = {
  hwpx: async () => ({name: fileBase() + '.hwpx', blob: new Blob([await hwpxBlob()], {type: 'application/hwp+zip'})}),
  docx: async () => ({name: fileBase() + '.docx', blob: new Blob([await docxBlob(paragraphs(paper), {px: prefs.fs, lh: prefs.lh, indent: prefs.indent, ls: prefs.ls, font: curFont().dataset.w, fontKo: curFont().dataset.wk})], {type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})}),
  txt: async () => ({name: fileBase() + '.txt', blob: new Blob(['\uFEFF' + txtLines(paragraphs(paper)).join('\r\n')], {type: 'text/plain'})})
};
const KIND_LABEL = {hwpx: '한글 파일', docx: '워드 파일', txt: '텍스트', epub: '전자책', pdf: 'PDF'};
async function saveTo(dest, kind, out){
  if(dest === 'drive'){
    setSave('saving', '드라이브에 ' + KIND_LABEL[kind] + ' 올리는 중…');
    try{
      const res = await Drive.saveFile(cur.id, kind, out.name, out.blob);
      setSave('saved', '드라이브에 저장함 · ' + out.name);
      if(res && res.webViewLink) notice('드라이브 \'LWRITE\' 폴더에 「' + out.name + '」을(를) 저장했습니다.', '드라이브에서 열기', () => window.open(res.webViewLink, '_blank', 'noopener'));
      return true;
    }catch(e){ setSave('error', Drive.errorText(e)); return false; }
  }
  const ok = await download(out.name, out.blob);
  saved(ok, KIND_LABEL[kind] + '로 저장함 · ' + out.name);
  return ok;
}
function driveReady(){
  if(Drive.enabled()) return true;
  setSave('error', '구글 드라이브에 연결되어 있지 않습니다. 메뉴의 구름 단추로 먼저 연결해 주세요');
  toast('구글 드라이브에 연결되어 있지 않습니다. 메뉴(저장 단추 옆)의 구름 단추로 먼저 연결해 주세요', 7000);
  return false;
}
for(const kind of ['hwpx', 'docx', 'txt']){
  $('#ex' + kind[0].toUpperCase() + kind.slice(1)).onclick = async () => { closeMenu(); await flush(); await saveTo('device', kind, await makers[kind]()); };
  $('#dv' + kind[0].toUpperCase() + kind.slice(1)).onclick = async () => { closeMenu(); if(!driveReady()) return; await flush(); await saveTo('drive', kind, await makers[kind]()); };
}
$('#exBackup').onclick = async () => {
  closeMenu(); await flush();
  const all = (await DB.all()).filter(r => !r.deleted && !r.trashed).map(r => ({title: r.title, html: r.html, chars: r.chars, updatedAt: r.updatedAt, lt: r.lt || null}));
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  saved(await download('원고백업_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.json', new Blob([JSON.stringify({app: 'wongo', v: 1, manuscripts: all})], {type: 'application/json'})), '원고 ' + all.length + '편을 백업했습니다');
};
/* ---------- 구글 드라이브 ---------- */
const Drive = (() => {
  const CID = ((window.WONGO_CONFIG || {}).googleClientId || '').trim();
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const ROOT = 'LWRITE', OLD_ROOTS = ['MYWONGO', '원고 편집기'], DATA = '동기화 자료 (지우지 마세요)';
  const LEFT = 'LWRITE로 옮긴 뒤 남은 폴더 (지워도 됨)';
  const LIB = '서재 (지우지 마세요)';
  const MATS = '스토밍 자료 (지우지 마세요)';   // 스토밍에 붙인 글·그림 자료(lightning.js)   // 읽기 모드 문서·번역 책(library.js)
  let token = null, exp = 0, folders = null, running = false, again = false, soonT = null, lastSync = 0, st = 'idle';
  let wanted = !!lsGet('drive-on', false);
  const saved = lsGet('token', null);
  if(saved && saved.exp > Date.now()){ token = saved.token; exp = saved.exp; }
  const tokenOk = () => !!token && exp > Date.now();

  let gisP = null;
  function loadGis(){
    if(window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if(gisP) return gisP;
    gisP = new Promise((ok, bad) => {
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => ok(); s.onerror = () => { s.remove(); gisP = null; bad({code: 'network'}); };
      document.head.appendChild(s);
    });
    return gisP;
  }
  /* 로그인 부품(구글 gsi)을 앱을 연 직후 미리 받아 둔다. 처음 누를 때 받느라 늦어져 로그인 창이 실패하던 것을 막는다 */
  if(CID) setTimeout(() => { if(navigator.onLine !== false) loadGis().catch(() => {}); }, 1200);
  async function requestToken(scope){
    scope = scope || SCOPE;
    /* 이미 받아 둔 상태면 기다리지 않고 바로 로그인 창을 연다(누른 직후여야 팝업이 막히지 않고 설치 앱에서도 열린다) */
    if(!(window.google && google.accounts && google.accounts.oauth2)) await loadGis();
    return new Promise((ok, bad) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: CID, scope, prompt: '',
        callback: resp => {
          if(resp && resp.access_token && google.accounts.oauth2.hasGrantedAllScopes(resp, scope)){
            const t = resp.access_token, e = Date.now() + (Number(resp.expires_in || 3600) - 120) * 1000;
            if(scope === SCOPE){ token = t; exp = e; lsSet('token', {token, exp}); }
            ok({token: t, exp: e});
          } else bad({code: 'denied'});
        },
        error_callback: e => bad({code: e && e.type === 'popup_failed_to_open' ? 'popup' : 'denied'})
      });
      client.requestAccessToken();
    });
  }
  async function api(path, opt){
    opt = opt || {};
    if(!tokenOk()) throw {code: 'auth'};
    let r;
    try{ r = await fetch('https://www.googleapis.com' + path, Object.assign({}, opt, {headers: Object.assign({Authorization: 'Bearer ' + token}, opt.headers || {})})); }
    catch(e){ throw {code: 'network'}; }
    if(r.status === 401){ token = null; exp = 0; lsDel('token'); throw {code: 'auth'}; }
    if(r.status === 404) throw {code: 'notfound'};
    if(!r.ok){ let t = ''; try{ t = await r.text(); }catch(e){} throw {code: 'http', status: r.status, text: t.slice(0, 300)}; }
    if(r.status === 204) return null;
    const txt = await r.text();
    try{ return JSON.parse(txt); }catch(e){ return txt; }
  }
  const enc = encodeURIComponent;
  async function find(q, fields){
    let out = [], page = '';
    do{
      const res = await api('/drive/v3/files?q=' + enc(q) + '&fields=' + enc('nextPageToken,files(' + fields + ')') + '&pageSize=1000&spaces=drive' + (page ? '&pageToken=' + enc(page) : ''));
      out = out.concat(res.files || []); page = res.nextPageToken || '';
    } while(page);
    return out;
  }
  async function folder(name, parent){
    const q = "mimeType='application/vnd.google-apps.folder' and name='" + name.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and trashed=false" + (parent ? " and '" + parent + "' in parents" : '');
    const f = await find(q, 'id');
    if(f.length) return f[0].id;
    const body = {name, mimeType: 'application/vnd.google-apps.folder'}; if(parent) body.parents = [parent];
    return (await api('/drive/v3/files?fields=id', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})).id;
  }
  /* 최상위 폴더: 지금 이름은 LWRITE (2026-11-13까지 MYWONGO, 그 전엔 '원고 편집기').
     LWRITE가 없으면 옛 폴더의 이름만 바꿔 그대로 이어 쓴다(원고·한글 파일·하위 폴더가 함께 간다).
     LWRITE가 있는데 옛 이름 폴더도 있으면(아직 옛 판인 기기가 새로 만든 것) 그 안의 것을 LWRITE로 옮겨 합친다 */
  const qFolder = (n, parent) => "mimeType='application/vnd.google-apps.folder' and name='" + n.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and trashed=false" + (parent ? " and '" + parent + "' in parents" : '');
  const patch = (id, body, extra) => api('/drive/v3/files/' + id + '?fields=id' + (extra || ''), {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  async function rootFolder(){
    const now = await find(qFolder(ROOT), 'id,createdTime');
    const olds = [];
    for(const n of OLD_ROOTS) olds.push(...(await find(qFolder(n), 'id,name')));
    if(!now.length && !olds.length) return folder(ROOT, null);
    let root;
    if(now.length) root = now[0].id;
    else { root = olds.shift().id; await patch(root, {name: ROOT}); }
    for(const o of olds){ try{ await mergeInto(o.id, root); }catch(e){ if(e && e.code !== 'notfound') throw e; } }
    return root;
  }
  async function mergeInto(oldRoot, root){
    const kids = await find("'" + oldRoot + "' in parents and trashed=false", 'id,name,mimeType');
    for(const k of kids){
      if(k.mimeType === 'application/vnd.google-apps.folder' && k.name === DATA){
        const dst = await folder(DATA, root);
        const have = new Map();
        for(const f of await find("'" + dst + "' in parents and trashed=false and appProperties has { key='kind' and value='ms' }", 'id,modifiedTime,appProperties')) have.set(f.appProperties.wpId, f);
        for(const f of await find("'" + k.id + "' in parents and trashed=false", 'id,modifiedTime,appProperties')){
          const id = f.appProperties && f.appProperties.wpId, h = id && have.get(id);
          if(h){
            // 같은 원고가 양쪽에: 더 나중에 고친 쪽만 남긴다
            if(new Date(f.modifiedTime) > new Date(h.modifiedTime)){ await patch(h.id, {trashed: true}); await patch(f.id, {}, '&addParents=' + dst + '&removeParents=' + k.id); have.set(id, f); }
            else await patch(f.id, {trashed: true});
          } else await patch(f.id, {}, '&addParents=' + dst + '&removeParents=' + k.id);
        }
      } else await patch(k.id, {}, '&addParents=' + root + '&removeParents=' + oldRoot);
    }
    // 이 앱이 볼 수 없는 파일(claude.ai 커넥터가 만든 것 등)이 남아 있을 수 있어 지우지 않고 이름만 바꿔 둔다
    await patch(oldRoot, {name: LEFT});
  }
  async function ensureFolders(){
    if(folders) return folders;
    const root = await rootFolder(), data = await folder(DATA, root);
    return (folders = {root, data});
  }
  function upload(fileId, meta, body, mime){
    const b = 'wongo' + Math.random().toString(36).slice(2);
    const payload = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + b + '\r\nContent-Type: ' + mime + '\r\n\r\n', body, '\r\n--' + b + '--\r\n']);
    return api('/upload/drive/v3/files' + (fileId ? '/' + fileId : '') + '?uploadType=multipart&fields=id,version,webViewLink', {method: fileId ? 'PATCH' : 'POST', headers: {'Content-Type': 'multipart/related; boundary=' + b}, body: payload});
  }
  const safeName = t => (t || '제목 없는 원고').replace(/[\\/]/g, ' ').slice(0, 120);
  /* 서재(library.js)용: 폴더, 파일 내용 받기, 큰 파일 올리기(5MB 넘으면 이어 올리기) */
  async function ensureLib(){ const f = await ensureFolders(); if(!f.lib) f.lib = await folder(LIB, f.root); return f.lib; }
  async function ensureMats(){ const f = await ensureFolders(); if(!f.mats) f.mats = await folder(MATS, f.root); return f.mats; }
  async function media(id){
    if(!tokenOk()) throw {code: 'auth'};
    let r;
    try{ r = await fetch('https://www.googleapis.com/drive/v3/files/' + id + '?alt=media', {headers: {Authorization: 'Bearer ' + token}}); }catch(e){ throw {code: 'network'}; }
    if(r.status === 401){ token = null; exp = 0; lsDel('token'); throw {code: 'auth'}; }
    if(r.status === 404) throw {code: 'notfound'};
    if(!r.ok) throw {code: 'http', status: r.status};
    return r.blob();
  }
  async function uploadBig(fileId, meta, blob, mime){
    if(blob.size <= 4.5 * 1048576) return upload(fileId, meta, blob, mime);
    if(!tokenOk()) throw {code: 'auth'};
    let r;
    try{ r = await fetch('https://www.googleapis.com/upload/drive/v3/files' + (fileId ? '/' + fileId : '') + '?uploadType=resumable&fields=id,version', {method: fileId ? 'PATCH' : 'POST', headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size)}, body: JSON.stringify(meta)}); }
    catch(e){ throw {code: 'network'}; }
    if(r.status === 401){ token = null; exp = 0; lsDel('token'); throw {code: 'auth'}; }
    if(r.status === 404) throw {code: 'notfound'};
    const loc = r.ok && r.headers.get('Location');
    if(!loc) throw {code: 'http', status: r.status};
    let r2;
    try{ r2 = await fetch(loc, {method: 'PUT', headers: {'Content-Type': mime}, body: blob}); }catch(e){ throw {code: 'network'}; }
    if(!r2.ok) throw {code: 'http', status: r2.status};
    return r2.json();
  }

  async function sync(){
    if(resetting) return;
    if(!CID || !wanted) return render();
    if(running){ again = true; return; }
    if(navigator.onLine === false){ st = 'offline'; return render(); }
    if(!tokenOk()){ st = 'expired'; return render(); }
    running = true; st = 'syncing'; render();
    const ch = {updated: new Set(), removed: new Set(), added: new Set(), conflicts: []};
    try{
      await flush();
      const {data} = await ensureFolders();
      const files = await find("'" + data + "' in parents and trashed=false and appProperties has { key='kind' and value='ms' }", 'id,version,appProperties');
      const remote = new Map();
      for(const f of files){ const id = f.appProperties && f.appProperties.wpId; if(id && !remote.has(id)) remote.set(id, f); }
      const locals = await DB.all();
      // 1. 이 기기에서 지운 원고 → 드라이브 휴지통으로
      for(const l of locals.filter(x => x.deleted)){
        if(l.fileId){ try{ await api('/drive/v3/files/' + l.fileId + '?fields=id', {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({trashed: true})}); }catch(e){ if(e.code !== 'notfound') throw e; } }
        await DB.del(l.id); remote.delete(l.id);
      }
      // 2. 드라이브에서 바뀐 원고 → 이 기기로
      const known = new Map(locals.map(x => [x.id, x]));
      for(const [id, f] of remote){
        const l = known.get(id);
        if(l && (l.deleted || l.rev === f.version)) continue;
        const raw = await api('/drive/v3/files/' + f.id + '?alt=media');
        const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
        let outcome = null;
        await DB.update(id, r => {
          if(!r){ outcome = 'added'; return {id, title: d.title || '', html: d.html || '', chars: d.chars || 0, updatedAt: d.updatedAt || Date.now(), trashed: !!d.trashed, trashedAt: d.trashedAt || null, lt: d.lt || null, dirty: false, fileId: f.id, rev: f.version}; }
          if(r.deleted) return undefined;
          if(!r.dirty){
            // 드라이브가 버전만 몰래 올렸거나(미리보기·색인 — 올리고 한참 뒤에 생김) 라이트닝 자료만 바뀐 것이면 본문은 그대로 둔다.
            // 전에는 이때도 본문을 통째로 다시 그려, 한참 쉬었다 다시 치면 커서가 맨 위로 가 있었다(작가 제보 2026-12-04)
            const same = (r.html || '') === (d.html || '') && (r.title || '') === (d.title || '') && !!r.trashed === !!d.trashed;
            outcome = same ? (JSON.stringify(r.lt || null) === JSON.stringify(d.lt || null) ? null : 'lt') : 'updated';
            return Object.assign({}, r, {title: d.title, html: d.html, chars: d.chars, updatedAt: same ? Math.max(r.updatedAt || 0, d.updatedAt || 0) : d.updatedAt, trashed: !!d.trashed, trashedAt: d.trashedAt || null, lt: d.lt || null, dirty: false, fileId: f.id, rev: f.version});
          }
          if(r.html === d.html && r.title === d.title && !!r.trashed === !!d.trashed){ const lt = mergeLt(r.lt, d.lt); return Object.assign({}, r, {lt, dirty: JSON.stringify(lt) !== JSON.stringify(d.lt || null), fileId: f.id, rev: f.version}); }
          // 드라이브가 파일 버전을 몰래 올리는 일이 있어(미리보기·색인), 버전만 다르다고 남의 변경으로 보지 않는다.
          // 드라이브의 내용이 바로 이 기기가 올린 것이면 충돌이 아니다
          if(r.synced && d.updatedAt === r.synced) return Object.assign({}, r, {fileId: f.id, rev: f.version});
          outcome = 'conflict'; return Object.assign({}, r, {fileId: f.id, rev: f.version});
        });
        if(outcome === 'added') ch.added.add(id);
        else if(outcome === 'updated') ch.updated.add(id);
        else if(outcome === 'conflict'){
          const cid = newId();
          await DB.put({id: cid, title: (d.title || '제목 없는 원고') + ' (다른 기기 사본)', html: d.html || '', chars: d.chars || 0, updatedAt: d.updatedAt || Date.now(), dirty: true, fileId: null, rev: null});
          ch.added.add(cid); ch.conflicts.push(d.title || '제목 없는 원고');
        }
      }
      // 3. 다른 기기에서 지운 원고
      for(const l of await DB.all()){
        if(l.deleted || !l.fileId || remote.has(l.id)) continue;
        let gone = false;
        await DB.update(l.id, r => { if(!r || r.deleted) return undefined; if(!r.dirty){ gone = true; return null; } return Object.assign({}, r, {fileId: null, rev: null}); });
        if(gone) ch.removed.add(l.id);
      }
      // 4. 이 기기의 변경 → 드라이브로
      for(const l of await DB.all()){
        if(l.deleted || !l.dirty) continue;
        if(!l.fileId && isBlank(l)) continue;  // 아무것도 쓰지 않은 새 원고는 올리지 않음
        const body = JSON.stringify({app: 'wongo', v: 1, id: l.id, title: l.title, html: l.html, chars: l.chars, updatedAt: l.updatedAt, trashed: !!l.trashed, trashedAt: l.trashedAt || null, lt: l.lt || null});
        const create = {name: safeName(l.title).replace(/[\[\]]/g, ' ') + ' [' + l.id + '].json', parents: [data], mimeType: 'application/json', appProperties: {kind: 'ms', wpId: l.id}};
        let res;
        if(l.fileId){
          try{ res = await upload(l.fileId, {name: create.name}, body, 'application/json'); }
          catch(e){ if(e.code === 'notfound') res = await upload(null, create, body, 'application/json'); else throw e; }
        } else res = await upload(null, create, body, 'application/json');
        await DB.update(l.id, r => r ? Object.assign({}, r, {fileId: res.id, rev: res.version, synced: l.updatedAt, dirty: r.updatedAt !== l.updatedAt}) : undefined);
      }
      lastSync = Date.now(); st = 'ok';
    }catch(e){
      if(e.code === 'notfound') folders = null;
      st = e.code === 'auth' ? 'expired' : (e.code === 'network' || navigator.onLine === false) ? 'offline' : 'error';
      if(st === 'error') console.warn('동기화 실패', e);
    }finally{
      running = false;
      if(ch.added.size || ch.updated.size || ch.removed.size || ch.conflicts.length) await onRemote(ch);
      else await refreshList();
      render();
      document.dispatchEvent(new Event('wongo:synced'));   // lightning.js가 지금 원고의 라이트닝 자료를 다시 읽는다
      if(again){ again = false; soon(500); }
    }
  }
  function soon(ms){ if(!CID || !wanted) return; clearTimeout(soonT); soonT = setTimeout(sync, ms); }

  async function connect(){
    if(navigator.onLine === false){ st = 'offline'; render(); return; }
    try{
      await requestToken();
      wanted = true; lsSet('drive-on', true); folders = null;
      await sync();
    }catch(e){
      st = e.code === 'popup' ? 'popup' : e.code === 'network' ? 'offline' : 'denied'; render();
    }
  }
  function disconnect(){
    wanted = false; lsSet('drive-on', false); token = null; exp = 0; lsDel('token'); st = 'idle'; render();
  }
  /* LWRITE 폴더에 저장. 같은 원고(key)·같은 형식(kind)의 파일이 있으면 그 파일을 고쳐 쓴다 */
  async function saveFile(key, kind, name, blob){
    if(navigator.onLine === false) throw {code: 'network'};
    if(!tokenOk()) throw {code: 'auth'};
    const {root} = await ensureFolders();
    const k = String(key).slice(0, 100).replace(/'/g, '');
    const mime = blob.type || 'application/octet-stream';
    const ex = await find("'" + root + "' in parents and trashed=false and appProperties has { key='wpId' and value='" + k + "' } and appProperties has { key='kind' and value='" + kind + "' }", 'id');
    try{
      return await upload(ex.length ? ex[0].id : null, ex.length ? {name} : {name, parents: [root], mimeType: mime, appProperties: {kind, wpId: k}}, blob, mime);
    }catch(e){ if(e.code === 'notfound') folders = null; throw e; }
  }
  const saveHwpx = (id, title, blob) => saveFile(id, 'hwpx', safeName(title) + '.hwpx', new Blob([blob], {type: 'application/hwp+zip'}));
  /* 전자책 표지의 프로필 그림(books.js): LWRITE 폴더에 한 장. 사람마다 자기 드라이브라 각자 자기 그림을 쓰고, 내 기기들끼리는 같은 그림 */
  async function profileFind(){
    const {root} = await ensureFolders();
    const f = await find("'" + root + "' in parents and trashed=false and appProperties has { key='kind' and value='profile' }", 'id,version');
    return f[0] || null;
  }
  /* 오디오북(tts.js): LWRITE/오디오북/「원고 제목」 폴더에 장마다 MP3 하나. 같은 원고(wpId)·같은 장(ch)은 그 파일을 고쳐 쓰고,
     원고 제목이 바뀌었으면 새 제목 폴더로 옮긴다. 사람마다 자기 드라이브 */
  async function audioDir(title){
    const f = await ensureFolders();
    if(!f.audio) f.audio = await folder('오디오북', f.root);
    return folder(safeName(title).slice(0, 100), f.audio);
  }
  const audio = {
    ready: () => !!CID && wanted && tokenOk() && navigator.onLine !== false,
    async put(msId, ch, title, name, blob){
      if(!tokenOk()) throw {code: 'auth'};
      const dir = await audioDir(title), k = String(msId).slice(0, 100).replace(/'/g, '');
      const ex = await find("trashed=false and appProperties has { key='kind' and value='audio' } and appProperties has { key='wpId' and value='" + k + "' } and appProperties has { key='ch' and value='" + ch + "' }", 'id,parents');
      if(ex.length){
        const f = ex[0], r = await uploadBig(f.id, {name}, blob, 'audio/mpeg');
        const old = (f.parents || []).filter(x => x !== dir);
        if(old.length || !(f.parents || []).includes(dir)) await patch(f.id, {}, '&addParents=' + dir + (old.length ? '&removeParents=' + old.join(',') : ''));
        return r;
      }
      return uploadBig(null, {name, parents: [dir], mimeType: 'audio/mpeg', appProperties: {kind: 'audio', wpId: k, ch: String(ch)}}, blob, 'audio/mpeg');
    }
  };
  const profile = {
    ready: () => !!CID && wanted && tokenOk() && navigator.onLine !== false,
    get: profileFind,   // {id, version} | null
    put: blob => saveFile('cover-mark', 'profile', '표지 프로필 그림 (전자책).jpg', blob),   // {id, version}
    async del(){ const f = await profileFind(); if(f) await patch(f.id, {trashed: true}); },
    media
  };
  /* ---- 드라이브에서 파일 열기: 드라이브 전체를 읽기 전용으로 훑어 HWP·HWPX·TXT·백업(.json)을 보여 준다 ---- */
  const READ_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
  let ro = null, pickFiles = null, pickBusy = false, pickMode = 'import', pickCb = null;   // import: 원고로 불러오기, read: 읽기 모드로 보기, convert: 전자책·오디오북에 작품으로 더하기(pickCb가 받음), epub: 바로 전자책으로 변환, translate: 번역 모드, mat: 스토밍 자료(글·그림, pickCb가 받음)
  const GDOC = 'application/vnd.google-apps.document', DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const savedRo = lsGet('ro', null);
  if(savedRo && savedRo.exp > Date.now()) ro = savedRo;
  const roOk = () => !!ro && ro.exp > Date.now();
  const isImg = f => /^image\//.test(f.mimeType || '') || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name || '');
  const okExt = f => pickMode === 'mat' ? (f.mimeType === GDOC || isImg(f) || /\.(hwp|hwpx|docx|txt|md|pdf|epub)$/i.test(f.name || ''))
    : pickMode === 'read' ? (f.mimeType === GDOC || /\.(hwp|hwpx|docx|txt|pdf|epub)$/i.test(f.name || ''))
    : pickMode === 'convert' || pickMode === 'epub' ? (f.mimeType === GDOC || /\.(hwp|hwpx|docx|txt|epub|pdf)$/i.test(f.name || ''))
    : pickMode === 'translate' ? (f.mimeType === GDOC || /\.(epub|pdf|txt|docx|hwp|hwpx)$/i.test(f.name || ''))
    : (f.mimeType === GDOC || /\.(hwp|hwpx|docx|txt|epub|pdf|json)$/i.test(f.name || ''));
  const MODE_TXT = {import: ['드라이브에서 열기', 'HWP·HWPX·DOCX·TXT·EPUB·PDF·구글 문서'], read: ['드라이브에서 읽기', 'HWP·HWPX·DOCX·TXT·PDF·EPUB·구글 문서'], convert: ['드라이브에서 작품 더하기', 'HWP·HWPX·DOCX·TXT·EPUB·PDF·구글 문서'], epub: ['드라이브에서 전자책으로 변환', 'HWP·HWPX·DOCX·TXT·EPUB·PDF·구글 문서'], translate: ['드라이브에서 번역할 책', 'EPUB·PDF·TXT·DOCX·구글 문서'], mat: ['드라이브에서 자료 붙이기', '글 파일·그림']};
  const dlg = $('#drvDlg'), dlgList = $('#drvList'), dlgMsg = $('#drvMsg'), dlgQ = $('#drvQ');
  const fmtSize = n => { n = Number(n) || 0; return n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB'; };
  const fmtDay = t => { const d = new Date(t); return isNaN(d) ? '' : d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate(); };
  function drawPick(){
    const q = dlgQ.value.trim().toLowerCase();
    const rows = (pickFiles || []).filter(f => okExt(f) && (!q || f.name.toLowerCase().includes(q)));
    dlgList.innerHTML = '';
    for(const f of rows.slice(0, 200)){
      const li = document.createElement('li'), b = document.createElement('button');
      b.className = 'mi'; b.type = 'button';
      b.innerHTML = '<span class="ms-t"></span><small></small>';
      b.firstChild.textContent = f.name; b.lastChild.textContent = fmtDay(f.modifiedTime) + ' · ' + (f.mimeType === GDOC ? '구글 문서' : fmtSize(f.size));
      b.onclick = () => openPicked(f);
      li.appendChild(b); dlgList.appendChild(li);
    }
    if(pickFiles) dlgMsg.textContent = rows.length ? '' : (q ? '이름에 맞는 파일이 없습니다.' : '드라이브에서 ' + MODE_TXT[pickMode][1] + ' 파일을 찾지 못했습니다.');
  }
  async function roFetch(path){
    let r;
    try{ r = await fetch('https://www.googleapis.com' + path, {headers: {Authorization: 'Bearer ' + ro.token}}); }catch(e){ throw {code: 'network'}; }
    if(r.status === 401){ ro = null; lsDel('ro'); throw {code: 'auth'}; }
    if(!r.ok) throw {code: 'http', status: r.status};
    return r;
  }
  async function loadPick(){
    pickBusy = true; pickFiles = null; dlgList.innerHTML = ''; dlgMsg.textContent = '드라이브에서 찾는 중…';
    try{
      const out = []; let page = '';
      for(let i = 0; i < 5; i++){
        const r = await (await roFetch('/drive/v3/files?q=' + enc("trashed=false and mimeType!='application/vnd.google-apps.folder'") + '&orderBy=modifiedTime%20desc&pageSize=200&fields=' + enc('nextPageToken,files(id,name,size,modifiedTime,mimeType,appProperties)') + (page ? '&pageToken=' + enc(page) : ''))).json();
        for(const f of r.files || []) if((f.mimeType === GDOC || isImg(f) || /\.(hwp|hwpx|docx|txt|md|json|pdf|epub)$/i.test(f.name || '')) && !(f.appProperties && f.appProperties.kind === 'mat')) out.push(f);   // 앱이 올린 스토밍 자료 사본은 빼고
        page = r.nextPageToken || ''; if(!page) break;
      }
      pickFiles = out; drawPick();
    }catch(e){ dlgMsg.textContent = e.code === 'network' ? '인터넷에 연결되어 있지 않습니다.' : e.code === 'auth' ? '연결이 만료되었습니다. 다시 열어 주세요.' : '드라이브 목록을 읽지 못했습니다.'; }
    finally{ pickBusy = false; }
  }
  async function openPicked(f){
    dlgMsg.textContent = '「' + f.name + '」 가져오는 중…';
    try{
      const gdoc = f.mimeType === GDOC;   // 구글 문서는 워드(.docx)로 바꿔 받는다
      const blob = await (await roFetch('/drive/v3/files/' + f.id + (gdoc ? '/export?mimeType=' + enc(DOCX) : '?alt=media'))).blob();
      const file = new File([blob], gdoc ? f.name + '.docx' : f.name, {type: gdoc ? DOCX : (blob.type || f.mimeType || '')});
      const mode = pickMode, cb = pickCb;
      closePick();
      if(mode === 'mat'){ if(cb) await cb([file]); }
      else if(mode === 'read') await window.__books.readFile(file, f.name);
      else if(mode === 'convert'){ if(cb) await cb([file]); }
      else if(mode === 'epub') await window.__books.convert(file);
      else if(mode === 'translate') await window.__tr.openFile(file);
      else await importFiles([file], 'drive');
    }catch(e){ dlgMsg.textContent = e.code === 'network' ? '인터넷에 연결되어 있지 않습니다.' : e.code === 'http' && e.status === 403 ? '이 파일은 받을 수 없습니다 (구글 문서는 10MB까지).' : '파일을 가져오지 못했습니다.'; }
  }
  function closePick(){ dlg.hidden = true; }
  async function pick(mode, cb){
    pickMode = MODE_TXT[mode] ? mode : 'import'; pickCb = cb || null;
    $('#drvTitle').textContent = MODE_TXT[pickMode][0];
    if(!CID){ toast('구글 드라이브 설정이 아직 되어 있지 않습니다.'); return; }
    if(navigator.onLine === false){ toast('인터넷에 연결된 뒤 드라이브에서 열 수 있습니다.'); return; }
    if(!(await roAsk())) return;
    dlg.hidden = false; dlgQ.value = '';
    if(!pickFiles || !roOk()) loadPick(); else drawPick();
    if(!narrow()) dlgQ.focus();
  }
  dlgQ.addEventListener('input', drawPick);
  $('#drvClose').onclick = closePick;
  $('#drvReload').onclick = () => { if(!pickBusy) loadPick(); };
  dlg.addEventListener('click', e => { if(e.target === dlg) closePick(); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape' && !dlg.hidden){ closePick(); e.stopPropagation(); } }, true);
  $('#opDrive').onclick = () => setTimeout(() => pick('import'), 0);
  $('#readDrive').onclick = () => setTimeout(() => pick('read'), 0);
  $('#trDrive').onclick = () => setTimeout(() => pick('translate'), 0);
  $('#cvDrive').onclick = () => setTimeout(() => pick('epub'), 0);
  if(!CID) for(const id of ['opDrv', 'svDrv', 'epAddDrv', 'ttsAddDrv']) $('#' + id).hidden = true;
  /* 읽기 전용 권한: 한 시간 동안 이 기기에 기억해 둔다 */
  async function roAsk(){
    if(roOk()) return true;
    try{ ro = await requestToken(READ_SCOPE); lsSet('ro', ro); return true; }
    catch(e){
      toast(e.code === 'popup' ? '로그인 창이 막혔습니다. 팝업 차단을 풀고 다시 눌러 주세요.' : e.code === 'network' ? '인터넷에 연결되어 있지 않습니다.' : '드라이브를 읽을 권한을 받지 못했습니다. 설정 안내서의 \'드라이브 파일 읽기 권한\' 단계를 확인해 주세요.', 9000);
      return false;
    }
  }

  function errorText(e){
    const c = e && e.code;
    if(c === 'network') return '인터넷에 연결되어 있지 않습니다. 연결된 뒤 다시 시도해 주세요';
    if(c === 'auth') return '드라이브 연결이 만료되었습니다. 메뉴의 동기화 단추를 눌러 다시 연결해 주세요';
    if(c === 'http' && e.status === 403) return '드라이브가 요청을 거절했습니다 (용량이나 권한을 확인해 주세요)';
    return '드라이브에 저장하지 못했습니다';
  }

  let tapAt = 0;   // 메뉴 동기화 단추를 누른 때(그 뒤 실패하면 알림)
  function render(){
    const s = document.createElement('div'), tag = $('#syncTag'), tb = $('#syncTb');   // 상태 글은 메뉴 동기화 단추의 말풍선(과 실패 알림)으로만
    tag.classList.remove('err');
    const pending = list.filter(x => x.dirty).length;
    // 메뉴의 동기화 단추 한 개: 연결 전(off)·맞추는 중·오프라인·다시 연결·실패·맞춤(ok)
    const tbSt = !CID ? 'none' : !wanted ? 'off' : st === 'syncing' ? 'syncing' : st === 'offline' ? 'offline'
      : (st === 'expired' || (!tokenOk() && st !== 'error')) ? 'expired' : st === 'error' ? 'error' : 'ok';
    const set = (html, tagText, b, showNow, err) => {
      s.innerHTML = html.replace(/<br>/g, ' '); tag.textContent = tagText;
      $('#driveOffRow').hidden = !(CID && wanted);
      if(err){ tag.classList.add('err'); if(Date.now() - tapAt < 20000){ tapAt = 0; toast(s.textContent.trim(), 6000); } }   // 단추를 눌러 생긴 실패는 휴대폰에서도 보이게 알림으로
      tb.hidden = tbSt === 'none'; tb.dataset.st = tbSt; tb.classList.toggle('err', !!err && tbSt === 'off');
      const name = {off: b || '드라이브 연결', syncing: '동기화 중…', offline: '오프라인', expired: '다시 연결', error: '동기화 실패 · 누르면 다시', ok: '동기화'}[tbSt] || '동기화';
      tb.dataset.tip = name; tb.dataset.tipD = s.textContent.trim(); tb.setAttribute('aria-label', name + ' — ' + s.textContent.trim());
    };
    if(!CID) return set('<b>구글 드라이브 동기화 꺼짐</b><br>설정 안내서의 2단계를 마치면 켤 수 있습니다. 지금은 이 기기에만 저장됩니다.', '이 기기에 저장', null, false);
    if(!wanted){
      if(st === 'popup') return set('로그인 창이 막혔습니다. 브라우저의 팝업 차단을 풀고 다시 눌러 주세요.', '이 기기에 저장', '드라이브 연결', false, true);
      if(st === 'denied') return set('드라이브 연결을 마치지 못했습니다. 다시 눌러 주세요.', '이 기기에 저장', '드라이브 연결', false, true);
      if(st === 'offline') return set('인터넷에 연결된 뒤 드라이브에 연결할 수 있습니다.', '이 기기에 저장', '드라이브 연결', false);
      return set('<b>구글 드라이브</b><br>연결하면 다른 기기와 원고가 이어집니다.', '이 기기에 저장', '드라이브 연결', false);
    }
    const p = pending ? ' · 올릴 원고 ' + pending + '편' : '';
    if(st === 'syncing') return set('<b>동기화 중…</b>', '동기화 중…', null, false);
    if(st === 'offline') return set('<b>오프라인</b><br>원고는 이 기기에 저장되고, 연결되면 드라이브에 올라갑니다' + p + '.', '오프라인 · 기기에 저장됨' + p, null, false);
    if(st === 'expired' || (!tokenOk() && st !== 'error')) return set('<b>드라이브 연결이 만료되었습니다</b><br>구글 보안 정책상 한 시간마다 다시 연결해야 합니다. 원고는 이 기기에 계속 저장됩니다' + p + '.', '다시 연결 필요' + p, '다시 연결', false, true);
    if(st === 'error') return set('<b>동기화하지 못했습니다</b><br>잠시 뒤 다시 시도합니다' + p + '.', '동기화 실패' + p, null, true, true);
    if(st === 'ok') return set('<b>드라이브와 맞춤</b> · ' + hhmm(lastSync) + p, '드라이브 동기화됨 · ' + hhmm(lastSync) + p, null, true);
    return set('<b>구글 드라이브 연결됨</b>' + p, '드라이브 연결됨' + p, null, true);
  }

  $('#syncTb').addEventListener('mousedown', e => e.preventDefault());   // 본문 커서·선택을 그대로 두고
  $('#syncTb').onclick = () => {
    const k = $('#syncTb').dataset.st; tapAt = Date.now();
    if(k === 'off' || k === 'expired') return connect();
    if(k === 'syncing') return;
    if(k === 'offline') return toast('오프라인입니다. 원고는 이 기기에 저장되고, 인터넷에 연결되면 드라이브에 올라갑니다', 3500);
    flush().then(sync);
  };
  $('#driveOffBtn').onclick = () => {
    const b = $('#driveOffBtn');
    const off = () => { b.classList.remove('arm'); b.textContent = '드라이브 연결만 끊기'; b.setAttribute('aria-label', '드라이브 연결만 끊기'); };
    if(!b.classList.contains('arm')){ b.classList.add('arm'); b.textContent = '한 번 더 누르면 끊깁니다'; b.setAttribute('aria-label', '한 번 더 누르면 드라이브 연결이 끊깁니다'); setTimeout(off, 3000); return; }
    off(); disconnect();
  };
  window.addEventListener('online', () => soon(300));
  window.addEventListener('offline', () => { if(wanted){ st = 'offline'; render(); } });
  setInterval(() => { if(document.visibilityState === 'visible' && wanted && tokenOk()) sync(); }, 60000);
  setInterval(() => { if(wanted && st === 'ok' && !tokenOk()){ st = 'expired'; render(); } if(st === 'error') soon(0); }, 30000);

  return {
    enabled: () => !!CID && wanted && tokenOk(),
    state: () => st,
    start(){
      render();
      if(CID && navigator.onLine !== false) loadGis().catch(() => {});  // 로그인 창이 막히지 않도록 미리 불러 둠
      if(CID && wanted) sync();
    },
    soon, sync, saveHwpx, saveFile, errorText, render, busy: () => running, profile, audio,
    lib: {ready: () => !!CID && wanted && tokenOk() && navigator.onLine !== false, ensureLib, find, patch, upload: uploadBig, media, forget: () => { folders = null; }},
    mats: {ready: () => !!CID && wanted && tokenOk() && navigator.onLine !== false, folder: ensureMats, find, patch, upload: uploadBig, media, forget: () => { folders = null; }},
    pickMat: cb => pick('mat', cb),
    pickWork: cb => pick('convert', cb),
    connected: () => !!CID && wanted && tokenOk(),
    /* 드라이브의 원고(동기화 자료)와 이 앱이 만든 한글 파일을 모두 휴지통으로. 휴지통에서 30일 동안 되살릴 수 있다 */
    async wipe(){
      if(!tokenOk()) throw {code: 'auth'};
      const {root, data} = await ensureFolders(), lib = await ensureLib(), mats = await ensureMats();
      const fs = (await find("'" + data + "' in parents and trashed=false", 'id'))
        .concat(await find("'" + lib + "' in parents and trashed=false", 'id'))
        .concat(await find("'" + mats + "' in parents and trashed=false", 'id'))
        .concat(await find("'" + root + "' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'", 'id'));
      for(const f of fs){ try{ await patch(f.id, {trashed: true}); }catch(e){ if(e.code !== 'notfound') throw e; } }
      folders = null;
      return fs.length;
    }
  };
})();

/* ---------- 이 기기 초기화: 이 기기의 원고와 설정만 지운다. 드라이브 파일은 건드리지 않는다 ----------
   원고를 '지움' 표시하지 않고 저장소째 비우므로, 다음 동기화가 드라이브의 파일을 휴지통에 넣지 않는다 */
const Reset = (() => {
  const sec = $('#setReset');
  async function prep(){
    await flush();
    const all = (await DB.all()).filter(r => !r.deleted);
    const unsent = all.filter(r => r.dirty && !isBlank(r));
    $('#rsCount').textContent = all.length ? '이 기기에 원고 ' + all.length + '편이 있습니다.' : '이 기기에 원고가 없습니다.';
    const w = $('#rsUnsent');
    w.hidden = !unsent.length;
    if(unsent.length) w.querySelector('span').textContent = '이 가운데 ' + unsent.length + '편(' + unsent.slice(0, 3).map(r => '「' + (r.title || '제목 없는 원고') + '」').join(', ') + (unsent.length > 3 ? ' 외' : '') + ')은 아직 드라이브에 올라가지 않아, 초기화하면 다시 찾을 수 없습니다.';
    $('#rsDrive').checked = false; $('#rsAi').checked = false; $('#rsWipe').checked = false;
    $('#rsWipeBox').hidden = !Drive.connected();
    $('#rsType').value = ''; $('#rsGo').disabled = true; $('#rsMsg').textContent = '';
  }
  const close = () => { sec.open = false; };
  async function go(){
    if($('#rsType').value.trim() !== '초기화') return;
    $('#rsGo').disabled = true; $('#rsMsg').textContent = '지우는 중…';
    resetting = true; clearTimeout(timer); dirty = false;
    // 동기화가 돌고 있으면 끝나기를 기다린다(그사이 원고를 다시 쓰지 않도록)
    for(let i = 0; i < 100 && Drive.busy(); i++) await new Promise(r => setTimeout(r, 200));
    const keepDrive = !$('#rsDrive').checked, keepAi = !$('#rsAi').checked, wipe = $('#rsWipe').checked && Drive.connected();
    if(wipe){
      $('#rsMsg').textContent = '드라이브의 원고를 휴지통으로 옮기는 중…';
      try{ await Drive.wipe(); }
      catch(e){
        resetting = false; $('#rsGo').disabled = false;
        $('#rsMsg').textContent = '드라이브를 비우지 못했습니다(' + (e && e.code === 'auth' ? '드라이브 연결이 끊겼습니다. 「드라이브 연결」 뒤 다시' : e && e.code === 'network' ? '인터넷 연결을 확인하고 다시' : '잠시 뒤 다시') + ' 해 주세요). 이 기기의 원고는 그대로입니다.';
        return;
      }
    }
    try{
      await DB.clear();
      try{ indexedDB.deleteDatabase('wongo-tr'); }catch(e){}   // 번역 모드가 보관한 책과 번역
      if(window.__tts) await window.__tts.forgetSrc();   // 오디오북에 묶어 둔 작품 글
      try{ indexedDB.deleteDatabase('wongo-mats'); }catch(e){}   // 스토밍 자료(드라이브에서 다시 받음)
      const keep = new Set();
      if(keepDrive) ['token', 'drive-on'].forEach(k => keep.add(LS + k));
      if(keepAi) ['ai-key', 'ai-model', 'ai-models'].forEach(k => keep.add(LS + k));
      const ks = []; for(let i = 0; i < localStorage.length; i++){ const k = localStorage.key(i); if(k && k.startsWith(LS) && !keep.has(k)) ks.push(k); }
      ks.forEach(k => { try{ localStorage.removeItem(k); }catch(e){} });
      try{ sessionStorage.clear(); }catch(e){}
      lsSet('reset-done', wipe ? 2 : 1);
      location.replace(location.pathname);
    }catch(e){
      resetting = false;
      $('#rsMsg').textContent = '지우지 못했습니다. 브라우저 설정에서 이 사이트의 데이터를 지워 주세요.';
    }
  }
  sec.addEventListener('toggle', () => { if(sec.open) prep(); });
  $('#rsNo').onclick = close;
  $('#rsType').addEventListener('input', () => { $('#rsGo').disabled = $('#rsType').value.trim() !== '초기화'; });
  $('#rsType').addEventListener('keydown', e => { if(e.key === 'Enter' && !e.isComposing){ e.preventDefault(); go(); } });
  $('#rsGo').onclick = go;
  $('#rsBackup').onclick = () => $('#exBackup').click();
  // 초기화 직후 한 번 알린다
  const done = lsGet('reset-done', 0);
  if(done){ lsDel('reset-done'); setTimeout(() => toast(done === 2 ? '이 기기와 드라이브를 초기화했습니다. 다른 기기는 다음에 열 때 정리됩니다.' : '이 기기를 초기화했습니다.', 5000), 600); }
  return {prep};
})();

/* ---------- 말풍선: 아이콘에 마우스를 올리면 이름과 하는 일을 보여 준다 ----------
   title로 적어 둔 이름은 말풍선으로 옮긴다(브라우저 기본 말풍선과 겹치지 않게). 휴대폰에서는 뜨지 않는다. */
(function tips(){
  document.querySelectorAll('#bar [title], #side [title], #fab[title]').forEach(el => { if(!el.dataset.tip){ el.dataset.tip = el.title; } el.removeAttribute('title'); });
  const tip = document.createElement('div'); tip.id = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
  let timer = null, on = null;
  const show = el => {
    tip.textContent = '';
    const b = document.createElement('b'); b.textContent = el.dataset.tip; tip.appendChild(b);
    if(el.dataset.tipD){ const d = document.createElement('span'); d.textContent = el.dataset.tipD; tip.appendChild(d); }
    tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let top = r.bottom + 8; if(top + h > innerHeight - 8) top = r.top - h - 8;
    tip.style.top = Math.round(top) + 'px'; tip.style.left = Math.round(Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))) + 'px';
  };
  const hide = () => { clearTimeout(timer); tip.hidden = true; on = null; };
  document.addEventListener('pointerover', e => {
    if(e.pointerType && e.pointerType !== 'mouse') return;
    const el = e.target.closest && e.target.closest('[data-tip]');
    if(el === on) return;
    hide(); if(!el) return;
    on = el; timer = setTimeout(() => show(el), 350);
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', e => { if(e.key === 'Escape') hide(); }, true);
  document.addEventListener('focusin', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if(el && el.matches(':focus-visible')){ on = el; show(el); } });
  document.addEventListener('focusout', e => { if(on && e.target === on) hide(); });  // 다른 곳(닫힌 창의 단추)에서 빠진 포커스는 상관하지 않는다
  addEventListener('scroll', hide, true);
})();

/* ---------- 오프라인 실행 · 앱 설치 ---------- */
if('serviceWorker' in navigator && location.protocol !== 'file:'){
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if(reloading) location.reload(); });
  const offerUpdate = w => notice('새 버전이 준비되었습니다. 지금 쓰는 원고는 저장되어 있습니다.', '새 버전 적용', () => { flush().then(() => { reloading = true; w.postMessage('skip'); }); });
  navigator.serviceWorker.register('sw.js').then(reg => {
    if(reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if(w) w.addEventListener('statechange', () => { if(w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w); });
    });
  }).catch(() => {});
}
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installRow').hidden = false; });   // 설치 단추는 설정 창 맨 위
$('#installBtn').onclick = async () => { if(!installEvt) return; installEvt.prompt(); try{ await installEvt.userChoice; }catch(e){} installEvt = null; $('#installRow').hidden = true; };
window.addEventListener('appinstalled', () => { $('#installRow').hidden = true; });

/* ---------- 시작 ---------- */
window.__wongo = {newMs, openMs, addMs, editMs, parasToHtml, download, saveTo, driveReady, fileBase, titleVal, setSave, importErrors, paragraphs, DB, Drive, flush, cur: () => cur, onEdit, notice, toast, outline, refreshList, prefs, savePrefs, narrow, closePops, parkCaret, unparkCaret, chapRe, sceneRe, numRe, saveLt, mergeLt};
(async function boot(){
  applyPrefs();
  if(narrow()) drawer(false);
  await purgeOldTrash();
  await refreshList();
  const last = lsGet('last', null);
  const pick = list.find(x => x.id === last) || list.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  if(pick) await openMs(pick.id); else await newMs();
  paper.contentEditable = 'true';
  setSave('saved', '');
  Drive.start();
  if(moved && !Drive.enabled()) notice('새 주소로 옮겨 왔습니다. 메뉴의 구름 단추(드라이브 연결)를 누르면 드라이브의 원고가 이 주소로 내려옵니다.');
})();
})();
