import { describe, expect, it } from "@jest/globals";
import { GovernanceProposalExecutionScheduler } from "../src/services/governanceProposalExecutionScheduler.js";
import { VaultLiquidationIncentiveCalculator } from "../src/services/vaultLiquidationIncentiveCalculator.js";
import { PortfolioGroupIndexerService } from "../src/services/portfolioGroupIndexerService.js";
import { UserBalanceReconciliationEngine } from "../src/services/userBalanceReconciliationEngine.js";

describe("Bundled Implementation: Issues #1218, #1239, #1195, #1245", () => {
  describe("Issue #1218: Governance Proposal Timelock Execution Calendar & Scheduler", () => {
    it("schedules proposal execution avoiding predefined maintenance windows", async () => {
      const scheduler = new GovernanceProposalExecutionScheduler();
      const validTime = new Date(Date.now() + 172800000);
      validTime.setUTCHours(15, 0, 0, 0); // Outside recurring Sunday 02:00-04:00

      const task = await scheduler.scheduleProposalExecution("prop-bundle-1218", validTime, {
        contractId: "CD...PROPOSAL",
      });

      expect(task.taskId).toBeDefined();
      expect(task.status).toBe("SCHEDULED");
      expect(task.proposalId).toBe("prop-bundle-1218");
    });

    it("returns accurate calendar windows for active timelocked proposals", async () => {
      const scheduler = new GovernanceProposalExecutionScheduler();
      const calendar = await scheduler.getProposalExecutionCalendar("prop-cal-test");
      expect(calendar.proposalId).toBe("prop-cal-test");
      expect(calendar.availableExecutionWindows.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("Issue #1239: Vault Liquidation Incentive Curve Calculator API", () => {
    it("computes dynamic liquidation bonus adhering to B_liq = min(B_max, B_base + alpha * (1.0 - H))", () => {
      const calculator = new VaultLiquidationIncentiveCalculator();
      const result = calculator.calculateBonus({
        vaultId: "vault-bundle-1239",
        healthFactor: 0.85,
        collateralValueUsd: 12000,
        debtValueUsd: 8000,
        liquidationAmountUsd: 4000,
      });

      expect(result.isLiquidatable).toBe(true);
      expect(result.metrics.finalBonus).toBeCloseTo(0.0725, 4);
      expect(result.safetyChecks.vaultEquityPreserved).toBe(true);
      expect(result.performance.meetsSub10MsLatencyBudget).toBe(true);
    });
  });

  describe("Issue #1195: User Multi-Address Account Grouping & Portfolio Indexer", () => {
    it("links multiple Stellar keys into unified account groups and queries aggregated metrics", async () => {
      const service = new PortfolioGroupIndexerService();
      const addr1 = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVWAC";
      const addr2 = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

      const summary = await service.getGroupedPortfolioSummary({
        addresses: [addr1, addr2],
      });

      expect(summary.addressCount).toBe(2);
      expect(summary.metrics.totalPortfolioValueUsd).toBeGreaterThan(0);
      expect(summary.metrics.tokenBalances.length).toBeGreaterThanOrEqual(1);
      expect(summary.performance.meetsSub60MsBudget).toBe(true);
    });
  });

  describe("Issue #1245: User Balance Snapshot Reconciliation Engine for Audit Reports", () => {
    it("reconstructs expected balances and logs discrepancies with 100% precision", async () => {
      const engine = new UserBalanceReconciliationEngine({
        getBalance: async () => 1500.0, // Ledger has 1500
      });
      const addr = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVWAC";

      // Recorded deposit: 1000
      engine.recordEvent({
        id: "evt-rec-1",
        address: addr,
        asset: "XLM",
        eventType: "DEPOSIT",
        amount: 1000,
        timestamp: new Date(),
        txHash: "tx-rec-1",
      });

      const report = await engine.reconcileAccount(addr, "XLM");

      // Delta: 1500 - 1000 = +500 discrepancy
      expect(report.isDiscrepancy).toBe(true);
      expect(report.discrepancyDelta).toBe(500.0);
      expect(report.expectedBalance).toBe(1000.0);
      expect(report.currentLedgerBalance).toBe(1500.0);
    });
  });
});
