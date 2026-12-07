import express from "express";
import Position from "../models/Position.model.js";
import admin from "../middleware/adminMiddleware.js";
import auth from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/", auth, admin, async (req, res) => {
  try {
    res.status(201).json(await Position.create(req.body));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.get("/", auth, admin, async (req, res) => {
  try {
    res.json(await Position.find());
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

export default router;
