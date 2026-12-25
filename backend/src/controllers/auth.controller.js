// src/controllers/auth.controller.js
//
// HTTP <-> service glue only: read req.body, validate shape, call the service,
// send the response. Errors are not caught here; asyncHandler forwards them
// to middleware/errorHandler.js.

import * as authService from "../services/auth.service.js";
import {
  validateRegister,
  validateLogin,
  validateRefreshToken,
} from "../validators/auth.validator.js";
import { asyncHandler } from "../utils/helpers.js";
import { ok } from "../utils/response.js";

export const register = asyncHandler(async (req, res) => {
  const result = await authService.register(validateRegister(req.body));
  return ok(res, result); // { user, accessToken, refreshToken }
});

export const login = asyncHandler(async (req, res) => {
  const result = await authService.login(validateLogin(req.body));
  return ok(res, result); // { user, accessToken, refreshToken }
});

export const refresh = asyncHandler(async (req, res) => {
  const result = await authService.refreshAccessToken(validateRefreshToken(req.body));
  return ok(res, result); // { accessToken }
});

export const logout = asyncHandler(async (req, res) => {
  // Logout revokes all sessions of the authenticated user (see auth.service.js).
  const { revoked } = await authService.logout(validateRefreshToken(req.body), req.user.uid);
  return ok(res, { msg: "logged out", revoked });
});
