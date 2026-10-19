import { Router } from "express";
import {
  listTimelocks,
  getTimelockById,
  getTimelockSummary,
  cancelTimelock,
} from "../controllers/timelockController.js";

const router = Router();

/**
 * @swagger
 * /api/v1/admin/timelocks:
 *   get:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: List timelock actions with ETA countdowns
 *     description: >
 *       Returns queued, executed, and cancelled timelock actions from the
 *       governance execution queue.  Queued entries include a detailed ETA
 *       countdown indicating when the transaction becomes releaseable.
 *       Supports filtering by status, target contract address, and action type.
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [Queued, Executed, Cancelled]
 *         description: Filter by timelock action status.
 *       - in: query
 *         name: contractId
 *         schema:
 *           type: string
 *         description: Filter by target contract address.
 *       - in: query
 *         name: actionType
 *         schema:
 *           type: string
 *         description: Filter by action type (e.g. HALT, UPGRADE, PRICE_UPDATE).
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *           minimum: 1
 *           maximum: 200
 *         description: Maximum number of entries to return.
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *           minimum: 0
 *         description: Pagination offset.
 *     responses:
 *       '200':
 *         description: Timelock actions returned successfully
 *       '400':
 *         description: Invalid filter parameters
 *       '500':
 *         description: Internal server error
 */
router.get("/", listTimelocks);

/**
 * @swagger
 * /api/v1/admin/timelocks/summary:
 *   get:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: Get timelock queue status summary
 *     description: >
 *       Returns aggregate counts of queued, executed, and cancelled
 *       governance timelock actions.
 *     responses:
 *       '200':
 *         description: Summary retrieved successfully
 *       '500':
 *         description: Internal server error
 */
router.get("/summary", getTimelockSummary);

/**
 * @swagger
 * /api/v1/admin/timelocks/{id}:
 *   get:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: Get a single timelock action by ID
 *     description: >
 *       Returns detailed information about a specific timelock action,
 *       including ETA countdown for queued entries.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: The timelock action ID.
 *     responses:
 *       '200':
 *         description: Timelock action retrieved successfully
 *       '400':
 *         description: Invalid ID
 *       '404':
 *         description: Timelock action not found
 *       '500':
 *         description: Internal server error
 */
router.get("/:id", getTimelockById);

/**
 * @swagger
 * /api/v1/admin/timelocks/{id}/cancel:
 *   post:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: Cancel a queued timelock action
 *     description: >
 *       Cancels a queued governance timelock action, preventing it from
 *       being executed when the timelock expires.  Only actions in
 *       "Queued" status can be cancelled.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: The timelock action ID.
 *     responses:
 *       '200':
 *         description: Timelock action cancelled successfully
 *       '400':
 *         description: Invalid ID
 *       '404':
 *         description: Timelock action not found or not cancellable
 *       '500':
 *         description: Internal server error
 */
router.post("/:id/cancel", cancelTimelock);

/**
 * @swagger
 * /api/v1/admin/timelocks/audit-report/latest:
 *   get:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: Export daily Markdown transparency report of queued timelock actions
 *     description: >
 *       Reads queued actions in the governance timelock, decodes target contract
 *       function calls and parameter payloads from raw XDR, generates a Markdown
 *       transparency report, and exports it to public S3 buckets.
 *     responses:
 *       '200':
 *         description: Transparency report retrieved/generated successfully
 *       '500':
 *         description: Exporter error
 */
