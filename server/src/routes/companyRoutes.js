import express from "express";
import auth from "../middleware/authMiddleware.js";
import { companyContext } from "../middleware/company.js";
import { canView, adminOnly } from "../middleware/access.js";
import { adminSensitiveLimiter } from "../utils/rateLimit.js";
import { listMine, createCompany, getCompany, updateCompany, getRates, putRates, listCurrencies, overview } from "../controllers/companyController.js";

// Companies. These routes work on the :id in the URL (checked against the login's memberships), not on the X-Company-Id header.
const router = express.Router();
const inCompany = companyContext((req) => req.params.id);

router.get("/", auth, listMine);
router.post("/", auth, adminSensitiveLimiter, createCompany);
router.get("/currencies", auth, listCurrencies);
router.get("/overview", auth, overview); // must stay above "/:id"

router.get("/:id", auth, inCompany, getCompany);
router.put("/:id", auth, inCompany, adminOnly, updateCompany);
router.get("/:id/exchange-rates", auth, inCompany, canView, getRates);
router.put("/:id/exchange-rates", auth, inCompany, adminOnly, putRates);

export default router;
