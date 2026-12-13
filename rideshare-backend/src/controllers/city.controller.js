// src/controllers/city.controller.js
//
// HTTP <-> service glue only. Both legacy city endpoints never error (no
// validation to fail), so there's nothing for a validator to reject here.

import * as cityService from "../services/city.service.js";
import { asyncHandler } from "../utils/helpers.js";
import { ok } from "../utils/response.js";

export const getCities = asyncHandler(async (req, res) => {
  return ok(res, { cities: cityService.listCities() });
});

export const searchCities = asyncHandler(async (req, res) => {
  return ok(res, { results: cityService.searchCities(req.query.q) });
});
