/* 뒤로 가기(휴대폰 뒤로 쓸기·뒤로 단추·브라우저 ←)와 쓸기로 메뉴·창 닫기 (작가 요청 2026-12-28).
   닫는 일은 창마다 이미 있는 ✕·「닫기」 단추에 맡기므로, 닫을 때 하던 정리(저장·멈춤)가 그대로 돈다 */
(() => {
const $ = s => document.querySelector(s);
const press = s => () => $(s).click();
const shown = s => () => !$(s).hidden;
const full = s => () => !$(s).hidden && $(s).classList.contains('full');
/* 위에 뜨는 것부터. box: 쓸 때 손가락을 따라 움직이는 창(없으면 뒤로 가기로만 닫는다) */
const sheet = (id, x) => ({el: '#' + id, box: '#' + id + ' .sheet-box', open: shown('#' + id), close: press(x)});
const pop = id => ({el: '#' + id, box: '#' + id, open: shown('#' + id), close: press('#' + id + ' .pop-x')});
const LAYERS = [
  sheet('trDlg', '#trDlgClose'),
  {el: '#trMsMenu', box: '#trMsMenu', open: () => !$('#trReader').hidden && !$('#trMsMenu').hidden, close: press('#trMsBtn')},
  {el: '#drvDlg', box: '#drvDlg > div', open: shown('#drvDlg'), close: press('#drvClose')},
  {el: '#newDlg', box: '#newBox', open: shown('#newDlg'), close: press('#newClose')},
  sheet('epubDlg', '#epClose'), sheet('ttsDlg', '#ttsClose'),
  sheet('tidyDlg', '#tidyClose'), sheet('fragDlg', '#fragClose'), sheet('stormDlg', '#stormClose'), sheet('aiDlg', '#aiClose'),
  {el: '#trReader', open: full('#trReader'), close: press('#trFull')},
  {el: '#trReader', open: shown('#trReader'), close: press('#trClose')},
  {el: '#reader', open: full('#reader'), close: press('#rdFull')},
  {el: '#reader', open: shown('#reader'), close: press('#rdClose')},
  ...[...document.querySelectorAll('.pop')].map(p => pop(p.id)),
  {el: '#app', open: () => $('#app').classList.contains('drawer'), close: press('#backdrop')}
];
const opened = () => LAYERS.filter(l => l.open());

/* ---------- 뒤로 가기 ----------
   열린 창 수만큼 브라우저 기록을 쌓아 둔다. 뒤로 가면 기록이 하나 줄고, 창이 그보다 많으면 맨 위 창을 닫는다.
   ✕ 등으로 닫았으면 남은 기록을 스스로 되감는다(그때는 창 수와 맞으므로 아무것도 닫지 않는다) */
let depth = (history.state && history.state.lw) || 0, going = 0, timer = null;
try{ history.scrollRestoration = 'manual'; }catch(e){}
function match(){
  if(going) return;
  const n = opened().length;
  while(depth < n){ depth++; history.pushState({lw: depth}, ''); }
  clearTimeout(timer);
  if(depth > n) timer = setTimeout(() => {   // 창을 바꿔 여는 사이(메뉴 → 창)에는 되감지 않게 조금 기다린다
    const d = depth - opened().length;
    if(d <= 0 || going) return;
    going = setTimeout(() => { going = 0; match(); }, 1000);
    history.go(-d);
  }, 120);
}
addEventListener('popstate', e => {
  depth = (e.state && e.state.lw) || 0;
  if(going){ clearTimeout(going); going = 0; }
  else for(let k = opened().length - depth; k > 0; k--){ const l = opened()[0]; if(l) l.close(); }
  match();
});
const ob = new MutationObserver(match);
for(const s of new Set(LAYERS.map(l => l.el))) ob.observe($(s), {attributes: true, attributeFilter: ['hidden', 'class']});
match();

/* ---------- 쓸어서 닫기 ----------
   창을 누른 채 왼쪽·오른쪽·아래로 쓸면 닫힌다. 글 칸·고르는 칸·옆으로 넘기는 곳에서는 시작하지 않고,
   안쪽이 위아래로 넘어가는 창은 머리 줄(제목)이나 바깥에서만 아래로 쓸 수 있다(글을 넘기다 닫히지 않게) */
const FAR = 90, EDGE = 24;   // 화면 맨 가장자리는 휴대폰의 뒤로 가기 몫
let g = null;
const scrolls = (el, x) => { const o = getComputedStyle(el)[x ? 'overflowX' : 'overflowY']; return /auto|scroll/.test(o) && (x ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1); };
function rest(box){
  box.style.transition = 'translate .16s ease-out, opacity .16s'; box.style.translate = '0px 0px'; box.style.opacity = '';
  setTimeout(() => { if(!g || g.box !== box){ box.style.transition = box.style.translate = ''; } }, 180);
}
const drop = () => { const was = g; g = null; if(was && was.dir) rest(was.box); };
document.addEventListener('touchstart', e => {
  drop();
  const l = opened()[0], t = e.touches[0];
  if(!l || !l.box || e.touches.length !== 1 || t.clientX < EDGE || t.clientX > innerWidth - EDGE) return;
  const box = $(l.box), at = e.target;
  if(!box || !(box.contains(at) || $(l.el).contains(at) || at.id === 'popScrim')) return;
  if(at.closest('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"], audio')) return;
  let x = true, y = true;
  for(let el = at; el && box.contains(el); el = el.parentElement){ if(scrolls(el, true)) x = false; if(scrolls(el)) y = false; }
  g = {l, box, x, y, x0: t.clientX, y0: t.clientY, t0: e.timeStamp, dir: ''};
}, {passive: true});
document.addEventListener('touchmove', e => {
  if(!g) return;
  if(e.touches.length !== 1){ drop(); return; }
  const t = e.touches[0], dx = t.clientX - g.x0, dy = t.clientY - g.y0;
  if(!g.dir){
    if(Math.hypot(dx, dy) < 8) return;
    const s = getSelection();
    if(s && !s.isCollapsed && g.box.contains(s.anchorNode)){ g = null; return; }   // 글을 고르는 중
    if(g.x && Math.abs(dx) > Math.abs(dy) * 1.4) g.dir = 'x';
    else if(g.y && dy > Math.abs(dx) * 1.4) g.dir = 'y';
    if(!g.dir || !e.cancelable){ g = null; return; }
    g.box.style.transition = 'none';
  }
  if(e.cancelable) e.preventDefault();
  g.d = g.dir === 'x' ? dx : Math.max(0, dy);
  g.box.style.translate = g.dir === 'x' ? g.d + 'px 0px' : '0px ' + g.d + 'px';
  g.box.style.opacity = String(Math.max(.35, 1 - Math.abs(g.d) / 420));
}, {passive: false});
document.addEventListener('touchend', e => {
  const s = g; if(!s || !s.dir){ g = null; return; }
  const d = Math.abs(s.d), v = d / Math.max(1, e.timeStamp - s.t0);
  if(!(d > FAR || (d > 40 && v > .5))){ drop(); return; }
  g = null;
  if(e.cancelable) e.preventDefault();
  s.l.close();
  s.box.style.transition = s.box.style.translate = s.box.style.opacity = '';
}, {passive: false});
document.addEventListener('touchcancel', drop);
})();
