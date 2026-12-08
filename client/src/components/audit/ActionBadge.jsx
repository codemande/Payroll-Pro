import { actionLabel, actionTone } from "../../lib/audit";

const TONE_CLASS = { success: "badge-success", danger: "badge-danger", neutral: "" };

export default function ActionBadge({ action, actions }) {
  return <span className={`badge ${TONE_CLASS[actionTone(action)]}`}>{actionLabel(action, actions)}</span>;
}
