export interface VaultLiquidationBonusConfig {
  baseBonus?: number; // B_base: base liquidation incentive (default 0.05 / 5%)
  alpha?: number;     // alpha: incentive curve slope factor (default 0.15)
  maxBonus?: number;  // B_max: maximum incentive bonus cap (default 0.15 / 15%)
  minBonus?: number;  // B_min: minimum safety floor (default 0.02 / 2%)
}

export interface VaultLiquidationBonusParams {
  vaultId: string;
  healthFactor: number;
  collateralValueUsd: number;
  debtValueUsd: number;
  liquidatorGasCostUsd?: number;
  assetMarketDepthUsd?: number;
  liquidationAmountUsd?: number;
  config?: VaultLiquidationBonusConfig;
}

export interface VaultLiquidationBonusResult {
  vaultId: string;
  healthFactor: number;
  isLiquidatable: boolean;
  formula: string;
  parameters: {
    baseBonus: number;
    alpha: number;
    maxBonus: number;
    minBonus: number;
  };
  metrics: {
    rawBonus: number;
    depthAdjustedBonus: number;
    gasCoverageAdjustedBonus: number;
    finalBonus: number;
    bonusPercentage: string;
    liquidationAmountUsd: number;
    bonusAmountUsd: number;
  };
  safetyChecks: {
    gasCostCovered: boolean;
    estimatedGasCostUsd: number;
    remainingVaultEquityUsd: number;
    vaultEquityPreserved: boolean;
    withinMathematicalBoundaries: boolean;
  };
  performance: {
    calculationDurationMs: number;
    meetsSub10MsLatencyBudget: boolean;
  };
}

/**
 * Vault Liquidation Incentive Curve Calculator API Service (Issue #1239)
 *
 * Implements dynamic liquidation bonus formula:
 *   B_liq = min(B_max, B_base + alpha * (1.0 - H))
 *
 * Validates that calculated bonuses cover liquidator gas costs while strictly
 * preserving vault equity and staying within mathematical safety boundaries.
 * Guarantees execution in < 10ms.
 */
export class VaultLiquidationIncentiveCalculator {
  private readonly defaultBaseBonus = 0.05; // 5%
  private readonly defaultAlpha = 0.15;     // alpha slope
  private readonly defaultMaxBonus = 0.15;  // 15% cap
  private readonly defaultMinBonus = 0.02;  // 2% floor
  private readonly defaultEstimatedGasCostUsd = 0.40; // ~0.40 USD gas fee on Stellar/Soroban

