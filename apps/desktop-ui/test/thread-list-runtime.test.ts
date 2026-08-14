import assert from "node:assert/strict";
import test from "node:test";
import { projectRuntimeThreadRows } from "../src/lib/thread-list-runtime.js";

test("keeps an optimistic assistant-ui thread visible before Pi returns its id", () => {
  assert.deepEqual(
    projectRuntimeThreadRows(
      ["__LOCALID_new"],
      [{ id: "__LOCALID_new" }],
    ),
    [{ index: 0, runtimeId: "__LOCALID_new" }],
  );
});

test("maps the settled Pi id back to the same assistant-ui list item", () => {
  assert.deepEqual(
    projectRuntimeThreadRows(["__LOCALID_new", "pi-existing"], [
      {
        id: "__LOCALID_new",
        externalId: "pi-created",
        remoteId: "pi-created",
      },
      {
        id: "pi-existing",
        externalId: "pi-existing",
        remoteId: "pi-existing",
      },
    ]),
    [
      {
        catalogId: "pi-created",
        index: 0,
        runtimeId: "__LOCALID_new",
      },
      {
        catalogId: "pi-existing",
        index: 1,
        runtimeId: "pi-existing",
      },
    ],
  );
});
