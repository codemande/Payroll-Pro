// Decides whether the fake-database demo server (../demoServer.js) may start. It is a separate, pure function so the
// rules can be tested. The demo server keeps everything in memory and signs people in with well-known passwords, so it
// must never run next to real data: it needs an explicit flag AND refuses anything that looks like a hosted deployment.
export const DEMO_FLAG = "DEMO_FAKE_DATABASE";

// Environment variables that hosting platforms set. If any is present this is not somebody's laptop or a local container.
const HOSTED_MARKERS = ["RENDER", "RENDER_SERVICE_ID", "VERCEL", "FLY_APP_NAME", "RAILWAY_ENVIRONMENT", "DYNO", "K_SERVICE", "WEBSITE_SITE_NAME"];

// Returns null when the demo server may start, otherwise a sentence saying why not.
export const demoBlockedReason = (env = process.env) => {
  if (env[DEMO_FLAG] !== "true") {
    return `The demo server (fake in-memory database) only starts when ${DEMO_FLAG}=true is set. It is for local Docker demos and never for a real deployment.`;
  }
  if (env.NODE_ENV === "production") {
    return "Refusing to start the demo server with NODE_ENV=production. It uses an in-memory fake database and well-known demo passwords.";
  }
  const marker = HOSTED_MARKERS.find((name) => env[name]);
  if (marker) {
    return `Refusing to start the demo server: ${marker} is set, so this looks like a hosted deployment. The demo server is for local use only.`;
  }
  return null;
};
