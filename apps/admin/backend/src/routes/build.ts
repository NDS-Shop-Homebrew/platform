import express from "express";
import { requireAdmin } from "../middleware/auth.ts";

const router = express.Router();

// La génération du catalogue vit dans l'API : l'admin ne fait que la déclencher
// et relayer l'état, sans dépendre d'un script shell propre à un déploiement.
const API_BASE = (process.env.NDSDB_BASE || "http://localhost:3000").replace(/\/+$/, "");

// POST /api/build — lance la génération côté API (non bloquant)
router.post("/", requireAdmin, async (_req, res) => {
  try {
    const response = await fetch(`${API_BASE}/api/build/unistore`, { method: "POST" });
    const body = await response.json().catch(() => ({}));
    res.status(response.status).json(body);
  } catch (error: any) {
    res.status(502).json({ error: `API injoignable : ${error.message}` });
  }
});

// GET /api/build/status — relais de l'état de génération de l'API
router.get("/status", requireAdmin, async (_req, res) => {
  try {
    const response = await fetch(`${API_BASE}/api/build/status`);
    const body = await response.json().catch(() => ({}));
    res.status(response.status).json(body);
  } catch (error: any) {
    res.status(502).json({
      running: false,
      status: "failed",
      log: `API injoignable : ${error.message}`,
      startedAt: null,
      finishedAt: null,
    });
  }
});

export default router;
