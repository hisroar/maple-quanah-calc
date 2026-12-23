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
  EREL_SUSTAINED_COMBAT_BUFFS,
  computeExactCombatPower,
  buildSnapshotFromStatWindow,
  getDefaultCpFinalDamagePct,
  resolveCombatBuffsDelta,
  type CombatBuffsConfig,
  type StatWindowInput,
  type CombatPowerDiagnostics,
  type CombatPowerEvaluation,
} from './combat-power.ts';
