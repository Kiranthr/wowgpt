import mongoose from "mongoose";
import { HttpError } from "./errors.js";

export const isObjectId = (value) => typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);

export function requireObjectId(value, label = "id") {
  if (!isObjectId(value)) throw new HttpError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(value);
}

export function requireText(value, label, max) {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, `${label} is required`);
  if (value.length > max) throw new HttpError(400, `${label} is too long (maximum ${max} characters)`);
  return value;
}
