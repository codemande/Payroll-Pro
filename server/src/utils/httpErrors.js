// Turns database errors into clear HTTP responses.
export const sendDbError = (res, error, fallback = "Request failed", uniqueHint = "That value") => {
  if (error?.code === "23505") {
    return res.status(409).json({ message: `${uniqueHint} already exists. Please use a different one.` });
  }
  if (error?.code === "23503" && error.expose) return res.status(400).json({ message: error.message, code: "NOT_IN_COMPANY" });
  if (error?.code === "23503") {
    return res.status(409).json({ message: "This record is referenced by other data and cannot be changed that way." });
  }
  if (error?.code === "22P02" || error?.code === "22007" || error?.code === "22003") {
    return res.status(400).json({ message: "One of the values sent has an invalid format." });
  }
  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
};

export const isBlank = (v) => typeof v !== "string" || v.trim() === "";
