// src/controllers/city.controller.js
//
// HTTP <-> service glue only. Neither city endpoint has input that can fail validation.

import * as cityService from "../services/city.service.js";
import { asyncHandler } from "../utils/helpers.js";
import { ok } from "../utils/response.js";

export const getCities = asyncHandler(async (req, res) => {
  return ok(res, { cities: cityService.listCities() });
});

export const searchCities = asyncHandler(async (req, res) => {
  return ok(res, { results: cityService.searchCities(req.query.q) });
});
