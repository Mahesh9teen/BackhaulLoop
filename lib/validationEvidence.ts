export interface EvidenceInput {
  successes: number;
  observations: number;
  minSample: number;
  targetRate: number;
  evidenceLevel: number;
}

export function assessEvidence(input: EvidenceInput) {
  const { successes, observations, minSample, targetRate, evidenceLevel } = input;
  if (![successes, observations, minSample, evidenceLevel].every(Number.isSafeInteger) ||
      successes < 0 || observations < successes || minSample < 1 ||
      evidenceLevel < 0 || evidenceLevel > 4 || !Number.isFinite(targetRate) || targetRate < 0 || targetRate > 100) {
    throw new Error("Use valid whole-number counts, successes <= observations, a positive minimum sample and a target from 0 to 100.");
  }
  const rate = observations ? successes / observations : null;
  let interval: [number, number] | null = null;
  if (rate !== null) {
    const z2 = 1.96 ** 2;
    const denominator = 1 + z2 / observations;
    const center = (rate + z2 / (2 * observations)) / denominator;
    const half = 1.96 * Math.sqrt(rate * (1 - rate) / observations + z2 / (4 * observations ** 2)) / denominator;
    interval = [Math.max(0, center - half), Math.min(1, center + half)];
  }
  const verdict = rate === null || observations < minSample || evidenceLevel < 2
    ? "inconclusive" : rate * 100 >= targetRate ? "gate met" : "gate not met";
  return { rate, interval, verdict };
}
