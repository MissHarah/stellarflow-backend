import { describe, expect, it } from "@jest/globals";
import {
  VaultLiquidationIncentiveCalculator,
} from "../src/services/vaultLiquidationIncentiveCalculator.js";

describe("Issue #1239: Vault Liquidation Incentive Curve Calculator API", () => {
  const calculator = new VaultLiquidationIncentiveCalculator();

  it("calculates dynamic liquidation bonus following B_liq = min(B_max, B_base + alpha * (1.0 - H))", () => {
    // Health factor H = 0.85
    // Deficit (1.0 - H) = 0.15
    // B_raw = 0.05 + 0.15 * 0.15 = 0.05 + 0.0225 = 0.0725 (7.25%)
    const result = calculator.calculateBonus({
      vaultId: "vault-test-1",
      healthFactor: 0.85,
      collateralValueUsd: 15000,
      debtValueUsd: 10000,
      liquidationAmountUsd: 5000,
    });

    expect(result.vaultId).toBe("vault-test-1");
    expect(result.healthFactor).toBe(0.85);
    expect(result.isLiquidatable).toBe(true);
    expect(result.metrics.rawBonus).toBeCloseTo(0.0725, 4);
    expect(result.metrics.finalBonus).toBeCloseTo(0.0725, 4);
    expect(result.metrics.bonusPercentage).toBe("7.25%");
    expect(result.safetyChecks.vaultEquityPreserved).toBe(true);
    expect(result.safetyChecks.withinMathematicalBoundaries).toBe(true);
  });

  it("returns zero bonus and isLiquidatable false for healthy vaults (H >= 1.0)", () => {
    const result = calculator.calculateBonus({
      vaultId: "vault-healthy",
      healthFactor: 1.45,
      collateralValueUsd: 20000,
      debtValueUsd: 10000,
    });

    expect(result.isLiquidatable).toBe(false);
    expect(result.metrics.finalBonus).toBe(0);
    expect(result.metrics.bonusAmountUsd).toBe(0);
  });

  it("strictly enforces maximum bonus ceiling B_max", () => {
    // Deep deficit: H = 0.10
    // Deficit (1.0 - H) = 0.90
    // B_raw = 0.05 + 0.15 * 0.90 = 0.05 + 0.135 = 0.185 (18.5%)
    // But B_max is capped at 0.15 (15%)
    const result = calculator.calculateBonus({
      vaultId: "vault-deep-deficit",
      healthFactor: 0.10,
      collateralValueUsd: 15000,
      debtValueUsd: 10000,
      liquidationAmountUsd: 5000,
    });

    expect(result.metrics.rawBonus).toBeGreaterThan(0.15);
    expect(result.metrics.finalBonus).toBeLessThanOrEqual(0.15);
    expect(result.metrics.finalBonus).toBeCloseTo(0.15, 4);
    expect(result.metrics.bonusPercentage).toBe("15.00%");
    expect(result.safetyChecks.withinMathematicalBoundaries).toBe(true);
  });

  it("preserves vault equity so total bonus never exceeds remaining collateral equity", () => {
    // Thin equity position: Collateral = $5,200, Debt = $5,000 (Remaining equity = $200)
    // Liquidation amount = $5,000
    // If bonus were 10%, bonus amount = $500, which exceeds $200 remaining equity!
    const result = calculator.calculateBonus({
      vaultId: "vault-thin-equity",
      healthFactor: 0.80,
      collateralValueUsd: 5200,
      debtValueUsd: 5000,
      liquidationAmountUsd: 5000,
    });

    // Maximum allowed bonus = $200 / $5,000 = 0.04 (4%)
    expect(result.metrics.bonusAmountUsd).toBeLessThanOrEqual(200.01);
    expect(result.metrics.finalBonus).toBeLessThanOrEqual(0.041);
    expect(result.safetyChecks.vaultEquityPreserved).toBe(true);
  });

  it("evaluates liquidator gas cost coverage", () => {
    // Very small liquidation amount ($10) where standard 5% bonus ($0.50)
    // compares against gas cost ($2.00)
    const result = calculator.calculateBonus({
      vaultId: "vault-small-liq",
      healthFactor: 0.90,
      collateralValueUsd: 100,
      debtValueUsd: 20,
      liquidationAmountUsd: 10,
      liquidatorGasCostUsd: 2.0, // High gas scenario
    });

    // Elevated bonus up to B_max (15%) gives $1.50, which doesn't fully cover $2.00
    expect(result.metrics.finalBonus).toBeLessThanOrEqual(0.15);
    expect(result.safetyChecks.estimatedGasCostUsd).toBe(2.0);
  });

  it("executes well under 10ms latency budget (< 10ms acceptance criteria)", () => {
    const start = performance.now();
    const result = calculator.calculateBonus({
      vaultId: "vault-perf-test",
      healthFactor: 0.75,
      collateralValueUsd: 50000,
      debtValueUsd: 35000,
      assetMarketDepthUsd: 200000,
    });
    const totalDuration = performance.now() - start;

    expect(totalDuration).toBeLessThan(10.0);
    expect(result.performance.meetsSub10MsLatencyBudget).toBe(true);
    expect(result.performance.calculationDurationMs).toBeLessThan(10.0);
  });
});