router.get("/audit-report/latest", async (_req, res) => {
  try {
    const { treasuryGovernanceTimelockAuditExporter } = await import(
      "../services/governanceTimelockAuditExporter.js"
    );
    const result = await treasuryGovernanceTimelockAuditExporter.exportAuditReport();
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.send(result.markdownContent);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/admin/timelocks/audit-report/export:
 *   post:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: Trigger immediate governance timelock queue audit export
 *     responses:
 *       '200':
 *         description: Audit report export completed
 *       '500':
 *         description: Exporter error
 */
router.post("/audit-report/export", async (_req, res) => {
  try {
    const { treasuryGovernanceTimelockAuditExporter } = await import(
      "../services/governanceTimelockAuditExporter.js"
    );
    const result = await treasuryGovernanceTimelockAuditExporter.exportAuditReport();
    res.json({
      success: true,
      reportDate: result.reportDate,
      queuedActionCount: result.queuedActionCount,
      executionDurationMs: result.executionDurationMs,
      meetsExecutionBudget: result.meetsExecutionBudget,
      s3Bucket: result.s3Bucket,
      s3Key: result.s3Key,
      actions: result.actions,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/admin/timelocks/calendar:
 *   get:
 *     tags:
 *       - Admin
 *       - Timelocks
 *       - Governance
 *     summary: Get execution availability calendar for active timelocked proposals (Issue #1218)
 *     description: >
 *       Returns valid execution windows for timelocked governance proposals
 *       while accounting for and blocking predefined protocol maintenance blackout periods.
 *     parameters:
 *       - in: query
 *         name: proposalId
 *         schema:
 *           type: string
 *         description: Optional specific proposal ID to query
 *     responses:
 *       '200':
 *         description: Execution calendar retrieved successfully
 *       '500':
 *         description: Internal server error
 */
router.get("/calendar", async (req, res) => {
  try {
    const { governanceProposalExecutionScheduler } = await import(
      "../services/governanceProposalExecutionScheduler.js"
    );
    const proposalId = (req.query.proposalId as string) || "1";
    const calendar = await governanceProposalExecutionScheduler.getProposalExecutionCalendar(proposalId);
    res.json({ success: true, calendar });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/admin/timelocks/{id}/calendar:
 *   get:
 *     tags:
 *       - Admin
 *       - Timelocks
 *       - Governance
 *     summary: Get execution calendar for a specific proposal ID (Issue #1218)
 *     responses:
 *       '200':
 *         description: Proposal execution calendar retrieved successfully
 *       '500':
 *         description: Internal server error
 */
router.get("/:id/calendar", async (req, res) => {
  try {
    const { governanceProposalExecutionScheduler } = await import(
      "../services/governanceProposalExecutionScheduler.js"
    );
    const calendar = await governanceProposalExecutionScheduler.getProposalExecutionCalendar(req.params.id);
    res.json({ success: true, calendar });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/admin/timelocks/{id}/schedule:
 *   post:
 *     tags:
 *       - Admin
 *       - Timelocks
 *       - Governance
 *     summary: Schedule proposal execution timestamp avoiding maintenance windows (Issue #1218)
 *     description: >
 *       Schedules a proposal execution timestamp, persisting the task into Redis.
 *       Strictly blocks scheduling attempts that fall within protocol maintenance blackout periods.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - scheduledTime
 *             properties:
 *               scheduledTime:
 *                 type: string
 *                 format: date-time
 *               scheduledBy:
 *                 type: string
 *               payload:
 *                 type: object
 *     responses:
 *       '200':
 *         description: Execution scheduled successfully
 *       '400':
 *         description: Invalid timestamp or scheduled during maintenance blackout
 *       '500':
 *         description: Internal server error
 */
router.post("/:id/schedule", async (req, res) => {
  try {
    const { governanceProposalExecutionScheduler, MaintenanceBlackoutConflictError } = await import(
      "../services/governanceProposalExecutionScheduler.js"
    );
    const { scheduledTime, scheduledBy, payload } = req.body;
    if (!scheduledTime) {
      return res.status(400).json({
        success: false,
        error: "scheduledTime (ISO-8601 timestamp) is required",
      });
    }

    const targetDate = new Date(scheduledTime);
    if (isNaN(targetDate.getTime())) {
      return res.status(400).json({
        success: false,
        error: "scheduledTime is not a valid date",
      });
    }

    try {
      const task = await governanceProposalExecutionScheduler.scheduleProposalExecution(
        req.params.id,
        targetDate,
        { scheduledBy, payload },
      );
      return res.json({ success: true, task });
    } catch (schedErr: any) {
      if (schedErr instanceof MaintenanceBlackoutConflictError) {
        return res.status(400).json({
          success: false,
          error: schedErr.message,
          conflictType: "MAINTENANCE_BLACKOUT",
          conflictingWindow: schedErr.conflictingWindow,
        });
      }
      return res.status(400).json({ success: false, error: schedErr.message });
    }
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/admin/timelocks/maintenance-windows:
 *   get:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: List all configured protocol maintenance blackout periods
 *   post:
 *     tags:
 *       - Admin
 *       - Timelocks
 *     summary: Register a new maintenance blackout period
 */
router.get("/maintenance-windows", async (_req, res) => {
  try {
    const { governanceProposalExecutionScheduler } = await import(
      "../services/governanceProposalExecutionScheduler.js"
    );
    res.json({
      success: true,
      maintenanceWindows: governanceProposalExecutionScheduler.getMaintenanceWindows(),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/maintenance-windows", async (req, res) => {
  try {
    const { governanceProposalExecutionScheduler } = await import(
      "../services/governanceProposalExecutionScheduler.js"
    );
    const { id, name, startTime, endTime, isRecurring, recurringDayOfWeek, startUtcHour, endUtcHour, reason } = req.body;
    if (!id || !name || !startTime || !endTime) {
      return res.status(400).json({
        success: false,
        error: "id, name, startTime, and endTime are required",
      });
    }

    governanceProposalExecutionScheduler.registerMaintenanceWindow({
      id,
      name,
      startTime: new Date(startTime),
      endTime: new Date(endTime),
      isRecurring: Boolean(isRecurring),
      recurringDayOfWeek,
      startUtcHour,
      endUtcHour,
      reason,
    });

    return res.status(201).json({
      success: true,
      message: `Maintenance blackout window "${name}" registered successfully`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;


