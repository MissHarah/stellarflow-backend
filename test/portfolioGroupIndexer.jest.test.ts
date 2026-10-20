import { describe, expect, it } from "@jest/globals";
import {
  PortfolioGroupIndexerService,
  InvalidStellarAddressError,
  AccountGroupNotFoundError,
} from "../src/services/portfolioGroupIndexerService.js";

describe("Issue #1195: User Multi-Address Account Grouping & Portfolio Indexer", () => {
  const service = new PortfolioGroupIndexerService();

  const validAddress1 = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVWAC";
  const validAddress2 = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
  const validAddress3 = "GCKFJ3G2GZ7W7L5K7V3O2U5A7N2C4R6E8T0Y1U3I5O7P9A2S4D6F8G0H";

  it("validates Stellar public keys and rejects invalid or malformed addresses cleanly", () => {
    expect(service.isValidStellarAddress(validAddress1)).toBe(true);
    expect(service.isValidStellarAddress(validAddress2)).toBe(true);

    // Invalid: wrong prefix
    expect(service.isValidStellarAddress("SBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe(false);
    // Invalid: wrong length
    expect(service.isValidStellarAddress("GA7QYNF7SOWQ3GLR2BGMZEHX")).toBe(false);
    // Invalid: lowercase / illegal characters
    expect(service.isValidStellarAddress("ga7qynf7sowq3glr2bgmzehxavirza4kvwltjjfc7mgxua74p7ujvwac")).toBe(false);

    // Throws InvalidStellarAddressError on invalid array
    expect(() =>
      service.validateAddresses([validAddress1, "INVALID_ADDRESS"]),
    ).toThrow(InvalidStellarAddressError);
  });

  it("creates account groups and persists relationships", async () => {
    const group = await service.createAccountGroup({
      name: "Treasury Holdings",
      addresses: [validAddress1, validAddress2],
      userId: "user-42",
      description: "Primary and secondary reserve keys",
    });

    expect(group.id).toBeDefined();
    expect(group.name).toBe("Treasury Holdings");
    expect(group.addresses).toHaveLength(2);

    const fetched = await service.getAccountGroup(group.id);
    expect(fetched.id).toBe(group.id);
    expect(fetched.addresses).toEqual([validAddress1, validAddress2]);
  });

  it("throws AccountGroupNotFoundError for unknown group IDs", async () => {
    await expect(service.getAccountGroup("non-existent-group")).rejects.toThrow(
      AccountGroupNotFoundError,
    );
  });

  it("aggregates combined token balances, active positions, and unclaimed yield rewards", async () => {
    const summary = await service.getGroupedPortfolioSummary({
      addresses: [validAddress1, validAddress2],
    });

    expect(summary.addressCount).toBe(2);
    expect(summary.addresses).toEqual([validAddress1, validAddress2]);

    // Token balances aggregated
    expect(summary.metrics.tokenBalances.length).toBeGreaterThanOrEqual(2);
    const xlmSummary = summary.metrics.tokenBalances.find((t) => t.symbol === "XLM");
    expect(xlmSummary).toBeDefined();
    expect(xlmSummary?.totalBalanceNumber).toBeGreaterThan(0);
    expect(xlmSummary?.perAccount).toHaveLength(2);

    // Active positions
    expect(summary.metrics.activePositions.length).toBeGreaterThanOrEqual(1);
    expect(summary.metrics.totalCollateralValueUsd).toBeGreaterThan(0);

    // Unclaimed yield rewards
    expect(summary.metrics.unclaimedYieldRewards.totalClaimableUsd).toBeGreaterThan(0);

    // Net Asset Value
    expect(summary.metrics.netAssetValueUsd).toBeGreaterThan(0);
  });

  it("returns aggregated portfolio response in under 60ms for up to 10 grouped keys (< 60ms criteria)", async () => {
    // Generate 10 valid Stellar public key dummy addresses
    const tenAddresses: string[] = [];
    const baseChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    for (let i = 0; i < 10; i++) {
      // 55 chars after G
      let suffix = "";
      for (let j = 0; j < 55; j++) {
        suffix += baseChars[(i * 3 + j) % baseChars.length];
      }
      tenAddresses.push(`G${suffix}`);
    }

    expect(tenAddresses).toHaveLength(10);
    for (const addr of tenAddresses) {
      expect(service.isValidStellarAddress(addr)).toBe(true);
    }

    const start = performance.now();
    const summary = await service.getGroupedPortfolioSummary({
      addresses: tenAddresses,
    });
    const totalLatency = performance.now() - start;

    expect(summary.addressCount).toBe(10);
    expect(totalLatency).toBeLessThan(60.0);
    expect(summary.performance.meetsSub60MsBudget).toBe(true);
    expect(summary.performance.queryLatencyMs).toBeLessThan(60.0);
  });
});
