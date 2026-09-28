import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

import {
  getCollectionLayout,
  getShelfRowWidth,
  groupCollectionGames,
} from "../lib/game-collection-layout.ts";

test("the default grid preserves its existing three-column cover dimensions", () => {
  for (const width of [320, 375, 393, 402, 430]) {
    const layout = getCollectionLayout(width, 1, "grid");
    const expectedWidth = Math.floor((width - 32 - 20) / 3);
    assert.equal(layout.columns, 3);
    assert.equal(layout.coverWidth, expectedWidth);
    assert.equal(layout.coverHeight, Math.round((expectedWidth * 4) / 3));
  }
});

test("shelf cases have uniform 2:3 dimensions and fit the available width", () => {
  for (const width of [320, 350, 375, 393, 402, 430, 768, 1024]) {
    for (const fontScale of [1, 1.4, 2, 3.1]) {
      const layout = getCollectionLayout(width, fontScale, "shelf");
      assert.equal(layout.columns, width < 350 || fontScale > 1.4 ? 2 : 3);
      assert.equal(layout.coverHeight, Math.round(layout.coverWidth * 1.5));
      assert.ok(layout.coverWidth > 0 && layout.coverWidth < layout.slotWidth);
      assert.ok(layout.contentWidth <= width);
      assert.ok(layout.contentWidth <= 720);
      assert.ok(
        Math.abs(
          layout.columns * layout.slotWidth +
            (layout.columns - 1) * layout.gap +
            layout.padding * 2 -
            layout.contentWidth,
        ) < 0.001,
      );
    }
  }
});

test("empty, partial, full, and large collections retain every game exactly once and in order", () => {
  for (const count of [0, 1, 2, 3, 4, 7, 12, 1000]) {
    const games = Object.freeze(
      Array.from({ length: count }, (_, igdbId) => Object.freeze({ igdbId })),
    );
    for (const columns of [2, 3]) {
      const rows = groupCollectionGames(games, columns);
      assert.equal(rows.length, Math.ceil(count / columns));
      assert.deepEqual(rows.flat(), games);
      assert.equal(new Set(rows.map((row) => row[0].igdbId)).size, rows.length);
      for (const row of rows.slice(0, -1)) assert.equal(row.length, columns);
      if (count)
        assert.ok(rows.at(-1).length >= 1 && rows.at(-1).length <= columns);
    }
  }
});

test("grouping rejects invalid column counts instead of looping indefinitely", () => {
  for (const columns of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => groupCollectionGames([1], columns), RangeError);
  }
});

test("partial shelves end after the occupied slots without resizing or shifting cases", () => {
  for (const width of [320, 393, 430, 768, 1024]) {
    for (const fontScale of [1, 2]) {
      const layout = Object.freeze(
        getCollectionLayout(width, fontScale, "shelf"),
      );
      assert.equal(getShelfRowWidth(layout, 0), 0);
      assert.ok(
        Math.abs(
          getShelfRowWidth(layout, layout.columns) - layout.contentWidth,
        ) < 0.001,
      );
      for (let count = 1; count < layout.columns; count++) {
        const rowWidth = getShelfRowWidth(layout, count);
        const lastSlotRight =
          layout.padding + count * layout.slotWidth + (count - 1) * layout.gap;
        assert.ok(Math.abs(rowWidth - lastSlotRight - layout.padding) < 0.001);
        assert.ok(rowWidth < layout.contentWidth);
        assert.ok(
          Math.abs(
            getShelfRowWidth(layout, count + 1) -
              rowWidth -
              layout.slotWidth -
              layout.gap,
          ) < 0.001,
        );
      }
    }
  }
});

test("collection Link children use object styles that Router Slot can merge", () => {
  for (const filename of [
    "game-case-shelf-row.tsx",
    "game-collection-list.tsx",
  ]) {
    const source = ts.createSourceFile(
      filename,
      readFileSync(
        new URL(`../components/${filename}`, import.meta.url),
        "utf8",
      ),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    let checked = 0;
    function visit(node) {
      if (
        ts.isJsxOpeningElement(node) &&
        node.tagName.getText(source) === "Pressable"
      ) {
        const style = node.attributes.properties.find(
          (attribute) =>
            ts.isJsxAttribute(attribute) && attribute.name.text === "style",
        );
        assert.ok(style?.initializer && ts.isJsxExpression(style.initializer));
        // Router's Slot spreads child.style, which silently discards style callbacks.
        assert.ok(ts.isObjectLiteralExpression(style.initializer.expression));
        assert.ok(
          style.initializer.expression.properties.some(
            (property) => property.name?.getText(source) === "width",
          ),
        );
        checked++;
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.ok(checked > 0, `No pressables checked in ${filename}`);
  }
});
