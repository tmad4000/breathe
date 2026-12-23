import { makeSequence, phaseAt, levelAt } from './sequence.js';

const clock = ms => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');

function paint(canvas, plan, ms, preview = false) {
  const w = canvas.clientWidth, h = canvas.clientHeight, scale = devicePixelRatio || 1;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * scale)) canvas.width = Math.round(w * scale);
  if (canvas.height !== Math.round(h * scale)) canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const x0 = w * .44, height = Math.max(1, Math.min(h - 32, w * .38));
  const y = t => h / 2 + height * (.5 - levelAt(plan, t));
  const windowMs = Math.min(15500, Math.max(6500, w * 17));
  const time = x => preview ? x / w * plan.duration : ms + (x - x0) * windowMs / w;
  const gradient = ctx.createLinearGradient(0, 0, w, 0);
  const tint = t => t < 19000 ? '#83e3d2' : t < 29000 ? '#96cbff' : t < 39880 ? '#d1b3ff' : '#ffc48a';
  for (let i = 0; i <= 32; i++) gradient.addColorStop(i / 32, tint(time(i * w / 32)));
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let x = 0; x <= w; x += preview ? .25 : 1) ctx.lineTo(x, y(time(x)));
  ctx.strokeStyle = gradient;
  ctx.lineWidth = preview ? 1.6 : 3;
  ctx.globalAlpha = preview ? .95 : .42;
  ctx.stroke();
  ctx.globalAlpha = 1;
  if (preview) return;
  ctx.save();
  const clip = new Path2D();
  clip.rect(0, 0, x0, h);
  ctx.clip(clip);
  ctx.shadowBlur = 12;
  ctx.shadowColor = tint(ms);
  ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x0, y(ms), 7, 0, 2 * Math.PI);
  ctx.fillStyle = '#0b161d';
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}

// A rising intake and a falling, more sharply accented out-breath. Keep
// both halves audible on small speakers, even at four cues per second.
export function playBreath(ctx, phase, at = ctx.currentTime) {
  if (phase.cue === 'Ready' || phase.cue === 'Hold') return;
  const inhale = phase.cue === 'Inhale', pulse = phase.step === 3;
  const duration = (phase.end - phase.start) / 1000 * (pulse ? .72 : .96);
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(inhale ? 1050 : 1750, at);
  filter.frequency.exponentialRampToValueAtTime(inhale ? 2400 : 720, at + duration);
  const air = ctx.createGain(), level = inhale ? .20 : .25;
  air.gain.setValueAtTime(0, at);
  air.gain.linearRampToValueAtTime(level, at + Math.min(inhale ? .65 : .16, duration * (inhale ? .48 : .14)));
  air.gain.linearRampToValueAtTime(level * .70, at + duration * .72);
  air.gain.linearRampToValueAtTime(0, at + duration);
  source.connect(filter).connect(air).connect(ctx.destination);
  // A short pitch change marks the turn independently of the air sound.
  const tone = ctx.createOscillator(), accent = ctx.createGain();
  const length = Math.min(.40, duration * .85);
  tone.frequency.setValueAtTime(inhale ? 540 : 440, at);
  tone.frequency.exponentialRampToValueAtTime(inhale ? 610 : 365, at + length);
  accent.gain.setValueAtTime(0, at);
  accent.gain.linearRampToValueAtTime(pulse ? .023 : .041, at + length * .20);
  accent.gain.linearRampToValueAtTime(0, at + length);
  tone.connect(accent).connect(ctx.destination);
  source.start(at);
  tone.start(at);
  tone.stop(at + length);
  return { stop() { source.stop(); tone.stop(); } };
}

