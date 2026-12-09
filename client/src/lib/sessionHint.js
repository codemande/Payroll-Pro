// A small marker (not a secret, not the session itself) saying "this browser has signed in before".
//  - Without it a first-time visitor has no session, so the app skips the "who am I?" request: no pointless 401 in the
//    console, and the sign-in page shows at once even while a free-tier server is still waking up.
//  - With it the app starts downloading the page for the current address while that request is still running.
// If storage is blocked we behave as if the marker is set (always ask the server), which is the safe direction.
const KEY = "payrollpro-session";

const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const sessionHint = {
  has() {
    const s = storage();
    if (!s) return true;
    try {
      return s.getItem(KEY) === "1";
    } catch {
      return true;
    }
  },
  set() {
    try {
      storage()?.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
  },
  clear() {
    try {
      storage()?.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};
