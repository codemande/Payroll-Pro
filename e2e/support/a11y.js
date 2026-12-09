import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

// WCAG 2.0/2.1/2.2 level A and AA rules plus axe's best-practice rules (landmarks, heading order, ...).
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Run axe on the current page (or on one part of it with `include`) and fail with a readable list if anything is wrong. */
export const expectAccessible = async (page, { include, disableRules = [] } = {}) => {
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (disableRules.length) builder = builder.disableRules(disableRules);
  if (include) builder = builder.include(include);
  const { violations } = await builder.analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.slice(0, 3).map((n) => `    ${n.target.join(" ")}\n    ${n.failureSummary?.split("\n").slice(0, 2).join(" ")}`).join("\n")}`);
  expect(violations, `Accessibility problems on ${page.url()}:\n${summary.join("\n")}`).toEqual([]);
};

/** Make the app start in the given theme ("light" or "dark"): next-themes reads this key from localStorage on load. */
export const useTheme = async (page, theme) => {
  await page.addInitScript((t) => window.localStorage.setItem("payrollpro-theme", t), theme);
};
