import assert from "node:assert/strict";
import test from "node:test";

import { parsePiBashInput } from "../src/lib/pi-bash-input.js";

test("parses Pi shell prefixes only at the beginning of the input", () => {
  assert.deepEqual(parsePiBashInput("!pwd"), {
    command: "pwd",
    excludeFromContext: false,
  });
  assert.deepEqual(parsePiBashInput("!!  git status  "), {
    command: "git status",
    excludeFromContext: true,
  });
  assert.equal(parsePiBashInput("  !pwd"), null);
});

test("lets empty shell prefixes continue through Pi's normal prompt path", () => {
  assert.equal(parsePiBashInput("!"), null);
  assert.equal(parsePiBashInput("!!   "), null);
});
