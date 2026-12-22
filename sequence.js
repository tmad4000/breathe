// A single pass. Integer milliseconds keep all cues on the same clock.
const ramps = [
  [1, 'Awareness', 2, 2000, 'Feel your belly and chest expand.'],
  [2, 'Slow', 3, 1500, 'In through your nose, out through your mouth.'],
  [2, 'Medium', 5, 1000, 'Keep each breath comfortable.'],
  [2, 'Fast', 8, 680, 'Sit upright and relax your shoulders.'],
  [3, 'Breath of fire', 26, 250, 'Light nasal pulses. Skip this step at any time.'],
];

export function makeSequence(hold = true) {
  const phases = [];
  let time = 0, breaths = 0;
  function add(step, name, hint, cue, duration, from, to, count = 1, total = 1) {
    phases.push({ step, name, hint, cue, start: time, end: time + duration, from, to, count, total, breaths });
    time += duration;
    if (cue === 'Exhale' || cue === 'Release') breaths++;
  }
  add(0, 'Get ready', 'Settle into a comfortable position.', 'Ready', 2000, 0, 0);
  for (const [step, name, total, duration, hint] of ramps) {
    const height = step === 3 ? 0.4 : 1;
    for (let count = 1; count <= total; count++) {
      add(step, name, hint, 'Inhale', duration, 0, height, count, total);
      add(step, name, hint, 'Exhale', duration, height, 0, count, total);
    }
  }
  add(4, 'Final inhale', 'Breathe in without straining.', 'Inhale', 3000, 0, 1);
  if (hold) add(5, 'Stillness', 'Release whenever you need to.', 'Hold', 12000, 1, 1);
  add(6, 'Release', 'Let your breath return to its natural rhythm.', 'Release', 7000, 1, 0);
  return { phases, duration: time, breaths };
}

export function phaseAt(plan, ms) {
  return plan.phases.find(phase => ms < phase.end);
}

export function levelAt(plan, ms) {
  const phase = phaseAt(plan, ms);
  if (!phase || ms < 0) return 0;
  const t = (ms - phase.start) / (phase.end - phase.start);
  return phase.from + (phase.to - phase.from) * (1 - Math.cos(Math.PI * t)) / 2;
}
