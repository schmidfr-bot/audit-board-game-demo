// Music and sound effects for the board (Web Audio).
// - One switch for all sound, shared with Dana's recorded voice (localStorage 'auditSound').
// - Nothing plays until the learner's first tap or key press, which is also what browsers and LMS frames require.
// - The music fades out under anything with a voice (the evidence video, the meeting with Dana) and comes back after.
// Files are in assets/audio/ (made once with ElevenLabs; see assets/audio/README.md).

// ---- volumes: 0 = silent, 1 = full. Tune here. ----
export const VOLUME = {
  master: 1.0,
  music: 0.12,      // background loop on the board
  steps: 0.07,      // footsteps while the auditor walks
  arrive: 0.26,      // chime when the auditor reaches a step
  right: 0.3,      // correct answer
  wrong: 0.22,      // wrong answer
  door: 0.3,       // Dana's sliding office door
  finish: 0.33,      // flourish at the end-of-day debrief
};
const FADE = 1.2;                  // seconds for the music to fade down or back up
const DIR = 'assets/audio/';
const FILES = { music: 'music-loop.mp3', steps: 'footsteps.mp3', arrive: 'arrive.mp3', right: 'right.mp3', wrong: 'wrong.mp3', door: 'door.mp3', finish: 'finish.mp3' };
const KEY = 'auditSound';
const MUSIC_LOOP = [1.0, 85.705873];   // seconds; the file runs past the end so the loop has no gap (30 bars at 85 BPM)

let ctx = null, master = null, musicGain = null, musicSrc = null, stepsGain = null, stepsSrc = null;
const buffers = {};
const quiet = new Set();           // reasons the music is faded down right now ('video', 'meeting', ...)
let on = localStorage.getItem(KEY) !== 'off';
let walking = false;

function setup() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = on ? VOLUME.master : 0; master.connect(ctx.destination);
  musicGain = ctx.createGain(); musicGain.gain.value = 0; musicGain.connect(master);
  stepsGain = ctx.createGain(); stepsGain.gain.value = 0; stepsGain.connect(master);
  for (const [k, f] of Object.entries(FILES)) {
    fetch(DIR + f).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
      .then((b) => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej)))
      .then((buf) => { buffers[k] = buf; if (k === 'music') startMusic(); if (k === 'steps' && walking) startSteps(); })
      .catch(() => {});                          // a missing file just means that sound is skipped
  }
}

// The first tap or key press anywhere unlocks audio and starts the music.
function unlock() {
  setup();
  if (ctx && ctx.state === 'suspended' && !document.hidden) ctx.resume().catch(() => {});
}
['pointerdown', 'keydown', 'touchend'].forEach((e) => window.addEventListener(e, unlock, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
});

function ramp(param, to, secs = FADE) {
  const t = ctx.currentTime;
  param.cancelScheduledValues(t);
  param.setValueAtTime(param.value, t);
  param.linearRampToValueAtTime(to, t + secs);
}
function musicTarget() { return quiet.size ? 0 : VOLUME.music; }

function startMusic() {
  if (musicSrc || !buffers.music) return;
  musicSrc = ctx.createBufferSource();
  musicSrc.buffer = buffers.music; musicSrc.loop = true;
  musicSrc.loopStart = MUSIC_LOOP[0]; musicSrc.loopEnd = MUSIC_LOOP[1];   // seamless loop points inside the file
  musicSrc.connect(musicGain); musicSrc.start();
  ramp(musicGain.gain, musicTarget(), 2.5);      // gentle fade-in the first time
}

// Fade the music out while something with a voice plays; call again with false to bring it back.
export function quietMusic(reason, isQuiet = true) {
  if (isQuiet) quiet.add(reason); else quiet.delete(reason);
  if (ctx && musicSrc) ramp(musicGain.gain, musicTarget());
}

export function sfx(name) {
  if (window.__sfxLog) window.__sfxLog.push(name);
  if (!on || !ctx || !buffers[name] || ctx.state !== 'running') return;
  const s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = buffers[name]; g.gain.value = VOLUME[name] ?? 0.4;
  s.connect(g); g.connect(master); s.start();
}

function startSteps() {
  if (stepsSrc || !ctx || !buffers.steps) return;
  stepsSrc = ctx.createBufferSource();
  stepsSrc.buffer = buffers.steps; stepsSrc.loop = true;
  stepsSrc.connect(stepsGain);
  stepsSrc.start(0, Math.random() * buffers.steps.duration);   // start mid-loop so it doesn't sound identical every walk
  ramp(stepsGain.gain, VOLUME.steps, 0.15);
}
export function footsteps(isWalking) {
  walking = isWalking;
  if (!ctx) return;
  if (isWalking) startSteps();
  else if (stepsSrc) {
    const s = stepsSrc; stepsSrc = null;
    ramp(stepsGain.gain, 0, 0.25);
    s.stop(ctx.currentTime + 0.3);
  }
}

// ---- the one sound switch (also used by Dana's voice in js/roleplay.js) ----
export const sound = {
  get on() { return on; },
  set(v) {
    on = !!v;
    localStorage.setItem(KEY, on ? 'on' : 'off');
    if (ctx) ramp(master.gain, on ? VOLUME.master : 0, 0.3);
    window.dispatchEvent(new CustomEvent('auditsound', { detail: { on } }));
  },
  toggle() { this.set(!on); return on; },
};

// A speaker button. Any number can exist; they all stay in sync.
const ICON_ON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16.5 9.5l5 5M21.5 9.5l-5 5"/></svg>';
export function soundButton(btn) {
  const label = () => {
    btn.innerHTML = (on ? ICON_ON : ICON_OFF) + `<span>${on ? 'Sound on' : 'Sound off'}</span>`;
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Turn sound off' : 'Turn sound on';
  };
  label();
  btn.addEventListener('click', () => { unlock(); sound.toggle(); });
  window.addEventListener('auditsound', label);
  return btn;
}

// test hook (?fast only)
if (new URLSearchParams(location.search).has('fast')) {
  window.__audio = () => ({ ctx: ctx && ctx.state, loaded: Object.keys(buffers), quiet: [...quiet], music: musicGain && +musicGain.gain.value.toFixed(3), walking: !!stepsSrc, on });
  window.__sfxLog = [];
}
