// Best message to show the user for a failed API call: the server's message first.
export const getErrorMessage = (err, fallback = "Something went wrong") =>
  err?.response?.data?.message ||
  (err?.request && !err?.response ? "Cannot reach the server" : err?.message) ||
  fallback;
