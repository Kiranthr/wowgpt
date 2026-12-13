import multer from "multer";
import { config } from "../config.js";
import { HttpError } from "../utils/errors.js";

// The file stays in memory and is never written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: config.maxUploadBytes, files: 1, fields: 0, parts: 2 },
}).single("file");

export default function uploadPdf(req, res, next) {
  upload(req, res, (err) => {
    if (err?.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(413, `File is too large (maximum ${config.maxUploadBytes / 1024 / 1024} MB)`));
    }
    if (err) return next(new HttpError(400, "Upload one PDF in the field named 'file'"));
    if (!req.file) return next(new HttpError(400, "No file was uploaded"));

    // Check the real content, not only the name or the type the browser claims.
    const looksLikePdf = req.file.buffer.subarray(0, 5).toString("latin1") === "%PDF-";
    if (!looksLikePdf || !/\.pdf$/i.test(req.file.originalname)) {
      return next(new HttpError(415, "Only PDF files are allowed"));
    }
    next();
  });
}
