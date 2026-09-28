import assert from "node:assert/strict";
import test from "node:test";

import {
  getReleaseAlertCopy,
  getReleaseAlertDate,
  isUpcomingRelease,
} from "../lib/release-alert.ts";

test("release alerts schedule for 9 AM local time on a valid future date", () => {
  const now = new Date(2030, 0, 1, 12);
  const scheduled = getReleaseAlertDate("2030-02-03", now);
  assert.ok(scheduled);
  assert.equal(scheduled.getFullYear(), 2030);
  assert.equal(scheduled.getMonth(), 1);
  assert.equal(scheduled.getDate(), 3);
  assert.equal(scheduled.getHours(), 9);
  assert.equal(scheduled.getMinutes(), 0);
});

test("past, malformed and impossible release dates cannot create alerts", () => {
  const now = new Date(2030, 5, 15, 12);
  for (const value of [null, "", "unknown", "2030-02-30", "2030-06-15", "2029-12-01"]) {
    assert.equal(getReleaseAlertDate(value, now), null);
    assert.equal(isUpcomingRelease(value, now), false);
  }
});

test("release notification copy is localized without changing the game name", () => {
  for (const language of ["en", "de", "fr", "es"]) {
    const copy = getReleaseAlertCopy("Portal 3", language);
    assert.match(copy.title, /Portal 3/);
    assert.ok(copy.body.length > 10);
  }
});
