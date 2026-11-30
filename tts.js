/* 라이트닝 라이트 — 오디오북 시험판: 원고 일부를 기기 안에서 목소리로 읽혀 MP3로 (Supertonic 3)
   - 모델: Hugging Face supertone-oss-archive/supertonic-3 (판 고정, OpenRAIL-M). 처음 한 번 받아 Cache Storage 'wongo-tts'에 두고
     (서비스 워커가 판이 바뀌어도 지우지 않는다) 그 뒤로는 받지 않는다. 원고 글은 기기 밖으로 나가지 않는다.
   - 추론: github.com/supertone-inc/supertonic 의 web/helper.js(MIT)를 옮겼다. 다른 점은 셋:
     묶음마다 모델이 정한 길이로 소리를 자른다(py/example_onnx.py와 같이), 모델이 모르는 글자는 빼고 보낸다, 큰 배열은 형식 배열로.
   - 실행: onnxruntime-web(jsDelivr, 서비스 워커가 wongo-libs에 보관). WebGPU가 되면 WebGPU, 아니면 WASM(느림).
   - MP3: vendor/lamejs(LGPL, 원본 그대로) */
(() => {
'use strict';
const W = window.__wongo, $ = s => document.querySelector(s), paper = $('#paper');
const REV = 'aafc6e32416a594460b32413efc49d7fe4ce6d46';
const HF = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/' + REV + '/';
const ORTS = ['1.22.0', '1.20.1'].flatMap(v => ['ort.webgpu.min.mjs', 'ort.all.min.mjs', 'ort.min.mjs'].map(f => 'https://cdn.jsdelivr.net/npm/onnxruntime-web@' + v + '/dist/' + f));
const MODELS = ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'];
const CACHE = 'wongo-tts', MAX = 3000, LANG = 'ko';
const VOICES = [['F1', '여성 1'], ['F2', '여성 2'], ['F3', '여성 3'], ['F4', '여성 4'], ['F5', '여성 5'], ['M1', '남성 1'], ['M2', '남성 2'], ['M3', '남성 3'], ['M4', '남성 4'], ['M5', '남성 5']];
const lsGet = (k, d) => { try{ const v = localStorage.getItem('wongo-tts-' + k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } };
const lsSet = (k, v) => { try{ localStorage.setItem('wongo-tts-' + k, JSON.stringify(v)); }catch(e){} };
const dec = b => new TextDecoder().decode(b);
const mb = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + 'MB';
const CANCEL = 'cancelled';
const idOf = (idx, cp) => { const v = cp < idx.length ? idx[cp] : -1; return typeof v === 'number' ? v : -1; };

/* ================= 받기: 처음 한 번, 그 뒤로는 기기의 Cache Storage ================= */
async function getBytes(path, onProg){
  const url = HF + path, c = await caches.open(CACHE);
  const hit = await c.match(url);
  if(hit) return new Uint8Array(await hit.arrayBuffer());
  let res;
  try{ res = await fetch(url); }catch(e){ throw Object.assign(new Error('net'), {path}); }
  if(!res.ok) throw Object.assign(new Error('http ' + res.status), {path});
  const total = Number(res.headers.get('content-length')) || 0, reader = res.body.getReader(), parts = [];
  let got = 0;
  for(;;){ const {done, value} = await reader.read(); if(done) break; parts.push(value); got += value.length; if(onProg) onProg(got, total); }
  const buf = new Uint8Array(got); let o = 0; for(const p of parts){ buf.set(p, o); o += p.length; }
  try{ await c.put(url, new Response(buf, {headers: {'content-type': 'application/octet-stream'}})); }
  catch(e){ throw Object.assign(new Error('quota'), {path}); }
  return buf;
}
async function haveModel(){
  try{ const c = await caches.open(CACHE); for(const m of MODELS) if(!(await c.match(HF + 'onnx/' + m + '.onnx'))) return false; return true; }catch(e){ return false; }
}

/* ================= 실행 엔진 ================= */
let ortP = null;
function loadOrt(){
  if(ortP) return ortP;
  ortP = (async () => {
    for(const u of ORTS){
      try{
        const m = await import(u), ort = (m.default && m.default.InferenceSession) ? m.default : m;
        if(!ort.InferenceSession || !ort.Tensor) continue;
        ort.env.wasm.wasmPaths = u.slice(0, u.lastIndexOf('/') + 1);
        if(!self.crossOriginIsolated) ort.env.wasm.numThreads = 1;   // GitHub Pages는 교차 출처 격리가 없어 한 줄로
        return ort;
      }catch(e){}
    }
    ortP = null; throw new Error('ort');
  })();
  return ortP;
}
let eng = null;   // {ort, cfg, idx, s:{모델 이름: 세션}, ep}
async function openSessions(ort, ep, say){
  const s = {};
  for(const m of MODELS){
    say('목소리 모델 여는 중 · ' + (MODELS.indexOf(m) + 1) + ' / ' + MODELS.length);
    s[m] = await ort.InferenceSession.create(await getBytes('onnx/' + m + '.onnx'), {executionProviders: [ep], graphOptimizationLevel: 'all'});
  }
  return s;
}
async function loadEngine(say){
  if(eng) return eng;
  say('음성 엔진 받는 중…');
  const ort = await loadOrt();
  const got = {}, prog = k => (g, t) => { got[k] = g; const sum = Object.values(got).reduce((a, b) => a + b, 0); say('목소리 모델 받는 중 · ' + mb(sum) + (t ? ' (지금 파일 ' + Math.round(g / t * 100) + '%)' : '')); };
  const cfg = JSON.parse(dec(await getBytes('onnx/tts.json')));
  const idx = JSON.parse(dec(await getBytes('onnx/unicode_indexer.json', prog('idx'))));
  for(const m of MODELS) await getBytes('onnx/' + m + '.onnx', prog(m));   // 먼저 모두 받아 둔다(중간에 끊겨도 받은 것은 남는다)
  let s = null, ep = 'webgpu';
  if(navigator.gpu){ try{ s = await openSessions(ort, 'webgpu', say); }catch(e){ s = null; } }
  if(!s){ ep = 'wasm'; s = await openSessions(ort, 'wasm', say); }
  eng = {ort, cfg, idx, s, ep};
  return eng;
}
async function toWasm(say){   // WebGPU에서 돌리다 실패하면 WASM으로 다시 연다
  const s = await openSessions(eng.ort, 'wasm', say);
  eng = Object.assign({}, eng, {s, ep: 'wasm'});
}
const styles = {};
async function getStyle(v){
  if(styles[v]) return styles[v];
  const j = JSON.parse(dec(await getBytes('voice_styles/' + v + '.json'))), T = eng.ort.Tensor;
  const t = j.style_ttl, d = j.style_dp;
  return (styles[v] = {ttl: new T('float32', Float32Array.from(t.data.flat(Infinity)), t.dims), dp: new T('float32', Float32Array.from(d.data.flat(Infinity)), d.dims)});
}

/* ================= 글 다듬기 (helper.js UnicodeProcessor.preprocessText와 같게) ================= */
const EMOJI = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu;
const REPL = {'–': '-', '‑': '-', '—': '-', '_': ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' '};
function prep(text, idx){
  text = text.normalize('NFKD').replace(EMOJI, '');
  for(const [k, v] of Object.entries(REPL)) text = text.replaceAll(k, v);
  text = text.replace(/[♥☆♡©\\]/g, '');
  for(const [k, v] of Object.entries({'@': ' at ', 'e.g.,': 'for example, ', 'i.e.,': 'that is, '})) text = text.replaceAll(k, v);
  text = [...text].filter(ch => { const cp = ch.codePointAt(0); return /\s/.test(ch) || idOf(idx, cp) >= 0; }).join('');   // 모델이 모르는 글자는 뺀다
  text = text.replace(/ ,/g, ',').replace(/ \./g, '.').replace(/ !/g, '!').replace(/ \?/g, '?').replace(/ ;/g, ';').replace(/ :/g, ':').replace(/ '/g, "'");
  while(text.includes('""')) text = text.replace('""', '"');
  while(text.includes("''")) text = text.replace("''", "'");
  text = text.replace(/\s+/g, ' ').trim();
  if(!/[.!?;:,'"')\]}…。」』】〉》›»]$/.test(text)) text += '.';
  return '<' + LANG + '>' + text + '</' + LANG + '>';
}
/* helper.js chunkText와 같게: 문단 안을 문장으로 나눠 120자(한국어) 안팎으로 묶는다 */
function chunkText(text, maxLen){
  const out = [];
  for(let para of text.trim().split(/\n\s*\n+/).filter(p => p.trim())){
    para = para.trim();
    const sentences = para.split(/(?<!Mr\.|Mrs\.|Ms\.|Dr\.|Prof\.|Sr\.|Jr\.|Ph\.D\.|etc\.|e\.g\.|i\.e\.|vs\.|Inc\.|Ltd\.|Co\.|Corp\.|St\.|Ave\.|Blvd\.)(?<!\b[A-Z]\.)(?<=[.!?])\s+/);
    let cur = '';
    for(const s of sentences){
      if(cur.length + s.length + 1 <= maxLen) cur += (cur ? ' ' : '') + s;
      else { if(cur) out.push(cur.trim()); cur = s; }
    }
    if(cur) out.push(cur.trim());
  }
  return out;
}

/* ================= 한 묶음 → 소리 (helper.js TextToSpeech._infer, 한 묶음씩) ================= */
async function infer(text, style, steps, speed, stopped){
  const {ort, cfg, idx, s} = eng, T = ort.Tensor;
  const t = prep(text, idx), L = t.length;
  const ids = new BigInt64Array(L);
  for(let j = 0; j < L; j++) ids[j] = BigInt(idOf(idx, t.codePointAt(j)));
  const textIds = new T('int64', ids, [1, L]), textMask = new T('float32', new Float32Array(L).fill(1), [1, 1, L]);
  const dp = await s.duration_predictor.run({text_ids: textIds, style_dp: style.dp, text_mask: textMask});
  const dur = dp.duration.data[0] / speed;
  const te = await s.text_encoder.run({text_ids: textIds, style_ttl: style.ttl, text_mask: textMask});
  const sr = cfg.ae.sample_rate, chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor, dim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
  const wavLen = Math.floor(dur * sr), lat = Math.max(1, Math.floor((wavLen + chunk - 1) / chunk));
  let xt = new Float32Array(dim * lat);
  for(let i = 0; i < xt.length; i++){ const u1 = Math.max(0.0001, Math.random()), u2 = Math.random(); xt[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); }
  const latMask = new T('float32', new Float32Array(lat).fill(1), [1, 1, lat]), total = new T('float32', Float32Array.of(steps), [1]);
  for(let k = 0; k < steps; k++){
    if(stopped()) throw new Error(CANCEL);
    const o = await s.vector_estimator.run({noisy_latent: new T('float32', xt, [1, dim, lat]), text_emb: te.text_emb, style_ttl: style.ttl, latent_mask: latMask, text_mask: textMask, current_step: new T('float32', Float32Array.of(k), [1]), total_step: total});
    xt = Float32Array.from(o.denoised_latent.data);
  }
  const v = await s.vocoder.run({latent: new T('float32', xt, [1, dim, lat])});
  const wav = v.wav_tts.data;
  return Float32Array.from(wav.subarray ? wav.subarray(0, Math.min(wav.length, wavLen)) : Array.prototype.slice.call(wav, 0, wavLen));
}
/* 원고 → 소리: 문장 묶음 사이 0.3초, 문단 사이 0.6초, 장면 구분(별표) 1.2초 */
async function synth(items, voice, steps, speed, onProg, stopped){
  const style = await getStyle(voice), sr = eng.cfg.ae.sample_rate, plan = [];
  for(const it of items){
    if(it.kind === 'sep'){ plan.push({gap: 1.2}); continue; }
    chunkText(it.t, LANG === 'ko' || LANG === 'ja' ? 120 : 300).forEach((c, i) => { if(i) plan.push({gap: 0.3}); plan.push({text: c}); });
    plan.push({gap: 0.6});
  }
  while(plan.length && plan[plan.length - 1].gap) plan.pop();
  while(plan.length && plan[0].gap) plan.shift();
  const n = plan.filter(p => p.text).length, pieces = []; let done = 0, len = 0;
  onProg(0, n);
  for(const p of plan){
    if(stopped()) throw new Error(CANCEL);
    const w = p.gap ? new Float32Array(Math.floor(p.gap * sr)) : await infer(p.text, style, steps, speed, stopped);
    pieces.push(w); len += w.length;
    if(p.text) onProg(++done, n);
  }
  const all = new Float32Array(len); let o = 0; for(const w of pieces){ all.set(w, o); o += w.length; }
  return all;
}

/* ================= 소리 → 파일 ================= */
let lameP = null;
function loadLame(){
  if(window.lamejs) return Promise.resolve();
  if(lameP) return lameP;
  lameP = new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'vendor/lamejs/lame.min.js'; s.onload = () => ok(); s.onerror = () => { lameP = null; s.remove(); bad(new Error('lame')); }; document.head.appendChild(s); });
  return lameP;
}
async function toMp3(f32, sr, onProg){
  await loadLame();
  const enc = new window.lamejs.Mp3Encoder(1, sr, 96), out = [], B = 1152;
  for(let i = 0, k = 0; i < f32.length; i += B, k++){
    const n = Math.min(B, f32.length - i), blk = new Int16Array(n);
    for(let j = 0; j < n; j++){ const v = Math.max(-1, Math.min(1, f32[i + j])); blk[j] = v < 0 ? v * 32768 : v * 32767; }
    const b = enc.encodeBuffer(blk); if(b.length) out.push(new Uint8Array(b));
    if(k % 300 === 299){ onProg(i / f32.length); await new Promise(r => setTimeout(r)); }
  }
  const e = enc.flush(); if(e.length) out.push(new Uint8Array(e));
  return new Blob(out, {type: 'audio/mpeg'});
}
function toWav(f32, sr){   // 「들어 보기」용 (helper.js writeWavFile)
  const buf = new ArrayBuffer(44 + f32.length * 2), v = new DataView(buf), w = (o, s) => { for(let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + f32.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, f32.length * 2, true);
  for(let i = 0; i < f32.length; i++) v.setInt16(44 + i * 2, Math.floor(Math.max(-1, Math.min(1, f32[i])) * 32767), true);
  return new Blob([buf], {type: 'audio/wav'});
}

/* ================= 읽을 글 ================= */
let lastSel = null;
document.addEventListener('selectionchange', () => {
  const s = getSelection(); if(!s.rangeCount) return;
  const r = s.getRangeAt(0); if(paper.contains(r.commonAncestorContainer)) lastSel = r.cloneRange();
});
const blockIdx = (bs, node, off) => { if(node === paper) return Math.min(off, bs.length - 1); const i = bs.findIndex(b => b === node || b.contains(node)); return i < 0 ? 0 : i; };
function gather(part){
  const bs = [...paper.children], r = lastSel && paper.contains(lastSel.startContainer) ? lastSel : null;
  let raw;
  if(part === 'sel' && r && !r.collapsed){
    raw = [];
    for(const b of bs){
      if(!r.intersectsNode(b)) continue;
      const x = document.createRange(); x.selectNodeContents(b);
      if(b.contains(r.startContainer)) x.setStart(r.startContainer, r.startOffset);
      if(b.contains(r.endContainer)) x.setEnd(r.endContainer, r.endOffset);
      raw.push(x.toString());
    }
  } else raw = bs.slice(part === 'cur' && r ? blockIdx(bs, r.startContainer, r.startOffset) : 0).map(b => b.textContent);
  const items = []; let chars = 0, cut = false;
  for(const s of raw){
    const t = s.replace(/\s+/g, ' ').trim(); if(!t) continue;
    if(W.sceneRe.test(t)){ if(items.length && items[items.length - 1].kind !== 'sep') items.push({kind: 'sep'}); continue; }
    if(chars + t.length > MAX){
      cut = true;
      if(!chars){ const head = t.slice(0, MAX), at = Math.max(head.lastIndexOf('. '), head.lastIndexOf('다.'), head.lastIndexOf('? '), head.lastIndexOf('! ')); items.push({kind: 'p', t: at > MAX / 2 ? head.slice(0, at + 2).trim() : head}); chars = MAX; }
      break;
    }
    items.push({kind: 'p', t}); chars += t.length;
  }
  while(items.length && items[items.length - 1].kind === 'sep') items.pop();
  return {items, chars: items.reduce((a, x) => a + (x.t ? x.t.length : 0), 0), cut};
}

/* ================= 창 ================= */
const dlg = $('#ttsDlg');
let part = 'cur', busy = null, audioUrl = null, mp3 = null, mp3Info = '';   // mp3: 마지막으로 만든 MP3(창을 닫았다 열어도 남는다)
const say = (t, err) => { const m = $('#ttsMsg'); m.textContent = t; m.classList.toggle('err', !!err); if(busy && busy.kind === 'mp3') $('#ttsChipT').textContent = chipText(t); };
function chipText(t){   // 좁은 화면에서도 숫자가 보이게 줄인다
  let m = /(\d+) \/ (\d+) 묶음(?: · 남은 시간 약 ([^·]+))?/.exec(t);
  if(m) return '오디오북 ' + m[1] + '/' + m[2] + (m[3] ? ' · 약 ' + m[3].trim() + ' 남음' : '');
  if((m = /MP3로 바꾸는 중(?: · (\d+%))?/.exec(t))) return '오디오북 MP3로' + (m[1] ? ' ' + m[1] : '…');
  if((m = /모델 받는 중 · ([\d.]+MB)/.exec(t))) return '오디오북 모델 받는 중 ' + m[1];
  return '오디오북 · ' + t;
}
/* 창을 닫아도 MP3 만들기는 뒤에서 계속 간다: 화면 아래 작은 표시(열기·멈추기) */
const renderChip = () => { $('#ttsChip').hidden = !(busy && busy.kind === 'mp3' && dlg.hidden); $('#ttsChipStop').hidden = !!(busy && busy.encoding); };
const fmtTime = s => { s = Math.round(s); return s >= 60 ? Math.floor(s / 60) + '분 ' + (s % 60) + '초' : s + '초'; };
function errText(e){
  const m = e && e.message || '';
  if(m === 'ort') return '음성 엔진(onnxruntime)을 받지 못했습니다. 인터넷에 연결된 상태에서 다시 해 보세요.';
  if(m === 'net' || /^http/.test(m)) return '목소리 모델을 받지 못했습니다(' + (e.path || '') + ' · ' + m + '). 인터넷 연결을 확인하고 다시 해 보세요. 받은 파일은 남아 있어 이어서 받습니다.';
  if(m === 'quota') return '기기 저장 공간이 모자라 목소리 모델을 둘 수 없습니다.';
  if(m === 'lame') return 'MP3를 만드는 부품을 받지 못했습니다. 인터넷에 연결된 상태에서 한 번 열어 주세요.';
  return '목소리를 만들다 멈췄습니다: ' + m;
}
function renderPart(){
  const g = gather(part);
  document.querySelectorAll('[data-tpart]').forEach(b => { const on = b.dataset.tpart === part; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  const first = g.items.find(x => x.t);
  $('#ttsPeek').textContent = first ? '「' + first.t.slice(0, 50) + (first.t.length > 50 || g.items.length > 1 ? '…' : '') + '」 · ' + g.chars.toLocaleString() + '자' + (g.cut ? ' (시험판이라 ' + MAX.toLocaleString() + '자 안에서 끊었습니다)' : '') : '읽을 글이 없습니다.';
  $('#ttsGo').disabled = !first || !!busy; $('#ttsTry').disabled = !first || !!busy;
  $('[data-tpart="sel"]').disabled = !!busy || !(lastSel && !lastSel.collapsed && lastSel.toString().trim());
  return g;
}
function setBusy(b){
  busy = b;
  $('#ttsGo').disabled = !!b; $('#ttsTry').disabled = !!b; $('#ttsStop').hidden = !b || !!b.encoding; $('#ttsVoice').disabled = !!b; $('#ttsSpeed').disabled = !!b;
  renderChip();
  document.querySelectorAll('[data-tpart],[data-tstep]').forEach(x => x.disabled = !!b);
  if(!b) renderPart();
}
async function openTts(){
  W.closePops(); if(W.narrow()) $('#app').classList.remove('drawer');
  if(busy){ dlg.hidden = false; renderChip(); return; }   // 만드는 중이면 그 진행 그대로 보여 준다
  const sel = lastSel && !lastSel.collapsed && lastSel.toString().trim();
  part = sel ? 'sel' : 'cur';
  $('#ttsVoice').value = lsGet('voice', 'F1');
  $('#ttsSpeed').value = lsGet('speed', 1.05); $('#ttsSpeedV').textContent = Number($('#ttsSpeed').value).toFixed(2) + '배';
  const st = lsGet('steps', 8); document.querySelectorAll('[data-tstep]').forEach(b => { const on = Number(b.dataset.tstep) === st; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  dlg.hidden = false; renderPart();
  if(mp3){   // 마지막으로 만든 MP3(창을 닫은 사이에 끝난 것 포함)
    playBlob(mp3); $('#ttsSave').hidden = false;
    say('지난번에 만든 MP3가 있습니다 · ' + mp3Info + ' · 다시 만들면 바뀝니다.');
    $('#ttsDrop').hidden = !(await haveModel());
    return;
  }
  $('#ttsResult').hidden = true;
  say(eng ? '목소리 모델이 열려 있습니다 · ' + (eng.ep === 'webgpu' ? 'WebGPU' : 'WASM(느림)') : (await haveModel()) ? '목소리 모델이 이 기기에 있습니다.' : '처음 한 번 목소리 모델(수백 MB)을 받아 이 기기에 둡니다. 와이파이에서 하세요. 원고 글은 기기 밖으로 나가지 않습니다.');
  $('#ttsDrop').hidden = !(await haveModel());
}
function closeTts(){ if(busy && busy.kind === 'try') busy.stop = true; dlg.hidden = true; $('#ttsAudio').pause(); renderChip(); }   // 「들어 보기」만 멈추고, MP3 만들기는 계속
const steps = () => lsGet('steps', 8), speed = () => Number($('#ttsSpeed').value) || 1.05, voice = () => $('#ttsVoice').value;
async function run(items, onProg, kind){
  const job = {stop: false, kind}; setBusy(job);
  const stopped = () => job.stop;
  try{
    await loadEngine(t => say(t));
    if(stopped()) throw new Error(CANCEL);
    try{ return await synth(items, voice(), steps(), speed(), onProg, stopped); }
    catch(e){
      if(e.message === CANCEL || eng.ep !== 'webgpu') throw e;
      say('WebGPU에서 실패해 WASM으로 다시 엽니다…'); await toWasm(t => say(t));
      return await synth(items, voice(), steps(), speed(), onProg, stopped);
    }
  } finally { setBusy(null); }
}
function playBlob(blob){
  const a = $('#ttsAudio'); if(audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(blob); a.src = audioUrl; $('#ttsResult').hidden = false;
  return a;
}
$('#exTts').onclick = () => openTts();
$('#ttsClose').onclick = closeTts;
dlg.addEventListener('click', e => { if(e.target === dlg) closeTts(); });
document.querySelectorAll('[data-tpart]').forEach(b => b.onclick = () => { part = b.dataset.tpart; renderPart(); });
document.querySelectorAll('[data-tstep]').forEach(b => b.onclick = () => { lsSet('steps', Number(b.dataset.tstep)); document.querySelectorAll('[data-tstep]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); });
$('#ttsVoice').onchange = () => lsSet('voice', voice());
$('#ttsSpeed').oninput = () => { $('#ttsSpeedV').textContent = speed().toFixed(2) + '배'; lsSet('speed', speed()); };
$('#ttsStop').onclick = () => { if(busy){ busy.stop = true; say('멈추는 중…'); } };
$('#ttsChipStop').onclick = () => { if(busy){ busy.stop = true; say('멈추는 중…'); } };
$('#ttsChipOpen').onclick = () => openTts();
window.addEventListener('beforeunload', e => { if(busy && busy.kind === 'mp3'){ e.preventDefault(); e.returnValue = ''; } });   // 만드는 중에 탭을 닫거나 새로 고치면 한 번 묻는다
$('#ttsTry').onclick = async () => {   // 첫 문장 하나만 읽어 들려준다
  const g = gather(part), first = g.items.find(x => x.t); if(!first || busy) return;
  const sent = chunkText(first.t, 120)[0];
  try{
    const f32 = await run([{kind: 'p', t: sent}], () => say('들어 볼 문장을 만드는 중…'), 'try');
    say('「' + VOICES.find(v => v[0] === voice())[1] + '」 목소리 · ' + (eng.ep === 'webgpu' ? 'WebGPU' : 'WASM'));
    $('#ttsSave').hidden = true; playBlob(toWav(f32, eng.cfg.ae.sample_rate)).play().catch(() => {});
  }catch(e){ say(e.message === CANCEL ? '멈췄습니다.' : errText(e), e.message !== CANCEL); }
  $('#ttsDrop').hidden = !(await haveModel());
};
$('#ttsGo').onclick = async () => {
  const g = gather(part); if(!g.items.some(x => x.t) || busy) return;
  const t0 = Date.now();
  try{
    const f32 = await run(g.items, (d, n) => {
      if(!n) return;
      const el = (Date.now() - t0) / 1000, left = d ? el / d * (n - d) : 0;
      say('목소리 만드는 중 · ' + d + ' / ' + n + ' 묶음' + (d >= 2 ? ' · 남은 시간 약 ' + fmtTime(left) : '') + ' · ' + (eng && eng.ep === 'webgpu' ? 'WebGPU' : 'WASM'));
    }, 'mp3');
    const sr = eng.cfg.ae.sample_rate, secs = f32.length / sr;
    setBusy({kind: 'mp3', stop: false, encoding: true}); say('MP3로 바꾸는 중…');   // 이 단계는 몇 초라 멈추지 않고, 창을 닫아도 끝까지 간다
    try{ mp3 = await toMp3(f32, sr, p => say('MP3로 바꾸는 중 · ' + Math.round(p * 100) + '%')); } finally { setBusy(null); }
    mp3Info = '길이 ' + fmtTime(secs) + ' · 만드는 데 ' + fmtTime((Date.now() - t0) / 1000) + ' · ' + (eng.ep === 'webgpu' ? 'WebGPU' : 'WASM') + ' · ' + mb(mp3.size);
    say('다 만들었습니다 · ' + mp3Info);
    $('#ttsSave').hidden = false; playBlob(mp3);
    if(dlg.hidden) W.notice('오디오북 MP3를 다 만들었습니다 · ' + mp3Info, 'MP3 받기', () => { $('#notice').hidden = true; saveMp3(); });
  }catch(e){
    say(e.message === CANCEL ? '멈췄습니다.' : errText(e), e.message !== CANCEL);
    if(dlg.hidden && e.message !== CANCEL) W.notice('오디오북: ' + errText(e), '열기', () => { $('#notice').hidden = true; openTts(); });
  }
  $('#ttsDrop').hidden = !(await haveModel());
};
function saveMp3(){ if(mp3) W.download(String(W.titleVal() || '원고').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 80) + ' (시험 낭독).mp3', mp3); }
$('#ttsSave').onclick = saveMp3;
$('#ttsDrop').onclick = async () => {
  if(busy) return;
  const b = $('#ttsDrop');
  if(!b.classList.contains('arm')){ b.classList.add('arm'); b.textContent = '한 번 더 누르면 지웁니다'; setTimeout(() => { b.classList.remove('arm'); b.textContent = '이 기기의 목소리 모델 지우기'; }, 3000); return; }
  await caches.delete(CACHE); eng = null; for(const k in styles) delete styles[k];
  b.classList.remove('arm'); b.textContent = '이 기기의 목소리 모델 지우기'; b.hidden = true;
  say('목소리 모델을 지웠습니다. 다음에 만들 때 다시 받습니다.');
};
window.__tts = {gather, chunkText, prep, toMp3, toWav};
})();
