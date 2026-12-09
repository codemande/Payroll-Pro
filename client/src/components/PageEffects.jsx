import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { pageTitleFor } from "../lib/pageTitle";

export const MAIN_ID = "main-content";

// "Skip to main content": the first thing a keyboard or screen reader user reaches on every page. Hidden until it has focus.
export function SkipLink() {
  return (
    <a href={`#${MAIN_ID}`} className="skip-link">
      Skip to main content
    </a>
  );
}

// On every route change: set the browser tab title and move focus to the page content, so a screen reader announces the
// new page and a keyboard user does not start again from the top of the sidebar. (The first page load is left alone.)
export default function PageEffects() {
  const { pathname } = useLocation();
  const first = useRef(true);

  useEffect(() => {
    document.title = pageTitleFor(pathname);
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById(MAIN_ID)?.focus({ preventScroll: true });
  }, [pathname]);

  return null;
}
