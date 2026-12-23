import assert from 'node:assert/strict';
import { launch } from './browser.mjs';

const base = process.argv[2] ?? 'http://127.0.0.1:8567/';
const browser = await launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('breathe.camera.v1','on');
    localStorage.setItem('breathe.session-limit.v1', '{"minutes":0.1,"breaths":1}');
    window.cameraCalls = 0;
    navigator.mediaDevices.getUserMedia = () => { window.cameraCalls++; throw Error('Unexpected camera'); };
    window.sounds = 0;
    const original = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function() { window.sounds++; return original.call(this); };
  });
  // Render real Web Audio samples rather than just counting scheduled nodes.
  await page.goto(base);
  const levels = await page.evaluate(async () => {
    const { playBreath } = await import('./sequence-player.js');
    const { phases, duration } = (await import('./sequence.js')).makeSequence();
    const rate = 44100;
    const ctx = new OfflineAudioContext(1, Math.ceil(rate * duration / 1000), rate);
    for (const phase of phases) playBreath(ctx, phase, phase.start / 1000);
    const samples = (await ctx.startRendering()).getChannelData(0);
    const db = (start, end) => {
      const part = samples.subarray(Math.ceil(start * rate / 1000), Math.floor(end * rate / 1000));
      return 10 * Math.log10(part.reduce((sum, value) => sum + value * value, 0) / part.length || 1e-12);
    };
    return {
      cues: phases.map(p => ({ cue: p.cue, at: p.start, level: db(p.start, p.end) })),
      tail: db(duration - 1700, duration - 900),
    };
  });
  for (const [i, p] of levels.cues.entries()) {
    if (['Ready', 'Hold'].includes(p.cue)) assert.ok(p.level < -80);
    else assert.ok(p.level > -42, p.cue + ' too quiet at ' + p.at);
    if (p.cue === 'Exhale') assert.ok(Math.abs(levels.cues[i - 1].level - p.level) < 3, 'unbalanced at ' + p.at);
  }
  assert.ok(levels.tail > -45, 'release must remain audible through the long exhale');
  await page.clock.install();
  await page.goto(base + '?sequence=accelerating');
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1500)));
  const get = name => page.locator('#sequence' + name);
  const history = () => page.evaluate(() => JSON.parse(localStorage.getItem('breathe.sessions.v1') || '[]'));
  for (const [width, height] of [[320,568],[390,844],[844,390],[1366,768]]) {
    await page.setViewportSize({width,height});
    const rect = await get('Start').boundingBox();
    assert.ok(rect.y + rect.height <= height, 'preview fits ' + width);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  }
  assert.match(await page.title(), /Accelerating breath/);
  assert.equal(await page.locator('#sequence').isVisible(),false);
  for (const id of ['modeSelect','timerLabel','cameraToggle','soundBtn','sequencePatterns']) {
    assert.ok(await page.locator('#' + id).isVisible(), id + ' available during preview');
  }
  await page.click('#soundBtn');
  await page.keyboard.press('Escape');
  assert.ok(await get('Intro').isVisible());
  await get('Start').click();
  await page.clock.fastForward(2200);
  assert.equal(await get('Cue').textContent(), 'Inhale');
  assert.ok(await page.evaluate(() => sounds > 0));
  await get('Mute').click();
  const sounds = await page.evaluate(() => window.sounds);
  await page.clock.fastForward(37800);
  assert.equal(await get('Cue').textContent(), 'Nasal pulses');
  await page.clock.fastForward(16000);
  assert.equal(await get('Cue').textContent(), 'Hold');
  await page.clock.fastForward(12000);
  assert.equal(await get('Cue').textContent(), 'Release');
  await page.clock.fastForward(6900);
  assert.equal(await get('Result').textContent(), 'Round complete');
  assert.equal(await page.evaluate(() => window.sounds), sounds);
  await page.clock.fastForward(3000);
  assert.equal((await history()).length,1);
  assert.equal((await history())[0].breaths,45);
  await get('Done').click();
  await page.clock.runFor(40);
  assert.doesNotMatch(await page.title(), /Accelerating breath/);
  await page.click('#historyBtn');
  await page.locator('#historyList li').first().click();
  await page.click('#repeatSequence');
  assert.ok(await get('Intro').isVisible());
  assert.ok(await page.locator('#sequence').isHidden());
  await get('Hold').uncheck();
  assert.match(await get('Length').textContent(),/^1:03/);
  await get('Start').click();
  await page.clock.fastForward(56000);
  assert.equal(await get('Cue').textContent(),'Release');
  await get('Stop').click();
  assert.equal((await history())[0].complete,false);
  await get('Done').click();
  await page.clock.runFor(40);
  await get('Btn').click();
  await get('Hold').check();
  await get('Start').click();
  await page.clock.fastForward(56000);
  await get('Skip').click();
  assert.equal(await get('Cue').textContent(),'Release');
  await page.clock.fastForward(7100);
  assert.equal((await history())[0].durationS,63);
  assert.ok(await get('Intro').isVisible());
  await get('Start').click();
  await page.keyboard.press('Escape');
  assert.ok(await get('Intro').isVisible());
  assert.ok(await page.locator('#sequence').isHidden());
  await get('Done').click();
  for (const mode of ['coach','guide','respiration']) {
    await page.selectOption('#modeSelect',mode);
    await get('Btn').click();
    assert.ok(await get('Intro').isVisible());
    await get('Done').click();
    assert.equal(await page.locator('#modeSelect').inputValue(),mode);
    await page.click(mode === 'respiration' ? '#quickPace' : '#quickPattern');
    await page.click('#sessionMenu .sequence-option');
    assert.ok(await get('Intro').isVisible());
    await page.keyboard.press('Escape');
    assert.ok(await get('Intro').isHidden());
  }
  await get('Btn').click();
  await get('Patterns').click();
  await page.locator('#sessionMenu button').first().click();
  assert.ok(await get('Intro').isHidden());
  assert.equal(await page.locator('#modeSelect').inputValue(),'guide');
  assert.equal(await page.locator('#cameraToggle').getAttribute('aria-checked'),'true');
  assert.equal(await page.evaluate(() => window.cameraCalls),0);
  assert.deepEqual(errors,[]);
  console.log('PASS: responsive preview, no camera, sound, mute, single finish, optional hold, early release and history');
} finally { await browser.close(); }
