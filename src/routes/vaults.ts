import { Router } from "express";
import { VaultController } from "../controllers/vaultController";

const router = Router();
const vaultController = new VaultController();

// Issue #978 – multi-collateral vault systemic risk score engine
router.get('/systemic-risk', (req, res) => {
  vaultController.getSystemicRisk(req, res);
});

router.get("/positions/:account_id", (req, res) => {
  vaultController.getPosition(req, res);
});

router.get("/auction-price", (req, res) => {
  vaultController.getAuctionPrice(req, res);
});

/**
 * @swagger
 * /api/v1/vaults/{id}/liquidation-bonus:
 *   get:
 *     tags:
 *       - Vaults
 *       - Risk
 *     summary: Dynamic Vault Liquidation Incentive Curve Calculator API (Issue #1239)
 *     description: >
 *       Computes dynamic liquidation bonus based on vault health factors and current
 *       asset market depth using B_liq = min(B_max, B_base + alpha * (1.0 - H)).
 *       Guarantees response time < 10ms and ensures mathematical safety boundaries.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Vault ID
 *       - in: query
 *         name: healthFactor
 *         schema:
 *           type: number
 *         description: Vault health factor H (e.g. 0.85)
 *       - in: query
 *         name: collateralValueUsd
 *         schema:
 *           type: number
 *         description: Collateral value in USD
 *       - in: query
 *         name: debtValueUsd
 *         schema:
 *           type: number
 *         description: Total debt value in USD
 *       - in: query
 *         name: gasCostUsd
 *         schema:
 *           type: number
 *         description: Estimated liquidator gas cost in USD
 *       - in: query
 *         name: marketDepthUsd
 *         schema:
 *           type: number
 *         description: Current asset market depth in USD
 *     responses:
 *       '200':
 *         description: Dynamic liquidation bonus calculated successfully
 *       '400':
 *         description: Invalid parameters
 *       '500':
 *         description: Internal server error
 */
router.get("/:id/liquidation-bonus", async (req, res) => {
  try {
    const { vaultLiquidationIncentiveCalculator } = await import(
      "../services/vaultLiquidationIncentiveCalculator.js"
    );

    const vaultId = req.params.id;
    const healthFactor = req.query.healthFactor ? parseFloat(req.query.healthFactor as string) : 0.85;
    const collateralValueUsd = req.query.collateralValueUsd ? parseFloat(req.query.collateralValueUsd as string) : 10000;
    const debtValueUsd = req.query.debtValueUsd ? parseFloat(req.query.debtValueUsd as string) : 8000;
    const liquidatorGasCostUsd = req.query.gasCostUsd ? parseFloat(req.query.gasCostUsd as string) : undefined;
    const assetMarketDepthUsd = req.query.marketDepthUsd ? parseFloat(req.query.marketDepthUsd as string) : undefined;

    const result = vaultLiquidationIncentiveCalculator.calculateBonus({
      vaultId,
      healthFactor,
      collateralValueUsd,
      debtValueUsd,
      liquidatorGasCostUsd,
      assetMarketDepthUsd,
    });

    res.json({ success: true, ...result });
  } catch (error: any) {
    res.status(400).json({ success: false, error: error.message });
  }
});

router.post("/:id/liquidation-bonus", async (req, res) => {
  try {
    const { vaultLiquidationIncentiveCalculator } = await import(
      "../services/vaultLiquidationIncentiveCalculator.js"
    );

    const vaultId = req.params.id;
    const {
      healthFactor = 0.85,
      collateralValueUsd = 10000,
      debtValueUsd = 8000,
      liquidatorGasCostUsd,
      assetMarketDepthUsd,
      liquidationAmountUsd,
      config,
    } = req.body;

    const result = vaultLiquidationIncentiveCalculator.calculateBonus({
      vaultId,
      healthFactor,
      collateralValueUsd,
      debtValueUsd,
      liquidatorGasCostUsd,
      assetMarketDepthUsd,
      liquidationAmountUsd,
      config,
    });

    res.json({ success: true, ...result });
  } catch (error: any) {
    res.status(400).json({ success: false, error: error.message });
  }
});

export default router;

