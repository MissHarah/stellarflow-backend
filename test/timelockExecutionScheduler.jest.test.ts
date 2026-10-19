import { describe, expect, it } from "@jest/globals";
import {
  GovernanceProposalExecutionScheduler,
  MaintenanceBlackoutConflictError,
  ProposalNotExecutableError,
} from "../src/services/governanceProposalExecutionScheduler.js";

describe("Issue #1218: Governance Proposal Timelock Execution Calendar & Scheduler", () => {
  it("calculates accurate proposal execution calendar with available non-blackout windows", async () => {
    const scheduler = new GovernanceProposalExecutionScheduler();
    const now = new Date("2026-10-20T10:00:00.000Z");
    const eta = new Date(now.getTime() + 86400000); // +1 day

    // Register a scheduled maintenance blackout 2 days from now
    const blackoutStart = new Date(eta.getTime() + 86400000); // Day 2
    const blackoutEnd = new Date(blackoutStart.getTime() + 7200000); // 2 hours long

    scheduler.registerMaintenanceWindow({
      id: "emergency-upgrade-blackout",
      name: "Core Upgrade Blackout",
      startTime: blackoutStart,
      endTime: blackoutEnd,
      reason: "Smart contract core migration",
    });

    const calendar = await scheduler.getProposalExecutionCalendar("prop-1218", {
      earliestTime: eta,
      gracePeriodSeconds: 7 * 86400, // 7 days
    });

    expect(calendar.proposalId).toBe("prop-1218");
    expect(calendar.earliestExecutionTime.getTime()).toBe(eta.getTime());
    expect(calendar.availableExecutionWindows.length).toBeGreaterThanOrEqual(1);

    // Verify first available window starts at eta and ends at the blackout start
    const firstWindow = calendar.availableExecutionWindows[0];
    expect(firstWindow?.start.getTime()).toBe(eta.getTime());
    expect(firstWindow?.end.getTime()).toBe(blackoutStart.getTime());
  });

  it("strictly blocks scheduling proposal execution during maintenance windows", async () => {
    const scheduler = new GovernanceProposalExecutionScheduler();
    const blackoutStart = new Date("2026-10-25T02:00:00.000Z");
    const blackoutEnd = new Date("2026-10-25T06:00:00.000Z");

    scheduler.registerMaintenanceWindow({
      id: "blackout-1",
      name: "Routine Network Maintenance",
      startTime: blackoutStart,
      endTime: blackoutEnd,
    });

    // Attempt to schedule inside the blackout window
    const insideBlackoutTime = new Date("2026-10-25T03:30:00.000Z");

    await expect(
      scheduler.scheduleProposalExecution("prop-999", insideBlackoutTime),
    ).rejects.toThrow(MaintenanceBlackoutConflictError);

    // Assert assertion gatekeeper also throws
    expect(() =>
      scheduler.assertExecutionAllowed("prop-999", insideBlackoutTime),
    ).toThrow(MaintenanceBlackoutConflictError);
  });

  it("blocks execution scheduling before timelock ETA", async () => {
    const scheduler = new GovernanceProposalExecutionScheduler();
    const futureEta = new Date(Date.now() + 86400000);

    // Attempt to schedule before ETA
    const earlyTime = new Date(Date.now() + 3600000);

    // Even outside blackout, early scheduling must be rejected
    await expect(
      scheduler.scheduleProposalExecution("prop-early", earlyTime),
    ).rejects.toThrow(ProposalNotExecutableError);
  });

  it("persists scheduled execution tasks successfully outside blackout periods", async () => {
    const scheduler = new GovernanceProposalExecutionScheduler();
    const now = new Date();
    // Valid target time: 2 days in future, at 14:00 UTC (outside any default 02:00-04:00 blackout)
    const validTarget = new Date(now.getTime() + 172800000);
    validTarget.setUTCHours(14, 0, 0, 0);

    const task = await scheduler.scheduleProposalExecution("prop-valid", validTarget, {
      contractId: "CD...PROPOSAL",
      scheduledBy: "admin",
      payload: { action: "TREASURY_TRANSFER", amount: 50000 },
    });

    expect(task.taskId).toContain("task-gov-exec-prop-valid");
    expect(task.status).toBe("SCHEDULED");
    expect(task.scheduledTime.getTime()).toBe(validTarget.getTime());

    const tasks = await scheduler.getScheduledTasks();
    expect(tasks.some((t) => t.taskId === task.taskId)).toBe(true);
  });

  it("detects recurring weekly maintenance blackout periods", () => {
    const scheduler = new GovernanceProposalExecutionScheduler();
    // Default has recurring Sunday (day 0) 02:00 - 04:00 UTC blackout
    // Find next Sunday 03:00 UTC
    const date = new Date("2026-10-25T03:00:00.000Z"); // Oct 25, 2026 is a Sunday
    expect(date.getUTCDay()).toBe(0);

    const check = scheduler.isWithinMaintenanceWindow(date);
    expect(check.inBlackout).toBe(true);
    expect(check.conflictingWindow?.id).toBe("weekly-validator-sync");

    // Sunday 12:00 UTC should be free
    const freeDate = new Date("2026-10-25T12:00:00.000Z");
    expect(scheduler.isWithinMaintenanceWindow(freeDate).inBlackout).toBe(false);
  });
});
