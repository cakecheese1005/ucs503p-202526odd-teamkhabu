// src/controllers/connection.controller.js
//
// HTTP <-> service glue only. No SQL, no business rules.

import * as connectionService from "../services/connection.service.js";
import { asyncHandler } from "../utils/helpers.js";
import { ok } from "../utils/response.js";

export const createConnection = asyncHandler(async (req, res) => {
  const result = await connectionService.createConnection(req.user.uid, req.body);
  return ok(res, result); // { created, message, connection }
});

export const getConnections = asyncHandler(async (req, res) => {
  const result = await connectionService.getMyConnections(req.user.uid);
  return ok(res, result); // { connections }
});

export const getSuggestedConnections = asyncHandler(async (req, res) => {
  const result = await connectionService.getSuggestedConnections(req.user.uid);
  return ok(res, result); // { suggested }
});
