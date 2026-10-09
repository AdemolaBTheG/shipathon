import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL('../lib/platform-discovery.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports });
const game = (id, releaseDate = '2025-01-01') => ({ id, releaseDate });
test('preference mapping is deduplicated and maps Nintendo to the browse API', () => {
  assert.deepEqual(Array.from(exports.discoveryPlatformIds(['switch', 'pc', 'switch', 'invalid'])), ['nintendo', 'pc']);
  assert.equal(exports.discoveryPlatformIds([]).length, 0);
});
test('platform rankings interleave and cross-platform games appear only once', () => {
  const result = exports.mergePlatformDiscovery([[game(1), game(2), game(3)], [game(2), game(4)]]);
  assert.deepEqual(Array.from(result, g => g.id), [1, 2, 4, 3]);
});
test('discovery excludes saved, unreleased and unknown-date games', () => {
  const result = exports.availableDiscoveryGames([game(1), game(2), game(3, '2027-01-01'), game(4, null), game(5, '2026-10-08')], new Set([1]), '2026-10-08');
  assert.deepEqual(Array.from(result, g => g.id), [2, 5]);
});
