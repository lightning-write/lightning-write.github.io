/* 라이트닝 라이트 — 오디오북: 원고를 장마다 기기 안에서 목소리로 읽혀 MP3로 (Supertonic 3)
   - 모델: Hugging Face supertone-oss-archive/supertonic-3 (판 고정, OpenRAIL-M). 처음 한 번 받아 Cache Storage 'wongo-tts'에 두고
     (서비스 워커가 판이 바뀌어도 지우지 않는다) 그 뒤로는 받지 않는다. 원고 글은 기기 밖으로 나가지 않는다.
   - 추론: github.com/supertone-inc/supertonic 의 web/helper.js(MIT)를 옮겼다. 다른 점은 셋:
     묶음마다 모델이 정한 길이로 소리를 자른다(py/example_onnx.py와 같이), 모델이 모르는 글자는 빼고 보낸다, 큰 배열은 형식 배열로.
   - 실행: onnxruntime-web(jsDelivr, 서비스 워커가 wongo-libs에 보관). WebGPU가 되면 WebGPU, 아니면 WASM(느림).
   - 장편을 견디는 짜임: 문장 묶음마다 MP3 조각을 IndexedDB 'wongo-audio'(chunks)에 둔다. 열쇠 = 모델 판·목소리·빠르기·품질·비트레이트·글.
     장 MP3는 조각과 쉼 조각을 이어 붙여 만든다(ID3 붙임). 그래서 끊겨도 이어서, 퇴고한 뒤엔 바뀐 묶음만 다시 만든다.
     작업(고른 장들)은 meta 'job'에 두어 앱을 다시 열면 「이어 만들기」. 다 만든 장은 드라이브 LWRITE/오디오북/제목에 올린다(사람마다 자기 드라이브).
   - MP3: vendor/lamejs(LGPL, 원본 그대로), 64kbps 모노 */
(() => {
'use strict';
const W = window.__wongo, $ = s => document.querySelector(s), paper = $('#paper');
const REV = 'aafc6e32416a594460b32413efc49d7fe4ce6d46';
const HF = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/' + REV + '/';
const ORTS = ['1.22.0', '1.20.1'].flatMap(v => ['ort.webgpu.min.mjs', 'ort.all.min.mjs', 'ort.min.mjs'].map(f => 'https://cdn.jsdelivr.net/npm/onnxruntime-web@' + v + '/dist/' + f));
const MODELS = ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'];
const CACHE = 'wongo-tts', LISTEN_MAX = 3000, LANG = 'ko', KBPS = 64, SPLIT = 20000, PIECE = 15000;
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
  text = text.replace(/⋯+/g, '…').replace(/·/g, ' ');   // 가운데 말줄임표는 말줄임표(→ ...)로 읽어 쉬고, 가운뎃점은 띄어 읽는다(모델이 모르는 글자라 빠지면 낱말이 붙음)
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
    const sentences = para.split(/(?<!Mr\.|Mrs\.|Ms\.|Dr\.|Prof\.|Sr\.|Jr\.|Ph\.D\.|etc\.|e\.g\.|i\.e\.|vs\.|Inc\.|Ltd\.|Co\.|Corp\.|St\.|Ave\.|Blvd\.)(?<!\b[A-Z]\.)(?<=[.!?⋯])\s+/);   // ⋯⋯로 끝난 문장에서도 나눈다(전에 쓰던 ......와 같게)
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

/* ================= 소리 → MP3 조각 ================= */
let lameP = null;
function loadLame(){
  if(window.lamejs) return Promise.resolve();
  if(lameP) return lameP;
  lameP = new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'vendor/lamejs/lame.min.js'; s.onload = () => ok(); s.onerror = () => { lameP = null; s.remove(); bad(new Error('lame')); }; document.head.appendChild(s); });
  return lameP;
}
async function toMp3(f32, sr, kbps){
  await loadLame();
  const enc = new window.lamejs.Mp3Encoder(1, sr, kbps), out = [], B = 1152;
  for(let i = 0; i < f32.length; i += B){
    const n = Math.min(B, f32.length - i), blk = new Int16Array(n);
    for(let j = 0; j < n; j++){ const v = Math.max(-1, Math.min(1, f32[i + j])); blk[j] = v < 0 ? v * 32768 : v * 32767; }
    const b = enc.encodeBuffer(blk); if(b.length) out.push(new Uint8Array(b));
  }
  const e = enc.flush(); if(e.length) out.push(new Uint8Array(e));
  return new Blob(out, {type: 'audio/mpeg'});
}
const silCache = {};
const silence = (secs, sr, kbps) => silCache[secs + '/' + sr + '/' + kbps] || (silCache[secs + '/' + sr + '/' + kbps] = toMp3(new Float32Array(Math.round(secs * sr)), sr, kbps));
/* ID3v2.3: 휴대폰 음악 앱이 장 순서·제목으로 늘어놓게 */
function id3(tags){
  const frames = [];
  for(const [id, text] of Object.entries(tags)){
    if(!text) continue;
    const body = new Uint8Array(3 + text.length * 2); body[0] = 1; body[1] = 0xFF; body[2] = 0xFE;
    for(let i = 0; i < text.length; i++){ const c = text.charCodeAt(i); body[3 + i * 2] = c & 255; body[4 + i * 2] = c >> 8; }
    const h = new Uint8Array(10), n = body.length;
    for(let i = 0; i < 4; i++) h[i] = id.charCodeAt(i);
    h[4] = n >>> 24 & 255; h[5] = n >>> 16 & 255; h[6] = n >>> 8 & 255; h[7] = n & 255;
    frames.push(h, body);
  }
  const size = frames.reduce((a, f) => a + f.length, 0), hd = new Uint8Array(10);
  hd.set([0x49, 0x44, 0x33, 3, 0, 0]); hd[6] = size >>> 21 & 127; hd[7] = size >>> 14 & 127; hd[8] = size >>> 7 & 127; hd[9] = size & 127;
  return new Blob([hd, ...frames]);
}

