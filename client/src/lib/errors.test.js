import test from "node:test";
import assert from "node:assert/strict";
import { getErrorMessage } from "./errors.js";

test("the server's own message comes first", () => {
  assert.equal(getErrorMessage({ response: { data: { message: "Email already registered" } }, message: "Request failed with status code 400" }), "Email already registered");
});

test("no answer at all means the server cannot be reached", () => {
  assert.equal(getErrorMessage({ request: {}, message: "Network Error" }), "Cannot reach the server");
});

test("an answer without a message falls back to the error's own text, then to the caller's fallback, then to a default", () => {
  assert.equal(getErrorMessage({ response: { data: {} }, message: "Request failed with status code 500" }), "Request failed with status code 500");
  assert.equal(getErrorMessage({ response: { data: {} } }, "Failed to save"), "Failed to save");
  assert.equal(getErrorMessage({}), "Something went wrong");
  assert.equal(getErrorMessage(undefined), "Something went wrong");
  assert.equal(getErrorMessage(null, "Could not load"), "Could not load");
});

test("an empty server message is not shown as an empty toast", () => {
  assert.equal(getErrorMessage({ response: { data: { message: "" } }, message: "boom" }), "boom");
});
