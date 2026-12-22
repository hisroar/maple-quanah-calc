export * from './types.ts';
export {
  aggregateIed,
  aggregateFinalDamageMultiplier,
  computeEffectiveStat,
  computeRelativeDps,
  applyStatDelta,
  computeFinalDamageGainPct,
  calibrateBaseline,
  computeStatEquivalences,
} from './calculator.ts';
export {
  computeExactCombatPower,
  buildSnapshotFromStatWindow,
  getDefaultCpFinalDamagePct,
  type StatWindowInput,
  type CombatPowerDiagnostics,
  type CombatPowerEvaluation,
} from './combat-power.ts';
