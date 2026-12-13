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
  // Phase 7.7: logout revokes every session belonging to req.user.uid (the
  // authenticated caller, from their verified access token) — see
  // auth.service.js's logout() for why. The body must still include
  // refreshToken (unchanged request shape/validator) but its value no
  // longer determines what gets revoked. `revoked` is an additive response
  // field (existing clients that only read `msg`/`ok` are unaffected).
  const { revoked } = await authService.logout(validateRefreshToken(req.body), req.user.uid);
  return ok(res, { msg: "logged out", revoked });
});
