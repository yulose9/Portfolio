import test from "node:test";
import assert from "node:assert/strict";
import { mergeThreeWay } from "../lib/seneca/utils/mergeThreeWay.ts";

const e = (id, title) => ({ id, title });

test("both devices adding entries to the same list keep both", () => {
  const base = [e(1, "One")];
  const merged = mergeThreeWay(base, [e(2, "Phone"), e(1, "One")], [e(1, "One"), e(3, "Laptop")]);
  assert.deepEqual(merged.map((x) => x.id).sort(), [1, 2, 3]);
  assert.equal(merged[0].id, 2, "the local addition keeps its place at the top");
});

test("a delete wins over an untouched item; an edit wins over a delete", () => {
  const base = [e(1, "One"), e(2, "Two")];
  // Local deletes 1; server leaves 1 alone and edits 2.
  assert.deepEqual(mergeThreeWay(base, [e(2, "Two")], [e(1, "One"), e(2, "Two, edited")]), [e(2, "Two, edited")]);
  // Local edits 1; server deletes 1.
  assert.deepEqual(mergeThreeWay(base, [e(1, "One, edited"), e(2, "Two")], [e(2, "Two")]).map((x) => x.title), ["One, edited", "Two"]);
});

test("different fields of the same item merge; the same field keeps this device's value", () => {
  const base = [{ id: 1, title: "T", body: "B" }];
  assert.deepEqual(mergeThreeWay(base, [{ id: 1, title: "Local", body: "B" }], [{ id: 1, title: "T", body: "Server" }]), [{ id: 1, title: "Local", body: "Server" }]);
  assert.deepEqual(mergeThreeWay(base, [{ id: 1, title: "Local", body: "B" }], [{ id: 1, title: "Server", body: "B" }]), [{ id: 1, title: "Local", body: "B" }]);
});

test("maps merge key by key, including deletes on either side", () => {
  const base = { a: 1, b: 2, c: 3 };
  assert.deepEqual(mergeThreeWay(base, { a: 10, b: 2 }, { a: 1, b: 2, c: 3, d: 4 }), { a: 10, b: 2, d: 4 });
  assert.deepEqual(mergeThreeWay(base, { a: 1, b: 2, c: 30 }, { a: 1, b: 2 }), { a: 1, b: 2, c: 30 });
});

test("no local change returns the server; no server change returns local", () => {
  assert.deepEqual(mergeThreeWay([1], [1], [1, 2]), [1, 2]);
  assert.deepEqual(mergeThreeWay({ x: 1 }, { x: 2 }, { x: 1 }), { x: 2 });
});

test("values that cannot be merged keep this device's value", () => {
  assert.deepEqual(mergeThreeWay([1, 2], [1, 2, 3], [0, 1, 2]), [1, 2, 3]);
  assert.equal(mergeThreeWay(1, 2, 3), 2);
  assert.deepEqual(mergeThreeWay([e(1, "a"), e(1, "dup")], [e(1, "x")], [e(2, "y")]), [e(1, "x")]);
});

test("an unknown base merges additions from both sides", () => {
  assert.deepEqual(mergeThreeWay(undefined, [e(1, "L")], [e(2, "S")]).map((x) => x.id).sort(), [1, 2]);
});
