// src/utils/errors.js
//
// AppError = an error we EXPECT and want to show the client (bad input, bad credentials...).
// Services throw these; middleware/errorHandler.js turns them into { ok:false, error }.
// Anything that is NOT an AppError is treated as an unexpected bug -> generic 500.

export class AppError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
  }
}

export const badRequest = (message) => new AppError(400, message);
export const unauthorized = (message) => new AppError(401, message);
export const forbidden = (message) => new AppError(403, message);
export const notFound = (message) => new AppError(404, message);
