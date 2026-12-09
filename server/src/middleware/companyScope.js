// Mounted in app.js in front of every company-bound router: sign-in check, then the company check.
import authMiddleware from "./authMiddleware.js";
import companyContext from "./company.js";

export default [authMiddleware, companyContext];
