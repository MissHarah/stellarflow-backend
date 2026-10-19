import { Router } from "express";
import { userBalanceReconciliationEngine } from "../services/userBalanceReconciliationEngine.js";

const router = Router();

/**
 * @swagger
 * /api/v1/admin/audit/balance-reconciliation:
 *   post:
 *     tags:
 *       - Admin
 *       - Audit
 *     summary: Trigger User Balance Snapshot Reconciliation Engine Job (Issue #1245)
 *     description: >
 *       Executes balance reconciliation by summing historical deposit, withdrawal,
 *       and trade event logs and comparing them against current RPC ledger state.
 *       Discrepancies (Delta B != 0) are logged with 100% precision to security audit tables.
 *       Operates in cooperative batches to avoid impacting live API performance.
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               accounts:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required:
 *                     - address
 *                     - asset
 *                   properties:
 *                     address:
 *                       type: string
 *                     asset:
 *                       type: string
 *               batchSize:
 *                 type: integer
 *               yieldDelayMs:
 *                 type: integer
 *     responses:
 *       '200':
 *         description: Reconciliation job executed successfully
 *       '500':
 *         description: Internal server error
 */
router.post("/", async (req, res) => {
  try {
    const { accounts, batchSize = 10, yieldDelayMs = 1 } = req.body || {};

    let targets: Array<{ address: string; asset: string }> = accounts;
    if (!targets || !Array.isArray(targets) || targets.length === 0) {
      // Default standard audit batch targets
      targets = [
        { address: "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVWAC", asset: "XLM" },
        { address: "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVWAC", asset: "USDC" },
        { address: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", asset: "XLM" },
      ];
    }

    const report = await userBalanceReconciliationEngine.runReconciliationJob(targets, {
      batchSize,
      yieldDelayMs,
    });

    return res.json({ success: true, report });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/admin/audit/balance-reconciliation/discrepancies:
 *   get:
 *     tags:
 *       - Admin
 *       - Audit
 *     summary: Get all logged balance discrepancies (Delta B != 0) (Issue #1245)
 */
router.get("/discrepancies", async (_req, res) => {
  try {
    const discrepancies = userBalanceReconciliationEngine.getDiscrepancies();
    return res.json({
      success: true,
      totalDiscrepancies: discrepancies.length,
      discrepancies,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/admin/audit/balance-reconciliation/events:
 *   post:
 *     tags:
 *       - Admin
 *       - Audit
 *     summary: Ingest historical balance event for reconciliation testing & audit trail
 */
router.post("/events", async (req, res) => {
  try {
    const { address, asset, eventType, amount, fee, txHash } = req.body;
    if (!address || !asset || !eventType || amount === undefined) {
      return res.status(400).json({
        success: false,
        error: "address, asset, eventType, and amount are required",
      });
    }

    userBalanceReconciliationEngine.recordEvent({
      id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      address,
      asset,
      eventType,
      amount: parseFloat(amount),
      fee: fee ? parseFloat(fee) : 0,
      timestamp: new Date(),
      txHash: txHash || `tx-${Date.now()}`,
    });

    return res.status(201).json({
      success: true,
      message: "Balance event ingested successfully",
    });
  } catch (error: any) {
    return res.status(400).json({ success: false, error: error.message });
  }
});

export default router;
