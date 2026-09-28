import assert from "node:assert/strict";
import test from "node:test";

import { getGameSource } from "../lib/game-source.ts";

test("recognizes discovery platforms, mobile hosts, and shortened share links", () => {
  for (const [url, label] of [
    ["https://www.youtube.com/watch?v=demo&t=42", "YouTube"],
    ["https://m.youtube.com/shorts/demo", "YouTube"],
    ["https://youtu.be/demo?si=share", "YouTube"],
    ["https://www.tiktok.com/@creator/video/123", "TikTok"],
    ["https://vm.tiktok.com/demo/", "TikTok"],
    ["https://vt.tiktok.com/demo/", "TikTok"],
    ["https://www.instagram.com/reel/demo/?igsh=share", "Instagram"],
    ["https://INSTAGRAM.COM/p/demo/", "Instagram"],
  ]) {
    assert.deepEqual(getGameSource(url), {
      label,
      url: new URL(url).toString(),
    });
  }
});

test("keeps the exact post path, query, timestamp, and fragment when opening", () => {
  const url = "https://www.youtube.com/watch?v=abc_123&t=93&list=PL123#comments";
  assert.equal(getGameSource(`  ${url}  `)?.url, url);
});

test("other sources use their hostname rather than an invented platform name", () => {
  assert.deepEqual(getGameSource("https://www.example.com/games/review"), {
    label: "example.com",
    url: "https://www.example.com/games/review",
  });
  assert.equal(getGameSource("http://example.com/post")?.label, "example.com");
});

test("does not mislabel domains that only contain a platform name", () => {
  for (const hostname of [
    "notyoutube.com",
    "youtube.com.example.com",
    "tiktok-news.example.com",
    "instagram.com.example.com",
    "youtu.be.example.com",
  ]) {
    assert.equal(getGameSource(`https://${hostname}/post`)?.label, hostname);
  }
});

test("manual saves and invalid or non-web URLs have no source row", () => {
  for (const source of [
    undefined,
    null,
    "",
    "   ",
    "not a link",
    "/game/123",
    "//youtube.com/watch?v=demo",
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///tmp/post.html",
    "joylogue://game/123",
    "mailto:creator@example.com",
    "https://",
    "https://youtube.com@example.com/post",
    "https://user:password@example.com/post",
  ]) {
    assert.equal(getGameSource(source), null, String(source));
  }
});
