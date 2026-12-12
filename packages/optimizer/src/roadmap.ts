import { computeFinalDamageGainPct } from '@maple-opt/damage-core';
import { enumerateUpgradeCandidates } from './candidates.ts';
import { reconcileCharacterState } from './reconcile.ts';
import type {
  BudgetRoadmapResult,
  CharacterState,
  OptimizerConfig,
  RoadmapStep,
  UpgradeCandidate,
  UpgradeCurrency,
  UpgradeSortMetric,
} from './types.ts';

export interface BuildBudgetRoadmapParams {
  readonly budgetType: 'hours' | UpgradeCurrency;
  readonly budgetAmount: number;
  readonly maxSteps?: number;
  readonly sortBy?: UpgradeSortMetric;
}

export function buildBudgetRoadmap(
  initialState: CharacterState,
  config: OptimizerConfig,
  params: BuildBudgetRoadmapParams,
): BudgetRoadmapResult {
  const maxSteps = params.maxSteps ?? 12;
  const sortBy = params.sortBy ?? config.sortBy ?? 'fdPerHour';
  const initialReconciled = reconcileCharacterState(
    initialState,
    config.combatContext,
  );

  let simState = initialState;
  let remainingBudget = Math.max(0, params.budgetAmount);
  let totalCostSpent = 0;
  let totalHoursSpent = 0;
  const steps: RoadmapStep[] = [];
  const chosenIds = new Set<string>();

  for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
    const report = enumerateUpgradeCandidates(simState, {
      ...config,
      sortBy,
      mcTrials: Math.min(config.mcTrials ?? 800, 600),
    });

    const eligible = report.candidates.filter((c: UpgradeCandidate) => {
      if (c.blocked || c.effectiveFdGainPct <= 0.01) return false;
      if (chosenIds.has(c.id)) return false;

      if (params.budgetType === 'hours') {
        return c.farmingHours <= remainingBudget + 1e-9;
      }
      return (
        c.currency === params.budgetType &&
        c.expectedCost <= remainingBudget + 1e-9
      );
    });

    if (eligible.length === 0) break;

    // Prioritize top ROI upgrade fitting budget
    const best = eligible[0]!;
    const unitSpend =
      params.budgetType === 'hours' ? best.farmingHours : best.expectedCost;

    simState = best.apply(simState);
    chosenIds.add(best.id);
    remainingBudget = Math.max(0, remainingBudget - unitSpend);
    totalHoursSpent += best.farmingHours;
    if (params.budgetType !== 'hours') {
      totalCostSpent += best.expectedCost;
    } else {
      totalCostSpent += best.expectedCost;
    }

    const stepReconciled = reconcileCharacterState(simState, config.combatContext);
    const cumulativeFdGainPct = computeFinalDamageGainPct(
      initialReconciled.snapshot,
      stepReconciled.snapshot,
      {
        isBoss: true,
        enemyPdrPct: 300,
        ...config.combatContext,
        calibrationFactor: initialReconciled.calibrationFactor,
      },
    );

    steps.push({
      stepNumber: stepIdx + 1,
      candidate: best,
      costSpent: best.expectedCost,
      hoursSpent: best.farmingHours,
      cumulativeFdGainPct,
      remainingBudget,
    });
  }

  const finalReconciled = reconcileCharacterState(simState, config.combatContext);
  const cumulativeFdGainPct = computeFinalDamageGainPct(
    initialReconciled.snapshot,
    finalReconciled.snapshot,
    {
      isBoss: true,
      enemyPdrPct: 300,
      ...config.combatContext,
      calibrationFactor: initialReconciled.calibrationFactor,
    },
  );

  return {
    budgetType: params.budgetType,
    initialBudget: params.budgetAmount,
    totalCostSpent,
    totalHoursSpent,
    cumulativeFdGainPct,
    steps,
    initialState,
    finalState: simState,
    initialReconciled,
    finalReconciled,
  };
}
