// Interactive API docs (Swagger UI) served by the API itself:
//
//   GET /api/docs               the Swagger UI page
//   GET /api/docs/openapi.json  the raw OpenAPI document (for Postman, code generators, ...)
//
// The docs are public and read-only: they describe the API but expose no data, and "Try it out" can only send GET
// requests, which still need the visitor's own sign-in cookie (nothing here bypasses authentication). Set API_DOCS=off
// to switch them off completely (the paths then answer 404).
//
// Swagger UI needs its own scripts and styles, so this path gets a looser Content-Security-Policy than the rest of the
// API (which forbids loading anything). The relaxation is limited to /api/docs: app.js picks the helmet setup by path.
import express from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import spec from "./openapi.js";

export const DOCS_PATH = "/api/docs";

export const docsEnabled = () => String(process.env.API_DOCS ?? "on").trim().toLowerCase() !== "off";

export const isDocsPath = (path) => path === DOCS_PATH || path.startsWith(`${DOCS_PATH}/`);

// Everything must come from this server: no CDN, no inline scripts, no framing, no forms.
export const docsHelmet = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"], // Swagger UI sets inline style attributes
      imgSrc: ["'self'", "data:"],
      fontSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
    },
  },
  crossOriginResourcePolicy: { policy: "same-origin" },
  referrerPolicy: { policy: "no-referrer" },
});

const uiOptions = {
  customSiteTitle: "Payroll Pro API docs",
  // The sign-in is an HTTP-only cookie, which a page cannot set by hand, so the "Authorize" button would only confuse.
  customCss: ".swagger-ui .topbar { display: none } .swagger-ui .auth-wrapper { display: none } .swagger-ui .info { margin: 24px 0 }",
  swaggerOptions: {
    supportedSubmitMethods: ["get"], // see the note at the top of this file
    docExpansion: "none",
    deepLinking: true, // /api/docs/#/Payroll%20runs/lockPayrollRun opens that operation
    defaultModelsExpandDepth: 0,
    tagsSorter: "alpha",
    persistAuthorization: false,
    displayRequestDuration: true,
  },
};

export const docsRouter = () => {
  const router = express.Router();

  // Without the trailing slash the page's relative links (./swagger-ui.css) would point at the wrong folder.
  router.use((req, res, next) => {
    if (req.path === "/" && !req.originalUrl.split("?")[0].endsWith("/")) return res.redirect(302, `${DOCS_PATH}/`);
    next();
  });

  router.get("/openapi.json", (req, res) => res.json(spec));
  router.use("/", swaggerUi.serveFiles(spec, uiOptions));
  router.get("/", swaggerUi.setup(spec, uiOptions));
  return router;
};
