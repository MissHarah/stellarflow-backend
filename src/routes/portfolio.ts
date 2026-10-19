import { Router } from "express";
import {
  portfolioGroupIndexerService,
  InvalidStellarAddressError,
  AccountGroupNotFoundError,
} from "../services/portfolioGroupIndexerService.js";

const router = Router();

/**
 * @swagger
 * /api/v1/portfolio/grouped-summary:
 *   get:
 *     tags:
 *       - Portfolio
 *       - Accounts
 *     summary: User Multi-Address Account Grouping & Portfolio Indexer API (Issue #1195)
 *     description: >
 *       Aggregates combined token balances, active vault/lending positions, and unclaimed
 *       yield rewards across multiple Stellar public keys in a unified portfolio account.
 *       Guarantees response in < 60ms for up to 10 grouped keys and strictly validates addresses.
 *     parameters:
 *       - in: query
 *         name: groupId
 *         schema:
 *           type: string
 *         description: Pre-created account group ID
 *       - in: query
 *         name: addresses
 *         schema:
 *           type: string
 *         description: Comma-separated list of Stellar public keys (e.g. G...,G...)
 *     responses:
 *       '200':
 *         description: Aggregated portfolio metrics returned successfully
 *       '400':
 *         description: Invalid or malformed Stellar address
 *       '404':
 *         description: Account group not found
 *       '500':
 *         description: Internal server error
 */
router.get("/grouped-summary", async (req, res) => {
  try {
    const groupId = req.query.groupId as string | undefined;
    let addresses: string[] | undefined;

    if (req.query.addresses) {
      if (Array.isArray(req.query.addresses)) {
        addresses = req.query.addresses as string[];
      } else {
        addresses = (req.query.addresses as string)
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean);
      }
    }

    if (!groupId && (!addresses || addresses.length === 0)) {
      return res.status(400).json({
        success: false,
        error: "Either 'groupId' or 'addresses' query parameter must be provided",
      });
    }

    const summary = await portfolioGroupIndexerService.getGroupedPortfolioSummary({
      groupId,
      addresses,
    });

    return res.json({ success: true, ...summary });
  } catch (error: any) {
    if (error instanceof InvalidStellarAddressError) {
      return res.status(400).json({
        success: false,
        error: error.message,
        invalidAddresses: error.invalidAddresses,
      });
    }
    if (error instanceof AccountGroupNotFoundError) {
      return res.status(404).json({
        success: false,
        error: error.message,
      });
    }
    return res.status(400).json({
      success: false,
      error: error.message,
    });
  }
});

/**
 * @swagger
 * /api/v1/portfolio/groups:
 *   post:
 *     tags:
 *       - Portfolio
 *       - Accounts
 *     summary: Create a unified user multi-address account group (Issue #1195)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - addresses
 *             properties:
 *               name:
 *                 type: string
 *               addresses:
 *                 type: array
 *                 items:
 *                   type: string
 *               userId:
 *                 type: string
 *               description:
 *                 type: string
 *     responses:
 *       '201':
 *         description: Account group created successfully
 *       '400':
 *         description: Validation error
 */
router.post("/groups", async (req, res) => {
  try {
    const { name, addresses, userId, description } = req.body;
    if (!name || !addresses) {
      return res.status(400).json({
        success: false,
        error: "'name' and 'addresses' array are required",
      });
    }

    const group = await portfolioGroupIndexerService.createAccountGroup({
      name,
      addresses,
      userId,
      description,
    });

    return res.status(201).json({ success: true, group });
  } catch (error: any) {
    if (error instanceof InvalidStellarAddressError) {
      return res.status(400).json({
        success: false,
        error: error.message,
        invalidAddresses: error.invalidAddresses,
      });
    }
    return res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * @swagger
 * /api/v1/portfolio/groups/{id}:
 *   get:
 *     tags:
 *       - Portfolio
 *       - Accounts
 *     summary: Get details of an account group
 */
router.get("/groups/:id", async (req, res) => {
  try {
    const group = await portfolioGroupIndexerService.getAccountGroup(req.params.id);
    return res.json({ success: true, group });
  } catch (error: any) {
    if (error instanceof AccountGroupNotFoundError) {
      return res.status(404).json({ success: false, error: error.message });
    }
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
