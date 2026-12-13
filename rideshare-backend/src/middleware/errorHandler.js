// src/middleware/errorHandler.js
//
// The single place where errors become HTTP responses.
//  - AppError            -> its own status + message (expected, client-safe)
//  - malformed JSON body -> 400   (previously Express's default HTML error page)
//  - body too large      -> 413
//  - anything else       -> 500 "internal server error"
// The real error (SQL text, stack, etc.) is logged server-side only and is
// never sent to the client.

import { AppError } from "../utils/errors.js";
import { fail } from "../utils/response.js";

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof AppError) {
    return fail(res, err.statusCode, err.message);
  }

  // Errors raised by express.json() before our routes run
  if (err?.type === "entity.parse.failed") {
    return fail(res, 400, "invalid JSON body");
  }
  if (err?.type === "entity.too.large") {
    return fail(res, 413, "request body too large");
  }

  console.error(`${req.method} ${req.originalUrl} failed:`, err);
  return fail(res, 500, "internal server error");
}
