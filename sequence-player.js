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

// Original breath-like cues. Each rapid cycle gets just one soft accent.
function playBreath(ctx, phase) {
  if (ctx?.state !== 'running' || ['Ready', 'Hold'].includes(phase.cue)) return;
  if (phase.step === 3 && phase.cue === 'Exhale') return;
  const duration = Math.min(1.8, (phase.end - phase.start) / 1000 * (phase.step === 3 ? .48 : .84));
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
  source.buffer = buffer;
  const at = ctx.currentTime, inhale = phase.cue === 'Inhale';
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(inhale ? 900 : 700, at);
  filter.frequency.exponentialRampToValueAtTime(inhale ? 2150 : 310, at + duration);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(.16, at + duration * (inhale ? .43 : .15));
  gain.gain.linearRampToValueAtTime(0, at + duration);
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start();
  return source;
}

export function mountSequence({ audio, audible, chime, save, restoreTitle }) {
  const $ = id => document.getElementById('sequence' + id);
  const dialog = $(''), reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let plan, start, offset, phase, frame, lock, source, muted, ctx, startedAt;
  let skippedBreaths;
  const progress = () => Math.min(plan.duration, performance.now() - start + offset);
  function preview() {
    plan = makeSequence($('Hold').checked);
    $('Length').textContent = clock(Math.ceil(plan.duration / 1000) * 1000) + ' · One round · Camera off';
    paint($('Preview'), plan, 0, true);
  }
  function open() {
    $('Intro').hidden = false;
    $('Player').hidden = $('End').hidden = true;
    dialog.showModal();
    dialog.scrollTop = 0;
    document.title = 'Accelerating breath — Breathe';
    preview();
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
    if (dialog.open) $('Done').focus();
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
      $('Step').textContent = step ? 'Step ' + step + ' · ' + name : 'Accelerating breath';
      $('Hint').textContent = hint;
      const word = step === 3 ? 'Nasal pulses' : cue;
      if ($('Cue').textContent !== word) $('Cue').textContent = word;
      $('Skip').disabled = step === 6;
      $('Skip').textContent = step === 5 ? 'Release now' : 'Skip stage';
      if (total > 1) $('Count').textContent = count + ' / ' + total;
      if (!muted) source = playBreath(ctx, phase);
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
    $('Intro').hidden = true;
    $('Player').hidden = false;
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
  $('Done').onclick = $('Close').onclick = () => dialog.close();
  dialog.onclose = () => { finish(); restoreTitle(); };
  dialog.addEventListener('keydown', e => {
    if (phase && e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.stopPropagation();
      sound(!muted);
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish(); });
  new ResizeObserver(() => { if (dialog.open && !$('Intro').hidden) preview(); }).observe($('Preview'));
  $('Btn').onclick = open;
  return open;
}
