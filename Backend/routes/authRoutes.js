import express from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import User from "../models/user.js";
import { config } from "../config.js";
import { requireText } from "../utils/validate.js";

export default function authRoutes({ limiter }) {
  const router = express.Router();
  router.use(limiter); // slows down password guessing

  const fail = (res, message) => res.status(400).json({ message, error: message });

  router.post("/signup", async (req, res) => {
    const name = requireText(req.body?.name, "Name", 80);
    // requireText also rejects objects such as {"$ne": null}
    const email = requireText(req.body?.email, "Email", 254);
    const password = requireText(req.body?.password, "Password", 72);

    if (await User.findOne({ email })) return fail(res, "Email already registered");

    try {
      await User.create({ name, email, password: await bcrypt.hash(password, 10) });
    } catch (err) {
      if (err.code === 11000) return fail(res, "Email already registered");
      throw err;
    }
    res.json({ message: "User created successfully" });
  });

  router.post("/login", async (req, res) => {
    const email = requireText(req.body?.email, "Email", 254);
    const password = requireText(req.body?.password, "Password", 200);

    const user = await User.findOne({ email });
    // One message for both cases, so nobody can test which emails exist.
    if (!user || !await bcrypt.compare(password, user.password)) {
      return fail(res, "Invalid email or password");
    }

    const token = jwt.sign({ userId: user._id }, config.jwtSecret, { expiresIn: "7d" });
    res.json({ token, user: { id: user._id, name: user.name, email: user.email } });
  });

  return router;
}