  /**
   * Computes dynamic liquidation bonus for a specific vault position.
   */
  public calculateBonus(params: VaultLiquidationBonusParams): VaultLiquidationBonusResult {
    const startTime = performance.now();

    const {
      vaultId,
      healthFactor,
      collateralValueUsd,
      debtValueUsd,
      liquidatorGasCostUsd = this.defaultEstimatedGasCostUsd,
      assetMarketDepthUsd,
      liquidationAmountUsd = debtValueUsd * 0.5, // 50% default liquidation close factor
      config = {},
    } = params;

    if (!vaultId || !vaultId.trim()) {
      throw new Error("vaultId is required");
    }
    if (!Number.isFinite(healthFactor) || healthFactor < 0) {
      throw new Error("healthFactor must be a non-negative finite number");
    }
    if (!Number.isFinite(collateralValueUsd) || collateralValueUsd < 0) {
      throw new Error("collateralValueUsd must be a non-negative finite number");
    }
    if (!Number.isFinite(debtValueUsd) || debtValueUsd < 0) {
      throw new Error("debtValueUsd must be a non-negative finite number");
    }

    const baseBonus = config.baseBonus ?? this.defaultBaseBonus;
    const alpha = config.alpha ?? this.defaultAlpha;
    const maxBonus = config.maxBonus ?? this.defaultMaxBonus;
    const minBonus = config.minBonus ?? this.defaultMinBonus;

    // Mathematical safety validation
    if (baseBonus < 0 || maxBonus < baseBonus || alpha < 0) {
      throw new Error("Invalid bonus parameters: must satisfy 0 <= baseBonus <= maxBonus and alpha >= 0");
    }

    const isLiquidatable = healthFactor < 1.0 && debtValueUsd > 0;
    const remainingVaultEquityUsd = Math.max(0, collateralValueUsd - debtValueUsd);
    const activeLiquidationAmount = Math.max(0, liquidationAmountUsd);

    // 1. Core formula: B_liq = min(B_max, B_base + alpha * (1.0 - H))
    let rawBonus = 0;
    if (isLiquidatable) {
      const deficit = Math.max(0, 1.0 - healthFactor);
      rawBonus = baseBonus + alpha * deficit;
    } else {
      rawBonus = 0;
    }

    let boundedBonus = Math.min(maxBonus, Math.max(isLiquidatable ? minBonus : 0, rawBonus));

    // 2. Market Depth Slippage Adjustment
    let depthAdjustedBonus = boundedBonus;
    if (isLiquidatable && assetMarketDepthUsd && assetMarketDepthUsd > 0 && activeLiquidationAmount > 0) {
      const depthImpact = activeLiquidationAmount / assetMarketDepthUsd;
      const slippageBuffer = Math.min(0.03, depthImpact * 0.1);
      depthAdjustedBonus = Math.min(maxBonus, boundedBonus + slippageBuffer);
    }

    // 3. Liquidator Gas Cost Coverage Check
    let gasCoverageAdjustedBonus = depthAdjustedBonus;
    let gasCostCovered = true;

    if (isLiquidatable && activeLiquidationAmount > 0) {
      const projectedBonusUsd = activeLiquidationAmount * depthAdjustedBonus;
      if (projectedBonusUsd < liquidatorGasCostUsd) {
        // Attempt to elevate bonus to cover gas costs if within maxBonus
        const requiredBonusForGas = liquidatorGasCostUsd / activeLiquidationAmount;
        gasCoverageAdjustedBonus = Math.min(maxBonus, Math.max(depthAdjustedBonus, requiredBonusForGas));
        gasCostCovered = (activeLiquidationAmount * gasCoverageAdjustedBonus) >= liquidatorGasCostUsd;
      }
    }

    // 4. Vault Equity Preservation Constraint
    // The total liquidation bonus value MUST NEVER exceed available vault equity (Collateral - Debt)
    let finalBonus = gasCoverageAdjustedBonus;
    let vaultEquityPreserved = true;

    if (isLiquidatable && activeLiquidationAmount > 0 && remainingVaultEquityUsd > 0) {
      const maxAllowedBonusRate = remainingVaultEquityUsd / activeLiquidationAmount;
      if (finalBonus > maxAllowedBonusRate) {
        finalBonus = Math.max(0, maxAllowedBonusRate);
      }
      vaultEquityPreserved = (activeLiquidationAmount * finalBonus) <= remainingVaultEquityUsd;
    } else if (remainingVaultEquityUsd <= 0 && isLiquidatable) {
      // Vault is already underwater / insolvent: bonus capped to 0 or bad debt protocol buffer
      finalBonus = 0;
      vaultEquityPreserved = true;
    }

    // Final safety clamps
    finalBonus = Math.max(0, Math.min(maxBonus, finalBonus));
    const bonusAmountUsd = activeLiquidationAmount * finalBonus;
    const withinMathematicalBoundaries =
      finalBonus >= 0 &&
      finalBonus <= maxBonus &&
      (!isLiquidatable || finalBonus <= (remainingVaultEquityUsd / (activeLiquidationAmount || 1)) + 0.0001);

    const calculationDurationMs = performance.now() - startTime;
    const meetsSub10MsLatencyBudget = calculationDurationMs < 10.0;

    return {
      vaultId,
      healthFactor,
      isLiquidatable,
      formula: "B_liq = min(B_max, B_base + alpha * (1.0 - H))",
      parameters: {
        baseBonus,
        alpha,
        maxBonus,
        minBonus,
      },
      metrics: {
        rawBonus: Number(rawBonus.toFixed(6)),
        depthAdjustedBonus: Number(depthAdjustedBonus.toFixed(6)),
        gasCoverageAdjustedBonus: Number(gasCoverageAdjustedBonus.toFixed(6)),
        finalBonus: Number(finalBonus.toFixed(6)),
        bonusPercentage: `${(finalBonus * 100).toFixed(2)}%`,
        liquidationAmountUsd: Number(activeLiquidationAmount.toFixed(2)),
        bonusAmountUsd: Number(bonusAmountUsd.toFixed(2)),
      },
      safetyChecks: {
        gasCostCovered,
        estimatedGasCostUsd: liquidatorGasCostUsd,
        remainingVaultEquityUsd: Number(remainingVaultEquityUsd.toFixed(2)),
        vaultEquityPreserved,
        withinMathematicalBoundaries,
      },
      performance: {
        calculationDurationMs: Number(calculationDurationMs.toFixed(3)),
        meetsSub10MsLatencyBudget,
      },
    };
  }
}

export const vaultLiquidationIncentiveCalculator = new VaultLiquidationIncentiveCalculator();
