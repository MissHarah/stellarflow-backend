import { describe, expect, it } from "@jest/globals";
import {
  UserBalanceReconciliationEngine,
} from "../src/services/userBalanceReconciliationEngine.js";

describe("Issue #1245: User Balance Snapshot Reconciliation Engine for Audit Reports", () => {
  it("reconstructs expected user balance accurately from historical event logs", () => {
    const engine = new UserBalanceReconciliationEngine();
    const address = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVWAC";
    const asset = "XLM";

    // 1. Initial deposit: +1,000 XLM
    engine.recordEvent({
      id: "evt-1",
      address,
      asset,
      eventType: "DEPOSIT",
      amount: 1000,
      timestamp: new Date("2026-01-01T00:00:00Z"),
      txHash: "tx-1",
    });

    // 2. Buy trade: +500 XLM with 0.1 fee
    engine.recordEvent({
      id: "evt-2",
      address,
      asset,
      eventType: "TRADE_BUY",
      amount: 500,
      fee: 0.1,
      timestamp: new Date("2026-01-02T00:00:00Z"),
      txHash: "tx-2",
    });

    // 3. Withdrawal: -200 XLM
    engine.recordEvent({
      id: "evt-3",
      address,
      asset,
      eventType: "WITHDRAWAL",
      amount: 200,
      timestamp: new Date("2026-01-03T00:00:00Z"),
      txHash: "tx-3",
    });

    // 4. Yield reward claim: +25 XLM
    engine.recordEvent({
      id: "evt-4",
      address,
      asset,
      eventType: "YIELD_CLAIM",
      amount: 25,
      timestamp: new Date("2026-01-04T00:00:00Z"),
      txHash: "tx-4",
    });

    // Expected: 1000 + 500 - 0.1 - 200 + 25 = 1324.9 XLM
    const reconstructed = engine.reconstructExpectedBalance(address, asset);

    expect(reconstructed.expectedBalance).toBe(1324.9);
    expect(reconstructed.totalDeposits).toBe(1000);
    expect(reconstructed.totalTradeIn).toBe(500);
    expect(reconstructed.totalWithdrawals).toBe(200);
    expect(reconstructed.totalYieldClaims).toBe(25);
    expect(reconstructed.totalFeesPaid).toBe(0.1);
    expect(reconstructed.eventCount).toBe(4);
  });

  it("identifies non-zero balance discrepancies (Delta B != 0) with 100% precision", async () => {
    const address = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
    const asset = "USDC";

    const engine = new UserBalanceReconciliationEngine({
      // Mock ledger RPC returns 600 USDC, while expected will be 500 USDC
      getBalance: async () => 600.0,
    });

    engine.recordEvent({
      id: "evt-usdc-1",
      address,
      asset,
      eventType: "DEPOSIT",
      amount: 500,
      timestamp: new Date(),
      txHash: "tx-dep",
    });

    const report = await engine.reconcileAccount(address, asset);

    // Delta B = 600 - 500 = +100
    expect(report.isDiscrepancy).toBe(true);
    expect(report.expectedBalance).toBe(500.0);
    expect(report.currentLedgerBalance).toBe(600.0);
    expect(report.discrepancyDelta).toBe(100.0);
    expect(report.auditLogId).toBeDefined();

    // Check recorded discrepancies
    const discrepancies = engine.getDiscrepancies();
    expect(discrepancies).toHaveLength(1);
    expect(discrepancies[0]?.address).toBe(address);
    expect(discrepancies[0]?.discrepancyDelta).toBe(100.0);
  });

  it("confirms 100% match when current balance exactly equals expected balance", async () => {
    const address = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
    const asset = "EURC";

    const engine = new UserBalanceReconciliationEngine({
      getBalance: async () => 250.0,
    });

    engine.recordEvent({
      id: "evt-eurc-1",
      address,
      asset,
      eventType: "DEPOSIT",
      amount: 250,
      timestamp: new Date(),
      txHash: "tx-eurc",
    });

    const report = await engine.reconcileAccount(address, asset);

    expect(report.isDiscrepancy).toBe(false);
    expect(report.discrepancyDelta).toBe(0);
    expect(report.auditLogId).toBeUndefined();
  });

  it("executes batch reconciliation job cooperatively without event loop blocking", async () => {
    const engine = new UserBalanceReconciliationEngine({
      getBalance: async () => 100.0,
    });

    // Generate 30 target accounts
    const targets: Array<{ address: string; asset: string }> = [];
    for (let i = 0; i < 30; i++) {
      targets.push({
        address: `GACCTEST${i.toString().padStart(48, "0")}`,
        asset: "XLM",
      });
    }

    const jobReport = await engine.runReconciliationJob(targets, {
      batchSize: 10,
      yieldDelayMs: 1,
    });

    expect(jobReport.jobId).toBeDefined();
    expect(jobReport.accountsProcessed).toBe(30);
    expect(jobReport.performance.executedWithoutBlockingLiveApi).toBe(true);
    expect(jobReport.durationMs).toBeGreaterThanOrEqual(1);
  });
});
