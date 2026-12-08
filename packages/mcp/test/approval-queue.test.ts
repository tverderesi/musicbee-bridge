import test from "node:test";
import assert from "node:assert/strict";
import { createApprovalQueue } from "../src/approval-queue.ts";

test("an approval is consumed once and expires", () => {
  let clock = 0;
  const queue = createApprovalQueue<string>(() => clock, 100, 2);
  queue.save("first", "preview");
  queue.save("second", "preview");
  assert.throws(() => queue.save("extra", "preview"));
  assert.equal(queue.take("first"), "preview");
  assert.equal(queue.take("first"), undefined);
  clock = 100;
  assert.equal(queue.take("second"), undefined);
});
