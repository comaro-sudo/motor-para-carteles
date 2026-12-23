/** The user's A/B rule (2026-12-15), shared by check.mjs and u2-snap.mjs. */
/** The rule: identical, every B run under A's best, median gain ≥ 5%. */
export function verdict(timesA, timesB, identical) {
  const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const gain = 1 - med(timesB) / med(timesA);
  const repeatable = Math.max(...timesB) < Math.min(...timesA);
  const rustWins = identical && repeatable && gain >= 0.05;
  const why = !identical ? 'outputs differ' : !repeatable ? 'not repeatably faster' : gain < 0.05 ? `gain ${(gain * 100).toFixed(1)}% < 5%` : `identical, ${(1 / (1 - gain)).toFixed(2)}× faster`;
  return { rustWins, identical, gain: +gain.toFixed(3), medA: med(timesA), medB: med(timesB), why };
}