export function mountSequence({ audio, audible, chime, save, restoreTitle, refresh }) {
  const $ = id => document.getElementById('sequence' + id);
  const dialog = $(''), reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let plan, start, offset, phase, frame, lock, source, muted, ctx, startedAt;
  let skippedBreaths;
  const progress = () => Math.min(plan.duration, performance.now() - start + offset);
  function preview() {
    plan = makeSequence($('Hold').checked);
    $('Length').textContent = clock(Math.ceil(plan.duration / 1000) * 1000) + ' · One round · Fixed duration';
    paint($('Preview'), plan, 0, true);
  }
  function open({ hold } = {}) {
    if (typeof hold === 'boolean') $('Hold').checked = hold;
    else if (!$('Intro').hidden) return;
    $('Intro').hidden = false;
    $('End').hidden = true;
    $('Start').textContent = 'Start sequence';
    document.body.classList.add('sequence-preview');
    refresh();
    preview();
    $('Title').focus({preventScroll:true});
  }
  function close() {
    if ($('Intro').hidden || dialog.open) return;
    $('Intro').hidden = true;
    document.body.classList.remove('sequence-preview');
    refresh();
    if (new URLSearchParams(location.search).get('sequence') === 'accelerating') {
      const url = new URL(location.href);
      url.searchParams.delete('sequence');
      history.replaceState(history.state, '', url);
    }
    if (!$('Btn').hidden) $('Btn').focus({preventScroll:true});
  }
  function finish(complete = false) {
    if (!phase) return;
    cancelAnimationFrame(frame);
    source?.stop();
    lock?.release().catch(() => {});
    lock = null;
    const elapsed = complete ? plan.duration : progress();
    const breaths = (phaseAt(plan, elapsed)?.breaths ?? plan.breaths) - skippedBreaths;
    phase = null;
    if (complete && !muted) chime();
    $('Player').hidden = true;
    $('End').hidden = false;
    $('Result').textContent = complete ? 'Round complete' : 'Sequence stopped';
    $('Stats').textContent = clock(Math.round((elapsed - offset) / 1000) * 1000) + ' · ' + breaths + ' guided breaths';
    $('Start').textContent = 'Start again';
    if (dialog.open) dialog.close();
    restoreTitle();
    $('Done').focus({preventScroll:true});
    if (complete || elapsed - offset >= 10000) {
      save({ startedAt, mode: 'guide', durationS: (elapsed - offset) / 1000, breaths,
        sequence: 'Accelerating breath', complete, hold: $('Hold').checked, skippedMs: offset,
        avgBpm: null, trend: [], breathTimes: [] });
    }
  }
  function tick() {
    const ms = progress(), next = phaseAt(plan, ms);
    if (!next) return finish(true);
    if (phase !== next) {
      phase = next;
      const { step, name, total, count, cue, hint } = phase;
      $('Step').textContent = step ? 'Step ' + step + ' · ' + name : 'Get ready';
      $('Hint').textContent = hint;
      const word = step === 3 ? 'Nasal pulses' : cue;
      if ($('Cue').textContent !== word) $('Cue').textContent = word;
      $('Skip').disabled = step === 6;
      $('Skip').textContent = step === 5 ? 'Release now' : 'Skip stage';
      if (total > 1) $('Count').textContent = count + ' / ' + total;
      source?.stop();
      source = !muted && ctx?.state === 'running' ? playBreath(ctx, phase) : null;
    }
    if (phase.total === 1) {
      const remaining = Math.ceil((phase.end - ms) / 1000) + ' s';
      if ($('Count').textContent !== remaining) $('Count').textContent = remaining;
    }
    const time = clock(Math.ceil((plan.duration - ms) / 1000) * 1000);
    if ($('Time').textContent !== time) $('Time').textContent = time;
    $('Progress').value = ms;
    paint($('Wave'), plan, ms, reduced.matches);
    frame = requestAnimationFrame(tick);
  }
  function sound(off) {
    muted = off;
    if (off) source?.stop();
    else ctx = audio();
    $('Mute').textContent = off ? 'Unmute' : 'Mute';
  }
  $('Start').onclick = () => {
    if (phase || dialog.open) return;
    $('Player').hidden = false;
    dialog.showModal();
    dialog.scrollTop = 0;
    $('Progress').max = plan.duration;
    offset = skippedBreaths = 0;
    sound(!audible());
    startedAt = new Date().toISOString();
    start = performance.now();
    tick();
    $('Stop').focus();
    const token = start;
    navigator.wakeLock?.request('screen').then(sentinel => {
      if (!phase || token !== start) sentinel.release().catch(() => {});
      else lock = sentinel;
    }).catch(() => {});
  };
  $('Mute').onclick = () => sound(!muted);
  $('Skip').onclick = () => {
    const ms = progress(), current = phaseAt(plan, ms);
    const target = current && plan.phases.find(p => p.start > ms && p.name !== current.name);
    if (!target) return;
    source?.stop();
    skippedBreaths += target.breaths - current.breaths;
    offset += target.start - ms;
    cancelAnimationFrame(frame);
    tick();
  };
  $('Stop').onclick = () => finish();
  $('Hold').onchange = preview;
  $('Done').onclick = close;
  dialog.oncancel = e => { e.preventDefault(); finish(); };
  dialog.addEventListener('keydown', e => {
    if (phase && e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.stopPropagation();
      sound(!muted);
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });
  new ResizeObserver(() => { if (!dialog.open && !$('Intro').hidden) preview(); }).observe($('Preview'));
  $('Btn').onclick = open;
  return { open, close };
}
