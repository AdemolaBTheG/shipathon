import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL('../lib/badges.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports, URL });
const { createBadgeSnapshot, getEligibleBadgeUnlocks, getBadgeProgress } = exports;
const item = sourceUrl => ({ backlog: { sourceUrl, completedAt: null, startedAt: null, rating: null }, genres: [] });
test('Hidden Gems counts supported social sources and unlocks at ten', () => {
  const valid = ['https://youtube.com/watch?v=x', 'https://youtu.be/x', 'https://m.tiktok.com/x', 'https://www.instagram.com/reel/x'];
  const invalid = ['https://youtube.com.evil.test/x', 'invalid', 'https://example.com', 'ftp://youtube.com/x', 'https://user@youtube.com/x'];
  assert.equal(createBadgeSnapshot([...valid, ...invalid].map(item)).socialGames, 4);
  for (const n of [0, 9, 10, 11]) {
    const snapshot = createBadgeSnapshot(Array.from({ length: n }, () => item(valid[0])));
    assert.equal(getEligibleBadgeUnlocks(snapshot).some(b => b.badgeId === 'hidden-gems'), n >= 10);
    assert.equal(getEligibleBadgeUnlocks(snapshot).some(b => b.badgeId === 'passed-it-on'), false);
  }
});
test('persisted badges survive game removal and recommendation progress survives restart', () => {
  const date = new Date();
  const badges = getBadgeProgress(createBadgeSnapshot([]), new Map([['hidden-gems:standard', date], ['passed-it-on:standard', date]]));
  assert.equal(badges.find(b => b.id === 'hidden-gems').milestones[0].unlocked, true);
  const passed = badges.find(b => b.id === 'passed-it-on');
  assert.equal(passed.current, 1);
  assert.equal(passed.progress, 1);
  assert.equal(passed.nextMilestone, null);
});
test('existing milestone identifiers remain compatible', () => {
  const snapshot = createBadgeSnapshot(Array.from({ length: 25 }, () => item('https://example.com')));
  const keys = getEligibleBadgeUnlocks(snapshot).map(b => b.key);
  for (const key of ['first-save:standard', 'backlog-builder:bronze', 'backlog-builder:silver', 'found-in-the-wild:standard']) assert.ok(keys.includes(key));
});
test('recommendation unlock persistence is idempotent under repeated and concurrent sends', async () => {
  const saved = new Map();
  const events = [];
  const dbExports = {};
  const modules = {
    '@/services/lifecycle-events': { trackLifecycleEvent: (...args) => events.push(args) },
    'drizzle-orm': {}, '@/lib/badges': exports, '@/lib/badge-unlock-events': {},
    './schema': { badgeUnlocks: { key: 'key' } },
    './client': { db: { insert: () => ({ values: value => ({ onConflictDoNothing: () => ({ returning: async () => {
      if (saved.has(value.key)) return [];
      saved.set(value.key, value);
      return [{ key: value.key }];
    } }) }) }) } },
  };
  runInNewContext(ts.transpileModule(readFileSync(new URL('../db/badges.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports: dbExports, require: name => { assert.ok(modules[name], name); return modules[name]; } });
  const results = await Promise.all(Array.from({ length: 3 }, () => dbExports.unlockRecommendationBadge()));
  assert.equal(results.flat().length, 1);
  assert.equal(saved.size, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0][0], 'badge_unlocked');
});
