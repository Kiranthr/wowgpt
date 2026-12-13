import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { config } from "../config.js";

const limiter = (windowMs, limit, perUser) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => (perUser && req.userId) || ipKeyGenerator(req.ip),
    message: { error: "Too many requests. Please wait and try again.", message: "Too many requests. Please wait and try again." },
  });

export const createLimiters = () => ({
  auth: limiter(15 * 60_000, config.rateLimits.authPer15Min, false),
  chat: limiter(60_000, config.rateLimits.chatPerMinute, true),
  upload: limiter(60 * 60_000, config.rateLimits.uploadPerHour, true),
  search: limiter(60_000, config.rateLimits.searchPerMinute, true),
});
