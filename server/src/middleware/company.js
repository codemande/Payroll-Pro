// The ONE place that decides which company a request is about.
//
//   auth (JWT cookie)  ->  companyContext  ->  role guards (access.js)  ->  controller  ->  models
//
// companyContext picks the company from the `X-Company-Id` header (the browser remembers the choice), checks in the
// database that the signed-in login has a membership in it, and then runs the rest of the request INSIDE that company
// (config/companyContext.js). From there every query on a company table is limited to it by config/db.js, so no
// controller can read or write another company's rows. Rules:
//   - header present: the login must belong to that company, otherwise 403 COMPANY_FORBIDDEN (the same answer for a
//     company that does not exist, so ids cannot be probed);
//   - no header: the login's only company is used; with several companies the header is required (400 COMPANY_REQUIRED);
//   - a login without any company gets 403 NO_COMPANY.
// A deactivated membership still resolves, so the role guards can answer ACCOUNT_DISABLED with the right message.
import Role from "../models/Role.model.js";
import Company from "../models/Company.model.js";
import { runWithCompany } from "../config/companyContext.js";
import { isUuid } from "../config/db.js";

export const COMPANY_HEADER = "x-company-id";

// Works out { company, membership } for a login, or { error: { status, body } }.
export const resolveCompany = async (userId, requestedId) => {
  const memberships = await Role.membershipsOf(userId);
  if (requestedId !== undefined && requestedId !== null && requestedId !== "") {
    const id = String(requestedId).trim();
    const membership = isUuid(id) ? memberships.find((m) => m.companyId === id) : null;
    if (!membership) return { error: { status: 403, body: { message: "You do not have access to that company.", code: "COMPANY_FORBIDDEN" } } };
    return await load(membership);
  }
  if (memberships.length === 0) return { error: { status: 403, body: { message: "This login does not belong to any company.", code: "NO_COMPANY" } } };
  const live = memberships.filter((m) => m.isActive);
  const pool = live.length ? live : memberships;
  if (pool.length > 1) return { error: { status: 400, body: { message: "Choose a company: send its id in the X-Company-Id header.", code: "COMPANY_REQUIRED" } } };
  return await load(pool[0]);
};

const load = async (membership) => {
  const company = await Company.findById(membership.companyId);
  if (!company) return { error: { status: 403, body: { message: "You do not have access to that company.", code: "COMPANY_FORBIDDEN" } } };
  if (!company.isActive) return { error: { status: 403, body: { message: "This company has been archived.", code: "COMPANY_ARCHIVED" } } };
  return { company, membership };
};

// getId(req) -> the company id to use (default: the header). Mount after authMiddleware.
export const companyContext = (getId = (req) => req.get(COMPANY_HEADER)) => async (req, res, next) => {
  try {
    const found = await resolveCompany(req.user.id, getId(req));
    if (found.error) return res.status(found.error.status).json(found.error.body);
    req.company = found.company;
    req.membership = found.membership;
    runWithCompany(found.company.id, next, found.company);
  } catch (error) {
    console.error("Company check failed:", error?.message || error);
    res.status(500).json({ message: "Server error" });
  }
};

export default companyContext();
