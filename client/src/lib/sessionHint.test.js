import test from "node:test";
import assert from "node:assert/strict";
import { sessionHint } from "./sessionHint.js";

const withStorage = (impl, fn) => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: impl, configurable: true, writable: true });
  try {
    fn();
  } finally {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved);
    else delete globalThis.localStorage;
  }
};
const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test("a browser that never signed in has no marker", () => {
  withStorage(memory(), () => assert.equal(sessionHint.has(), false));
});

test("set and clear", () => {
  withStorage(memory(), () => {
    sessionHint.set();
    assert.equal(sessionHint.has(), true);
    sessionHint.clear();
    assert.equal(sessionHint.has(), false);
  });
});

test("when storage is blocked the app keeps asking the server", () => {
  const blocked = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  withStorage(blocked, () => {
    assert.equal(sessionHint.has(), true);
    assert.doesNotThrow(() => sessionHint.set());
    assert.doesNotThrow(() => sessionHint.clear());
  });
});

test("no storage at all behaves like blocked storage", () => {
  withStorage(undefined, () => assert.equal(sessionHint.has(), true));
});
