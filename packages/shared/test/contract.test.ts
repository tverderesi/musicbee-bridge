import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { metadataPreviewInputSchema, playlistPreviewInputSchema } from "../src/index.ts";
import { openapiJson } from "../src/openapi.ts";

test("OpenAPI is in sync with the shared contract", () => {
  assert.equal(readFileSync(new URL("../../../docs/openapi.json", import.meta.url), "utf8"), openapiJson());
});
test("a batch cannot edit the same track field twice", () => {
  const edit = { trackId: "a".repeat(64), field: "genre", expected: "", value: "Indie" };
  assert.equal(metadataPreviewInputSchema.safeParse({ edits: [edit] }).success, true);
  assert.equal(metadataPreviewInputSchema.safeParse({ edits: [edit, edit] }).success, false);
});
test("playlist replacement accepts empty lists and never accepts paths", () => {
  const target = { playlistId: "b".repeat(64), expectedTrackIds: [], trackIds: [] };
  assert.equal(playlistPreviewInputSchema.safeParse(target).success, true);
  assert.equal(playlistPreviewInputSchema.safeParse({ ...target, trackIds: ["an audio file.mp3"] }).success, false);
});
