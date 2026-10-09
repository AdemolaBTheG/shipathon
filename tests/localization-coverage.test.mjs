import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const context = { exports: {} };
const source = readFileSync(new URL('../localization/resources.ts', import.meta.url), 'utf8');
vm.runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, context);
const { en, de, fr, es } = context.exports;
const placeholders = value => [...value.matchAll(/{{\s*([^}]+?)\s*}}/g)].map(match => match[1]).sort();
for (const [locale, strings] of Object.entries({ de, fr, es })) {
  test(`${locale} includes every English key and preserves interpolation`, () => {
    assert.deepEqual(Object.keys(strings).sort(), Object.keys(en).sort());
    for (const [key, value] of Object.entries(en)) {
      assert.ok(strings[key].trim(), `${locale}: empty translation for ${key}`);
      assert.deepEqual(placeholders(strings[key]), placeholders(value), `${locale}: ${key}`);
    }
  });
}
