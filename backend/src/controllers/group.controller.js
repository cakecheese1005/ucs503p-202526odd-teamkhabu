// src/controllers/group.controller.js
//
// HTTP <-> service glue only: read req.body/params/query/user, call the
// service, send the response. No SQL, no transaction logic, no business
// rules here. Errors propagate via asyncHandler to middleware/errorHandler.js.

import * as groupService from "../services/group.service.js";
import {
  parseGidParam,
  parseGidFromBody,
  parseSearchQuery,
} from "../validators/group.validator.js";
import { normalizeCityName } from "../utils/helpers.js";
import { asyncHandler } from "../utils/helpers.js";
import { ok } from "../utils/response.js";

export const createTrip = asyncHandler(async (req, res) => {
  const result = await groupService.createTrip(req.body, req.user?.uid);
  return ok(res, result); // { gid, group }
});

export const searchGroups = asyncHandler(async (req, res) => {
  const query = parseSearchQuery(req.body, normalizeCityName);
  const groups = await groupService.searchGroups(query, req.user?.uid || null);
  return ok(res, { groups });
});

export const joinGroup = asyncHandler(async (req, res) => {
  const gid = parseGidFromBody(req.body);
  const result = await groupService.joinGroup(gid, req.user.uid);
  return ok(res, result); // { group }
});

export const leaveGroup = asyncHandler(async (req, res) => {
  const gid = parseGidFromBody(req.body);
  const result = await groupService.leaveGroup(gid, req.user.uid);
  return ok(res, result); // { left, group? }
});

export const deleteGroup = asyncHandler(async (req, res) => {
  const gid = parseGidParam(req.params.gid);
  const result = await groupService.deleteGroup(gid, req.user.uid);
  return ok(res, result); // { deleted: true }
});

export const getGroupDetails = asyncHandler(async (req, res) => {
  const gid = parseGidParam(req.params.gid);
  const group = await groupService.getGroupDetails(gid, req.user?.uid);
  return ok(res, { group });
});

export const getMyRides = asyncHandler(async (req, res) => {
  const result = await groupService.getMyRides(req.user.uid);
  return ok(res, result); // { created, joined }
});
