// src/controllers/recommendation.controller.js
//
// HTTP <-> service glue only. No SQL, no scoring logic, no knowledge of
// the Python service.

import * as recommendationService from "../services/recommendation.service.js";
import { asyncHandler } from "../utils/helpers.js";
import { ok } from "../utils/response.js";

export const getRecommendations = asyncHandler(async (req, res) => {
  const result = await recommendationService.getRecommendations(req.user.uid, req.body);
  return ok(res, result); // { recommendations }
});
