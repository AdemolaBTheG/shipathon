import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

test('appending preferred games preserves existing search order and removes duplicates', () => {
  let pages = [{ games: [{ id: 1, preferred: false }, { id: 2, preferred: true }] }];
  const exports = {};
  const modules = {
    react: { useState: () => ['', () => {}], useEffect: () => {}, useMemo: fn => fn() },
    'react-i18next': { useTranslation: () => ({ t: x => x }) },
    '@tanstack/react-query': { useInfiniteQuery: () => ({ data: { pages } }) },
    '@/lib/igdb': {},
    '@/lib/platform-preferences': { rankGamesByPlatformPreferences: games => [...games].sort((a,b) => Number(b.preferred) - Number(a.preferred)) },
    '@/providers/onboarding-provider': { useOnboarding: () => ({ state: { selectedPlatformIds: ['pc'] } }) },
  };
  runInNewContext(compile('../hooks/use-game-search.ts'), { exports, require: name => modules[name] });
  const before = Array.from(exports.useGameSearch('', 4).results, game => game.id);
  pages = [...pages, { games: [{ id: 3, preferred: true }, { id: 1, preferred: false }, { id: 4, preferred: false }] }];
  const after = Array.from(exports.useGameSearch('', 4).results, game => game.id);
  assert.deepEqual(before, [2, 1]);
  assert.deepEqual(after, [2, 1, 3, 4]);
});
