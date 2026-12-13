import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { isObjectId } from "../utils/validate.js";

export default function auth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ message: "No token provided", error: "No token provided" });
  }

  // Handle both "Bearer <token>" and direct token formats
  const token = authHeader.startsWith("Bearer ") ? authHeader.substring(7) : authHeader;

  try {
    const decoded = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
    if (!isObjectId(decoded.userId)) throw new Error("Token has no valid user id");
    req.userId = decoded.userId;
    next();
  } catch (err) {
    console.error("Auth error:", err.message);
    return res.status(401).json({ message: "Invalid or expired token", error: "Invalid or expired token" });
  }
}
