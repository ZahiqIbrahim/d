import assert from "node:assert/strict";
import test from "node:test";
import jpeg from "jpeg-js";
import { getCoverColor, refreshCoverColors } from "../worker/cover-color.mjs";

function fixtureCover(r, g, b) {
  const pixels = Uint8Array.from({ length: 8 * 8 * 4 }, (_, index) => [r, g, b, 255][index % 4]);
  return jpeg.encode({ data: pixels, width: 8, height: 8 }, 100).data;
}

test("chooses a cover color from JPEG pixels and follows the cover archive redirect", async t => {
  const cover = "https://covers.openlibrary.org/b/id/123-M.jpg";
  const redirect = "https://archive.org/download/cover.jpg";
  const fetch = t.mock.method(globalThis, "fetch", async url => {
    if (url.hostname === "covers.openlibrary.org") {
      assert.equal(url.pathname + url.search, "/b/id/123-S.jpg?default=false");
      return Response.redirect(redirect);
    }
    assert.equal(url.href, redirect);
    return new Response(fixtureCover(32, 160, 64), { headers: { "Content-Type": "image/jpeg" } });
  });
  assert.equal(await getCoverColor(cover), "#20a040");
  assert.equal(await getCoverColor("https://example.com/b/id/123-M.jpg"), undefined);
  assert.equal(fetch.mock.callCount(), 2);
});

test("repairs the preset color and preserves an already sampled color", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(fixtureCover(192, 32, 48), {
    headers: { "Content-Type": "image/jpeg" },
  }));
  const coverUrl = "https://covers.openlibrary.org/b/id/123-M.jpg";
  const preset = { _id: "old", coverUrl, coverColor: "#785340" };
  const sampled = { _id: "sampled", coverUrl, coverColor: "#4080c0" };
  const collection = {
    async updateOne(filter, update) {
      assert.equal(filter._id, preset._id);
      assert.equal(filter.coverColor, "#785340");
      assert.equal(update.$set.coverColor, "#c02030");
      return { matchedCount: 1 };
    },
  };
  await refreshCoverColors(collection, [sampled, preset]);
  assert.equal(preset.coverColor, "#c02030");
  assert.equal(sampled.coverColor, "#4080c0");
});

test("an unavailable image keeps the preset color and postpones the next attempt", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  const book = { _id: "old", coverUrl: "https://covers.openlibrary.org/b/id/123-M.jpg", coverColor: "#785340" };
  const collection = {
    async updateOne(_filter, update) {
      assert.ok(update.$set.coverColorRetryAt > new Date());
      return { matchedCount: 1 };
    },
  };
  assert.equal(await getCoverColor(book.coverUrl), undefined);
  await refreshCoverColors(collection, [book]);
  assert.equal(book.coverColor, "#785340");
});
