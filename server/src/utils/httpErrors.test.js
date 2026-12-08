import test from "node:test";
import assert from "node:assert/strict";
import { sendDbError, isBlank } from "./httpErrors.js";

const fakeRes = () => {
  const res = { statusCode: null, body: null };
  res.status = (s) => ((res.statusCode = s), res);
  res.json = (b) => ((res.body = b), res);
  return res;
};
const quiet = (fn) => {
  const original = console.error;
  console.error = () => {};
  try {
    return fn();
  } finally {
    console.error = original;
  }
};

test("a duplicate (23505) is a 409 that names what was duplicated", () => {
  const res = fakeRes();
  sendDbError(res, { code: "23505" }, "Failed", "That employee number");
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, "That employee number already exists. Please use a different one.");
});

test("a duplicate without a hint still reads sensibly", () => {
  const res = fakeRes();
  sendDbError(res, { code: "23505" });
  assert.match(res.body.message, /^That value already exists/);
});

test("a record that other data depends on (23503) is a 409", () => {
  const res = fakeRes();
  sendDbError(res, { code: "23503" });
  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /referenced by other data/);
});

test("badly formatted values (22P02, 22007, 22003) are a 400, not a server error", () => {
  for (const code of ["22P02", "22007", "22003"]) {
    const res = fakeRes();
    sendDbError(res, { code });
    assert.equal(res.statusCode, 400, code);
    assert.match(res.body.message, /invalid format/);
  }
});

test("anything else is a 500 with the caller's message, and never leaks the database error text", () => {
  const res = fakeRes();
  quiet(() => sendDbError(res, { code: "XX000", message: "relation \"secret_table\" does not exist" }, "Failed to load employees"));
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { message: "Failed to load employees" });
});

test("a missing error object or no fallback still answers cleanly", () => {
  const a = fakeRes();
  quiet(() => sendDbError(a, undefined));
  assert.equal(a.statusCode, 500);
  assert.equal(a.body.message, "Request failed");
  const b = fakeRes();
  quiet(() => sendDbError(b, null, "Nope"));
  assert.equal(b.body.message, "Nope");
});

test("isBlank: only text with something in it is not blank", () => {
  for (const v of ["", "   ", "\n\t", null, undefined, 5, {}, []]) assert.equal(isBlank(v), true, String(v));
  for (const v of ["a", " a ", "0"]) assert.equal(isBlank(v), false, v);
});