/* ================= 기기 저장(IndexedDB 'wongo-audio') ================= */
let dbP = null;
function db(){
  return dbP || (dbP = new Promise((ok, bad) => {
    const r = indexedDB.open('wongo-audio', 1);
    r.onupgradeneeded = () => { const d = r.result; for(const s of ['chunks', 'books', 'meta']) if(!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
    r.onsuccess = () => ok(r.result); r.onerror = () => { dbP = null; bad(r.error); };
  }));
}
function tx(store, mode, fn){
  return db().then(d => new Promise((ok, bad) => {
    const t = d.transaction(store, mode), r = fn(t.objectStore(store));
    t.oncomplete = () => ok(r && 'result' in r ? r.result : r);
    t.onerror = t.onabort = () => bad(t.error && t.error.name === 'QuotaExceededError' ? new Error('quota') : (t.error || new Error('idb')));
  }));
}
const iget = (s, k) => tx(s, 'readonly', st => st.get(k));
const iput = (s, k, v) => tx(s, 'readwrite', st => st.put(v, k));
const idel = (s, k) => tx(s, 'readwrite', st => st.delete(k));
const ikeys = s => tx(s, 'readonly', st => st.getAllKeys());
const igetMany = (s, keys) => tx(s, 'readonly', st => { const out = new Array(keys.length); keys.forEach((k, i) => { const r = st.get(k); r.onsuccess = () => { out[i] = r.result; }; }); return out; });
const idelMany = (s, keys) => tx(s, 'readwrite', st => { keys.forEach(k => st.delete(k)); return null; });

/* ================= 장 나누기와 만들 차례(plan) ================= */
const textOf = p => p.runs.map(r => r.t).join('');
const isChapP = (p, t) => !!p.chap || (W.chapRe.test(t) && t.length <= 30 && !/[.?!。…⋯”"’'」』]$/.test(t));
const charsOf = items => items.reduce((a, x) => a + (x.t ? x.t.length : 0), 0);
const trimSeps = items => { while(items.length && items[0].kind === 'sep') items.shift(); while(items.length && items[items.length - 1].kind === 'sep') items.pop(); return items; };
/* 장 제목(장으로 표시했거나 「제1장」 꼴)마다 한 장. 장 제목이 없는 원고는 한 덩어리, 2만 자 넘으면 문단 경계에서 1만 5천 자 안팎의 구간으로 */
function chaptersOf(paras, title){
  const out = []; let cur = null;
  const close = () => { if(cur && cur.items.some(x => x.t)) out.push(cur); cur = null; };
  for(const p of paras){
    const t = textOf(p).replace(/\s+/g, ' ').trim(); if(!t) continue;
    if(isChapP(p, t)){ close(); cur = {title: t, items: [{kind: 'h', t}]}; continue; }
    if(!cur) cur = {title: '', items: []};
    if(W.sceneRe.test(t)){ if(cur.items.length && cur.items[cur.items.length - 1].kind !== 'sep') cur.items.push({kind: 'sep'}); continue; }
    cur.items.push({kind: 'p', t});
  }
  close();
  let chs = out;
  if(out.length === 1 && !out[0].items.some(x => x.kind === 'h')){
    const c = out[0];
    if(charsOf(c.items) > SPLIT){
      const parts = []; let acc = [], n = 0;
      for(const it of c.items){ if(n >= PIECE && it.kind === 'p'){ parts.push(acc); acc = []; n = 0; } acc.push(it); n += it.t ? it.t.length : 0; }
      if(acc.length){ if(parts.length && charsOf(acc) < PIECE / 4) parts[parts.length - 1].push(...acc); else parts.push(acc); }
      chs = parts.map((items, i) => ({title: '구간 ' + (i + 1), items}));
    } else c.title = title;
  }
  chs.forEach((c, i) => { c.idx = i; c.title = c.title || '앞부분'; trimSeps(c.items); c.chars = charsOf(c.items); });
  return chs.filter(c => c.items.length);
}
const sigOf = S => [REV, S.voice, Number(S.speed).toFixed(2), S.steps, S.kbps].join('|');
async function sha1(s){ const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); }
/* 묶음 사이 0.3초, 문단 사이 0.6초, 장 제목 뒤 1초, 장면 구분(별표) 1.2초 */
async function planOf(items, S){
  const steps = [];
  for(const it of items){
    if(it.kind === 'sep'){ steps.push({g: 1.2}); continue; }
    chunkText(it.t, LANG === 'ko' || LANG === 'ja' ? 120 : 300).forEach((c, i) => { if(i) steps.push({g: 0.3}); steps.push({t: c}); });
    steps.push({g: it.kind === 'h' ? 1 : 0.6});
  }
  while(steps.length && steps[steps.length - 1].g) steps.pop();
  while(steps.length && steps[0].g) steps.shift();
  const sig = sigOf(S);
  for(const s of steps) if(s.t) s.k = await sha1(sig + '\n' + s.t);
  return {steps, keysSig: await sha1(sig + '\n' + steps.map(s => s.k || 'g' + s.g).join(','))};
}

/* ================= 만들기: 없는 조각만, 그리고 이어 붙이기 ================= */
let status = () => {};
async function makeChunks(steps, S, onStep, stopped){
  const need = steps.filter(s => s.k), have = new Set(await ikeys('chunks')), total = need.length;
  let done = need.filter(s => have.has(s.k)).length;
  onStep(done, total);
  if(done === total) return;
  await loadEngine(t => status(t));
  if(stopped()) throw new Error(CANCEL);
  const style = await getStyle(S.voice), sr = eng.cfg.ae.sample_rate;
  for(const s of need){
    if(have.has(s.k)) continue;
    if(stopped()) throw new Error(CANCEL);
    const t0 = performance.now();
    let f32;
    try{ f32 = await infer(s.t, style, S.steps, S.speed, stopped); }
    catch(e){
      if(e.message === CANCEL || eng.ep !== 'webgpu') throw e;
      status('WebGPU에서 실패해 WASM으로 다시 엽니다…'); await toWasm(t => status(t));
      f32 = await infer(s.t, style, S.steps, S.speed, stopped);
    }
    const m = await toMp3(f32, sr, S.kbps);
    await iput('chunks', s.k, {mp3: await m.arrayBuffer(), secs: f32.length / sr, sr});
    have.add(s.k); done++;
    const cps = s.t.length / Math.max(0.05, (performance.now() - t0) / 1000);
    lsSet('rate', Math.round((lsGet('rate', cps) * 0.7 + cps * 0.3) * 100) / 100);   // 이 기기의 속도(글자/초): 예상 시간에 쓴다
    onStep(done, total);
  }
}
async function assemble(steps, S, tags){
  const keys = steps.filter(s => s.k).map(s => s.k), recs = await igetMany('chunks', keys);
  if(recs.some(r => !r)) throw new Error('missing');
  const sr = (recs[0] && recs[0].sr) || 44100, parts = []; let secs = 0, i = 0;
  if(tags) parts.push(id3(tags));
  for(const s of steps){
    if(s.k){ const r = recs[i++]; parts.push(r.mp3); secs += r.secs; }
    else { parts.push(await silence(s.g, sr, S.kbps)); secs += s.g; }
  }
  return {blob: new Blob(parts, {type: 'audio/mpeg'}), secs};
}

/* ================= 작업: 고른 장들을 차례로 (뒤에서, 끊겨도 이어서) ================= */
const pad = n => String(n).padStart(2, '0');
const safe = s => String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || '원고';
const tagsOf = (data, ch) => ({TIT2: pad(ch.idx + 1) + ' ' + ch.title, TALB: data.title, TRCK: (ch.idx + 1) + '/' + data.total});
const driveName = ch => pad(ch.idx + 1) + ' ' + safe(ch.title) + '.mp3';
const fileName = (title, ch) => safe(title) + ' - ' + pad(ch.idx + 1) + ' ' + safe(ch.title) + '.mp3';
let run = null, paused = null;   // run: 지금 도는 일 {kind:'job'|'listen', stop, data, prog}, paused: 멈춰 둔 작업(meta 'job')
async function upload(msId, title, ch, blob){
  const D = W.Drive && W.Drive.audio;
  if(!D || !D.ready()) return 'off';
  try{ await D.put(msId, ch.idx, title, driveName(ch), blob); return 'ok'; }catch(e){ return 'fail'; }
}
async function runJob(data){
  if(run) return;
  run = {kind: 'job', stop: false, data}; paused = null; setUi();
  const stopped = () => run.stop;
  let made = 0, up = {ok: 0, fail: 0};
  try{
    for(; data.cur < data.chapters.length; data.cur++){
      const ch = data.chapters[data.cur];
      await makeChunks(ch.steps, data.S, (d, n) => { run.prog = {k: data.cur, n: data.chapters.length, d, total: n, ch}; showProg(); }, stopped);
      const {blob, secs} = await assemble(ch.steps, data.S, tagsOf(data, ch));
      const rec = (await iget('books', data.msId)) || {built: {}};
      rec.title = data.title;
      rec.built[ch.idx] = {keysSig: ch.keysSig, secs, size: blob.size, at: Date.now(), title: ch.title};
      await iput('books', data.msId, rec);
      await iput('meta', 'job', Object.assign({}, data, {cur: data.cur + 1}));
      made++;
      status(pad(ch.idx + 1) + ' 「' + ch.title + '」 다 만듦 · ' + fmtTime(secs));
      const u = await upload(data.msId, data.title, ch, blob);
      if(u !== 'off'){ up[u]++; rec.built[ch.idx].drive = u; await iput('books', data.msId, rec); }
      if(!dlg.hidden) renderBook();
    }
    await idel('meta', 'job');
    const msg = '오디오북 ' + made + '장을 다 만들었습니다' + (up.ok ? ' · 드라이브 LWRITE/오디오북에 올렸습니다' : '') + (up.fail ? ' · 드라이브에 못 올린 장 ' + up.fail + '개' : '');
    status(msg + '.');
    if(dlg.hidden) W.notice(msg + '.', '열기', () => { $('#notice').hidden = true; openTts(); });
  }catch(e){
    const left = Object.assign({}, data);
    if(e.message === CANCEL){ paused = left; status('멈췄습니다. 만든 데까지는 저장해 두었고, 「이어 만들기」로 멈춘 데서 이어 갑니다.'); }
    else {
      paused = left; status(errText(e), true);
      if(dlg.hidden) W.notice('오디오북: ' + errText(e), '열기', () => { $('#notice').hidden = true; openTts(); });
    }
  } finally {
    run = null; setUi();
    if(!dlg.hidden) renderBook();
  }
}
async function startJob(data){
  await iput('meta', 'job', data);
  runJob(data);
}
async function listen(items, what){   // 「첫 문장 들어 보기」「고른 부분 듣기」: 창을 닫으면 멈춘다. 만든 조각은 장을 만들 때 다시 쓴다
  if(run) return;
  run = {kind: 'listen', stop: false}; setUi();
  try{
    const S = curS(), {steps} = await planOf(items, S);
    await makeChunks(steps, S, (d, n) => status('들어 볼 소리를 만드는 중 · ' + d + ' / ' + n), () => run.stop);
    const {blob, secs} = await assemble(steps, S);
    status(what + ' · ' + VOICES.find(v => v[0] === S.voice)[1] + ' · ' + fmtTime(secs) + (eng ? ' · ' + (eng.ep === 'webgpu' ? 'WebGPU' : 'WASM') : ''));
    play(blob, what).play().catch(() => {});
  }catch(e){ status(e.message === CANCEL ? '멈췄습니다.' : errText(e), e.message !== CANCEL); }
  finally { run = null; setUi(); }
}

/* ================= 읽을 글(듣기용) ================= */
let lastSel = null;
document.addEventListener('selectionchange', () => {
  const s = getSelection(); if(!s.rangeCount) return;
  const r = s.getRangeAt(0); if(paper.contains(r.commonAncestorContainer)) lastSel = r.cloneRange();
});
const selText = () => lastSel && !lastSel.collapsed && paper.contains(lastSel.startContainer) ? lastSel.toString().trim() : '';
function selItems(){
  const bs = [...paper.children], r = lastSel, raw = [];
  for(const b of bs){
    if(!r.intersectsNode(b)) continue;
    const x = document.createRange(); x.selectNodeContents(b);
    if(b.contains(r.startContainer)) x.setStart(r.startContainer, r.startOffset);
    if(b.contains(r.endContainer)) x.setEnd(r.endContainer, r.endOffset);
    raw.push(x.toString());
  }
  const items = []; let n = 0;
  for(const s of raw){
    const t = s.replace(/\s+/g, ' ').trim(); if(!t) continue;
    if(W.sceneRe.test(t)){ items.push({kind: 'sep'}); continue; }
    if(n + t.length > LISTEN_MAX){ if(!n) items.push({kind: 'p', t: t.slice(0, LISTEN_MAX)}); break; }
    items.push({kind: 'p', t}); n += t.length;
  }
  return trimSeps(items);
}
function firstSentence(){
  const bs = [...paper.children]; let i = 0;
  if(lastSel && paper.contains(lastSel.startContainer)){ const n = lastSel.startContainer; i = n === paper ? Math.min(lastSel.startOffset, bs.length - 1) : Math.max(0, bs.findIndex(b => b === n || b.contains(n))); }
  for(const b of bs.slice(i).concat(bs.slice(0, i))){ const t = b.textContent.replace(/\s+/g, ' ').trim(); if(t && !W.sceneRe.test(t)) return chunkText(t, 120)[0]; }
  return '';
}

/* ================= 창 ================= */
const dlg = $('#ttsDlg');
let view = null, audioUrl = null;
const fmtTime = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? h + '시간 ' + m + '분' : m ? m + '분 ' + x + '초' : x + '초'; };
const fmtEta = s => s < 60 ? '1분 안' : '약 ' + fmtTime(Math.ceil(s / 60) * 60).replace(/ 0초$/, '');
const rate = () => lsGet('rate', 500 / 60);   // 잰 적이 없으면 1분에 500자
function errText(e){
  const m = e && e.message || '';
  if(m === 'ort') return '음성 엔진(onnxruntime)을 받지 못했습니다. 인터넷에 연결된 상태에서 다시 해 보세요.';
  if(m === 'net' || /^http/.test(m)) return '목소리 모델을 받지 못했습니다(' + (e.path || '') + ' · ' + m + '). 인터넷 연결을 확인하고 다시 해 보세요. 받은 파일은 남아 있어 이어서 받습니다.';
  if(m === 'quota') return '기기 저장 공간이 모자랍니다. 다 들은 원고의 소리를 지우거나 공간을 비운 뒤 이어 만드세요.';
  if(m === 'lame') return 'MP3를 만드는 부품을 받지 못했습니다. 인터넷에 연결된 상태에서 한 번 열어 주세요.';
  if(m === 'missing') return '저장해 둔 소리 조각 일부가 없어 다시 만들어야 합니다.';
  return '목소리를 만들다 멈췄습니다: ' + m;
}
function say(t, err){ const m = $('#ttsMsg'); m.textContent = t; m.classList.toggle('err', !!err); }
status = (t, err) => { say(t, err); if(run && run.kind === 'job') $('#ttsChipT').textContent = '오디오북 · ' + t; };
const curS = () => ({voice: $('#ttsVoice').value, speed: Number($('#ttsSpeed').value) || 1.05, steps: lsGet('steps', 8), kbps: KBPS});
function showProg(){
  const p = run && run.prog; if(!p) return;
  const left = p.ch ? (p.total - p.d) * (p.ch.chars / Math.max(1, p.total)) / rate() : 0;
  const rest = run.data.chapters.slice(run.data.cur + 1).reduce((a, c) => a + c.chars, 0) / rate();
  const t = pad(p.ch.idx + 1) + ' 「' + p.ch.title + '」 ' + p.d + ' / ' + p.total + ' 묶음' + (p.d < p.total ? ' · 이 장 ' + fmtEta(left) : '') + (p.n > 1 ? ' · 장 ' + (p.k + 1) + ' / ' + p.n + (rest ? ' · 남은 장 ' + fmtEta(rest) : '') : '') + (eng ? ' · ' + (eng.ep === 'webgpu' ? 'WebGPU' : 'WASM') : '');
  say('만드는 중 · ' + t);
  $('#ttsChipT').textContent = '오디오북 ' + pad(p.ch.idx + 1) + '장 ' + p.d + '/' + p.total + (p.n > 1 ? ' (' + (p.k + 1) + '/' + p.n + '장)' : '');
  if(!dlg.hidden) markRows();
}
function setUi(){
  const job = run && run.kind === 'job', busy = !!run;
  $('#ttsChip').hidden = !dlg.hidden || !(job || paused);
  if(job){ $('#ttsChipOpen').textContent = '열기'; $('#ttsChipStop').textContent = '멈추기'; }
  else if(paused){ $('#ttsChipT').textContent = '오디오북 멈춤 · 「' + paused.title + '」 ' + pad(paused.chapters[paused.cur].idx + 1) + '장부터'; $('#ttsChipOpen').textContent = '이어 만들기'; $('#ttsChipStop').textContent = '그만두기'; }
  $('#ttsStop').hidden = !busy; $('#ttsResume').hidden = busy || !paused; $('#ttsQuit').hidden = busy || !paused;
  $('#ttsVoice').disabled = busy; $('#ttsSpeed').disabled = busy;
  document.querySelectorAll('[data-tstep]').forEach(b => b.disabled = busy);
  $('#ttsTry').disabled = busy; $('#ttsSel').disabled = busy || !selText();
  $('#ttsTitle').disabled = busy; $('#ttsAddIn').disabled = busy; $('#ttsAddDrv').disabled = busy; $('#ttsAddMs').disabled = busy; $('#ttsLast').disabled = busy; $('#ttsAll').disabled = busy;
  document.querySelectorAll('#ttsWorks input').forEach(x => { x.disabled = busy; });
  updateGo();
}
function updateGo(){
  const g = $('#ttsGo'), picked = view ? view.chs.filter(c => c.pick) : [];
  const secs = picked.reduce((a, c) => a + c.needChars, 0) / rate();
  g.disabled = !!run || !picked.length;
  g.textContent = picked.length ? '고른 장 만들기 (' + picked.length + '장' + (secs > 0 ? ' · ' + fmtEta(secs) : '') + ')' : '고른 장 만들기';
}
function play(blob, what){
  const a = $('#ttsAudio'); if(audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(blob); a.src = audioUrl; $('#ttsResult').hidden = false; $('#ttsNow').textContent = what;
  return a;
}
/* ================= 책: 한 편이든 여러 편이든, 어떤 파일이든 =================
   docs는 전자책 창과 같은 작품들(books.js). 한 편이면 전처럼 그 원고의 오디오북(번호 = 원고 id), 파일이나 여러 편이면 번호 = 책 제목의 SHA-1.
   여러 편이나 파일로 짠 책은 meta 'src'에 하나 남겨 두어, 나중에 「지난번 책」으로 나머지 장을 이어 만든다(원고는 번호만 두고 열 때 새로 읽음) */
const B = window.__books;
let book = {docs: [], title: ''}, drawN = 0;
const many = () => book.docs.length > 1;
const bookTitle = () => (many() ? book.title.trim() : book.docs[0] ? book.docs[0].name : '') || '제목 없는 책';
const bookId = async () => !many() && book.docs[0] && book.docs[0].ms ? book.docs[0].ms : 'bk-' + (await sha1(bookTitle())).slice(0, 24);
function bookChapters(){
  if(!many()) return book.docs[0] ? chaptersOf(book.docs[0].paras, bookTitle()) : [];
  const out = [];
  for(const d of book.docs){
    const name = d.name.trim() || d.stem, chs = chaptersOf(d.paras, name); if(!chs.length) continue;
    const f = chs[0].items[0];   // 작품이 바뀌는 것이 들리게 작품 제목을 먼저 읽는다(첫 줄이 제목이면 그 줄을 제목으로)
    if(f.t && B.same(f.t, name)) f.kind = 'h'; else chs[0].items.unshift({kind: 'h', t: name});
    chs[0].chars = charsOf(chs[0].items);
    if(chs.length > 1) chs.forEach(c => { c.title = B.same(c.title, name) ? name : name + ' · ' + c.title; }); else chs[0].title = name;
    out.push(...chs);
  }
  out.forEach((c, i) => { c.idx = i; });
  return out;
}
const saveSrc = id => iput('meta', 'src', {id, title: book.title, name: bookTitle(), docs: book.docs.map(d => d.ms ? {ms: d.ms, name: d.name} : {key: d.key, stem: d.stem, name: d.name, title: d.title, first: d.first, from: d.from, paras: d.paras})}).catch(() => {});
async function readMs(docs){   // 원고는 지금 글로 다시 읽는다. 지운 원고는 빠진다
  const out = [];
  for(const d of docs){ if(!d.ms){ out.push(d); continue; } const x = await B.msDoc(d.ms); if(x){ x.name = docs.length > 1 ? d.name : x.title; out.push(x); } }
  return out;
}
async function loadSrc(src){ book = {title: src.title, docs: await readMs(src.docs)}; }
function drawBook(){
  B.drawWorks($('#ttsWorks'), book.docs, () => !!run, rerender, () => { drawBook(); renderBook(); });
  $('#ttsTitleBox').hidden = !many();
  if($('#ttsTitle').value !== book.title) $('#ttsTitle').value = book.title;
  setUi();
}
async function addWorks(docs){
  if(run || !docs.length) return;
  const was = book.docs.length;
  docs.forEach(d => { d.name = was + docs.length > 1 ? B.workName(d) : (d.title || d.stem); });
  book.docs.push(...docs); drawBook(); await renderBook();
}
async function renderBook(){
  const my = ++drawN, S = curS(), title = bookTitle(), id = await bookId(), chs = bookChapters(), c = {id};
  if(book.docs.length && (many() || !book.docs[0].ms) && (!many() || book.title.trim())) await saveSrc(id);
  const [rec, keys] = await Promise.all([iget('books', c.id).catch(() => null), ikeys('chunks').catch(() => [])]);
  const have = new Set(keys), old = view ? view.chs : [];
  for(const ch of chs){
    Object.assign(ch, await planOf(ch.items, S));
    const ks = ch.steps.filter(s => s.k), miss = ks.filter(s => !have.has(s.k));
    ch.total = ks.length; ch.have = ks.length - miss.length; ch.needChars = miss.reduce((a, s) => a + s.t.length, 0);
    ch.built = rec && rec.built ? rec.built[ch.idx] : null; ch.done = !!(ch.built && ch.built.keysSig === ch.keysSig && !miss.length);
    const o = old.find(x => x.title === ch.title && x.chars === ch.chars) || old.find(x => x.idx === ch.idx && x.title === ch.title); ch.pick = o ? o.pick && !(ch.done && !o.done) : chs.length === 1 && !ch.done;   // 여러 장이면 작가가 고른 것만. 창을 연 동안만 기억(다 만들면 풀림)
  }
  if(my !== drawN) return;   // 그사이 다시 그리기 시작했으면 이 판은 버린다
  view = {msId: c.id, title, chs, S};
  $('#ttsSum').textContent = chs.length ? chs.length + '개 · ' + chs.reduce((a, x) => a + x.chars, 0).toLocaleString() + '자 · 다 만든 장 ' + chs.filter(x => x.done).length + '개' : '읽을 글을 위에서 더해 주세요';
  const ol = $('#ttsChaps'); ol.innerHTML = '';
  for(const ch of chs){
    const li = document.createElement('li'); li.dataset.i = ch.idx;
    li.innerHTML = '<label class="tts-ck"><input type="checkbox"></label><div class="tts-ct"><b></b><small class="hint"></small></div><span class="tts-cb"><button type="button" class="ghost" data-a="play" title="듣기" aria-label="듣기">▶</button><button type="button" class="ghost" data-a="get" title="이 기기로 받기" aria-label="받기">⤓</button><button type="button" class="ghost" data-a="up" title="드라이브에 다시 올리기" aria-label="드라이브에 다시 올리기">☁</button></span>';
    const ck = li.querySelector('input'); ck.checked = ch.pick; ck.setAttribute('aria-label', ch.title + ' 고르기');
    ck.onchange = () => { ch.pick = ck.checked; $('#ttsAll').checked = chs.every(x => x.pick); updateGo(); };
    li.querySelector('b').textContent = pad(ch.idx + 1) + ' ' + ch.title;
    li.querySelector('[data-a="play"]').onclick = () => chAct(ch, 'play');
    li.querySelector('[data-a="get"]').onclick = () => chAct(ch, 'get');
    li.querySelector('[data-a="up"]').onclick = () => chAct(ch, 'up');
    ol.appendChild(li);
  }
  $('#ttsAll').checked = !!chs.length && chs.every(x => x.pick);
  const D = W.Drive && W.Drive.audio;
  $('#ttsDrv').textContent = D && D.ready() ? '다 만든 장은 내 드라이브 LWRITE/오디오북/「' + title + '」 폴더에 저절로 올라갑니다.' : '드라이브에 연결하면 다 만든 장이 내 드라이브 LWRITE/오디오북 폴더에 저절로 올라가 휴대폰에서도 들을 수 있습니다.';
  markRows(); updateGo();
}
function markRows(){
  if(!view) return;
  const job = run && run.kind === 'job' && run.data.msId === view.msId ? run.data : null, pz = !run && paused && paused.msId === view.msId ? paused : null;
  for(const li of $('#ttsChaps').children){
    const ch = view.chs[li.dataset.i], small = li.querySelector('small'); if(!ch) continue;
    const inJob = job && job.chapters.slice(job.cur).find(c => c.idx === ch.idx), inPz = pz && pz.chapters.slice(pz.cur).find(c => c.idx === ch.idx);
    let st;
    if(inJob && job.chapters[job.cur].idx === ch.idx && run.prog) st = '만드는 중 · ' + run.prog.d + ' / ' + run.prog.total + ' 묶음';
    else if(inJob) st = '차례 기다림';
    else if(ch.done) st = '다 만듦 · ' + fmtTime(ch.built.secs) + ' · ' + mb(ch.built.size) + (ch.built.drive === 'ok' ? ' · 드라이브에 올림' : ch.built.drive === 'fail' ? ' · 드라이브에 못 올림' : '');
    else if(inPz) st = '멈춤 · ' + ch.have + ' / ' + ch.total + ' 묶음 · 「이어 만들기」로';
    else if(ch.built) st = '원고나 설정이 바뀜 · 다시 만들 묶음 ' + (ch.total - ch.have) + '개 · ' + fmtEta(ch.needChars / rate());
    else if(ch.have) st = '만들다 멈춤 · ' + ch.have + ' / ' + ch.total + ' 묶음 · 남은 ' + fmtEta(ch.needChars / rate());
    else st = '안 만듦 · ' + fmtEta(ch.needChars / rate());
    small.textContent = ch.chars.toLocaleString() + '자 · ' + st;
    li.querySelector('[data-a="play"]').hidden = !ch.done; li.querySelector('[data-a="get"]').hidden = !ch.done;
    li.querySelector('[data-a="up"]').hidden = !(ch.done && ch.built.drive === 'fail');
    li.querySelector('input').disabled = !!run;
  }
}
async function chAct(ch, a){
  try{
    const data = {title: view.title, total: view.chs.length};
    const {blob} = await assemble(ch.steps, view.S, tagsOf(data, ch));
    if(a === 'play') play(blob, pad(ch.idx + 1) + ' 「' + ch.title + '」').play().catch(() => {});
    else if(a === 'get') W.download(fileName(view.title, ch), blob);
    else {
      say('드라이브에 올리는 중…');
      const u = await upload(view.msId, view.title, ch, blob), rec = (await iget('books', view.msId)) || {built: {}};
      if(rec.built[ch.idx]){ rec.built[ch.idx].drive = u; await iput('books', view.msId, rec); }
      say(u === 'ok' ? '드라이브에 올렸습니다.' : u === 'off' ? '드라이브에 연결돼 있지 않습니다.' : '드라이브에 올리지 못했습니다. 잠시 뒤 다시 해 보세요.', u === 'fail');
      renderBook();
    }
  }catch(e){ say(errText(e), true); }
}
/* fresh: 저장 메뉴에서 열 때. 지금 원고로 시작한다. 아니면(아래 띠·알림에서) 만들고 있던 책을 보인다 */
async function openTts(fresh){
  W.closePops(); if(W.narrow()) $('#app').classList.remove('drawer');
  const j = run && run.kind === 'job' ? run.data : null, src = await iget('meta', 'src').catch(() => null), c = W.cur();
  if(!j || !book.docs.length){
    const of = j || (!fresh && paused), keep = !fresh && !of && book.docs.length;
    if(keep) book.docs = await readMs(book.docs);
    else if(of && src && src.id === of.msId) await loadSrc(src);
    else { const d = await B.msDoc(of && await W.DB.get(of.msId) ? of.msId : c ? c.id : ''); if(d) d.name = d.title; book = {docs: d ? [d] : [], title: ''}; }
  }
  const now = await bookId();
  $('#ttsLastBox').hidden = !src || src.id === now || !!j;
  if(src){ $('#ttsLast').textContent = '지난번 책 「' + src.name + '」 이어서'; $('#ttsLast').onclick = async () => { if(run) return; await loadSrc(src); $('#ttsLastBox').hidden = true; view = null; drawBook(); renderBook(); }; }
  dlg.hidden = false; view = null; drawBook(); B.fillMsSelect($('#ttsAddMs'), addWorks).then(setUi);
  if(!run){
    $('#ttsVoice').value = lsGet('voice', 'F1');
    $('#ttsSpeed').value = lsGet('speed', 1.05); $('#ttsSpeedV').textContent = Number($('#ttsSpeed').value).toFixed(2) + '배';
    const st = lsGet('steps', 8); document.querySelectorAll('[data-tstep]').forEach(b => { const on = Number(b.dataset.tstep) === st; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }
  await renderBook();
  if(run && run.kind === 'job') showProg();
  else if(!run) say(paused ? '멈춘 작업이 있습니다 · 「' + paused.title + '」 ' + pad(paused.chapters[paused.cur].idx + 1) + '장부터. 「이어 만들기」를 누르면 멈춘 데서 이어 갑니다.' : eng ? '목소리 모델이 열려 있습니다 · ' + (eng.ep === 'webgpu' ? 'WebGPU' : 'WASM(느림)') : (await haveModel()) ? '목소리 모델이 이 기기에 있습니다.' : '처음 한 번 목소리 모델(수백 MB)을 받아 이 기기에 둡니다. 와이파이에서 하세요. 원고 글은 기기 밖으로 나가지 않습니다.');
  $('#ttsDrop').hidden = !(await haveModel());
  try{ const e = navigator.storage && await navigator.storage.estimate(); $('#ttsUse').textContent = e && e.usage ? '이 앱이 기기에 쓰는 공간 약 ' + mb(e.usage) : ''; }catch(e){}
}
function closeTts(){ if(run && run.kind === 'listen') run.stop = true; dlg.hidden = true; $('#ttsAudio').pause(); setUi(); }
$('#pubTts').onclick = () => openTts(true);
$('#ttsAddIn').onchange = async () => { const fs = [...$('#ttsAddIn').files]; $('#ttsAddIn').value = ''; if(fs.length) addWorks(await B.readDocs(fs)); };
$('#ttsAddDrv').onclick = () => { if(!run) W.Drive.pickWork(async fs => addWorks(await B.readDocs(fs))); };
$('#ttsTitle').oninput = () => { book.title = $('#ttsTitle').value; say(''); rerender(); };
$('#ttsClose').onclick = closeTts;
dlg.addEventListener('click', e => { if(e.target === dlg) closeTts(); });
let reT = null;
const rerender = () => { clearTimeout(reT); reT = setTimeout(() => { if(!dlg.hidden && !run) renderBook(); }, 300); };
document.querySelectorAll('[data-tstep]').forEach(b => b.onclick = () => { lsSet('steps', Number(b.dataset.tstep)); document.querySelectorAll('[data-tstep]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); }); rerender(); });
$('#ttsVoice').onchange = () => { lsSet('voice', $('#ttsVoice').value); rerender(); };
$('#ttsSpeed').oninput = () => { const v = Number($('#ttsSpeed').value); $('#ttsSpeedV').textContent = v.toFixed(2) + '배'; lsSet('speed', v); rerender(); };
$('#ttsAll').onchange = () => { if(!view) return; view.chs.forEach(c => c.pick = $('#ttsAll').checked); [...$('#ttsChaps').querySelectorAll('input')].forEach(x => x.checked = $('#ttsAll').checked); updateGo(); };
const stopRun = () => { if(run){ run.stop = true; status('멈추는 중… 지금 묶음을 마치면 멈춥니다.'); } };
$('#ttsStop').onclick = stopRun;
$('#ttsResume').onclick = () => { if(paused && !run) runJob(paused); };
$('#ttsQuit').onclick = async () => { if(run) return; paused = null; await idel('meta', 'job').catch(() => {}); setUi(); say('멈춘 작업을 그만두었습니다. 만들어 둔 묶음은 남아 있어 다시 고르면 그대로 씁니다.'); markRows(); };
$('#ttsChipOpen').onclick = () => { if(!run && paused) runJob(paused); else openTts(); };
$('#ttsChipStop').onclick = () => { if(run) stopRun(); else $('#ttsQuit').onclick(); };
$('#ttsGo').onclick = async () => {
  if(run || !view) return;
  const picked = view.chs.filter(c => c.pick); if(!picked.length) return;
  if(many() && !book.title.trim()){ say('책 제목을 적어 주세요. 드라이브 폴더와 파일 이름에 들어갑니다.', true); $('#ttsTitle').focus(); return; }
  if(view.title !== bookTitle()) await renderBook();   // 제목을 고치고 바로 눌렀을 때
  startJob({msId: view.msId, title: view.title, S: view.S, total: view.chs.length, cur: 0, at: Date.now(),
    chapters: picked.map(c => ({idx: c.idx, title: c.title, steps: c.steps, keysSig: c.keysSig, chars: c.chars}))});
};
$('#ttsTry').onclick = () => { const c = W.cur(), own = c && book.docs.some(d => d.ms === c.id), it = !own && view && view.chs[0] && view.chs[0].items.find(x => x.kind === 'p'), t = own ? firstSentence() : it ? chunkText(it.t, 120)[0] : ''; if(t) listen([{kind: 'p', t}], '첫 문장'); };
$('#ttsSel').onclick = () => { if(selText()) listen(selItems(), '고른 부분'); };
document.addEventListener('selectionchange', () => { if(!dlg.hidden) $('#ttsSel').disabled = !!run || !selText(); });
window.addEventListener('beforeunload', e => { if(run && run.kind === 'job'){ e.preventDefault(); e.returnValue = ''; } });   // 만드는 중에 탭을 닫거나 새로 고치면 한 번 묻는다
$('#ttsDrop').onclick = async () => {
  if(run) return;
  const b = $('#ttsDrop');
  if(!b.classList.contains('arm')){ b.classList.add('arm'); b.textContent = '한 번 더 누르면 지웁니다'; setTimeout(() => { b.classList.remove('arm'); b.textContent = '목소리 모델 지우기'; }, 3000); return; }
  await caches.delete(CACHE); eng = null; for(const k in styles) delete styles[k];
  b.classList.remove('arm'); b.textContent = '목소리 모델 지우기'; b.hidden = true;
  say('목소리 모델을 지웠습니다. 다음에 만들 때 다시 받습니다. 만들어 둔 소리는 그대로입니다.');
};
$('#ttsWipe').onclick = async () => {   // 이 원고의 만든 소리(조각·장 기록)만 지운다
  if(run || !view) return;
  const b = $('#ttsWipe');
  if(!b.classList.contains('arm')){ b.classList.add('arm'); b.textContent = '한 번 더 누르면 이 책의 소리를 지웁니다'; setTimeout(() => { b.classList.remove('arm'); b.textContent = '이 책의 만든 소리 지우기'; }, 3000); return; }
  const keys = view.chs.flatMap(c => c.steps.filter(s => s.k).map(s => s.k));
  await idelMany('chunks', keys); await idel('books', view.msId);
  if(paused && paused.msId === view.msId){ paused = null; await idel('meta', 'job').catch(() => {}); }
  b.classList.remove('arm'); b.textContent = '이 책의 만든 소리 지우기';
  say('이 책의 만든 소리를 지웠습니다(지금 목소리·빠르기·품질로 만든 것). 드라이브에 올린 파일은 그대로입니다.');
  renderBook(); setUi();
};
/* 앱을 열 때 멈춰 둔 작업이 있으면 화면 아래에 「이어 만들기」 */
iget('meta', 'job').then(j => { if(j && !run && j.chapters && j.cur < j.chapters.length){ paused = j; setUi(); } }).catch(() => {});
window.__tts = {forgetSrc: () => idel('meta', 'src').catch(() => {}), chaptersOf, chunkText, prep, planOf, assemble, toMp3};
})();
