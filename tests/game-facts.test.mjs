import assert from "node:assert/strict";
import test from "node:test";
import { factPosition, getGameFactLocale, parseGameFactParams, shouldCycleFact } from "../lib/game-facts.ts";
import { extractDevelopmentSources, validateGeneratedFacts, wikipediaTitle } from "../server/game-fact-validation.ts";

const paragraph = "The development team built several prototypes before choosing the final mechanics. Their approach focused on testing ideas with players rather than adding more features.";
const source = { id: "source-1", title: "Example · Development", text: paragraph, url: "https://en.wikipedia.org/w/index.php?oldid=1234" };
const draft = { title: "Prototypes first", text: "The team tested several prototypes with players before settling on the game's final mechanics.", sourceId: source.id, evidence: paragraph, spoiler: false };

test("cache keys normalize supported languages; API rejects invalid IDs and locales", () => {
  assert.equal(getGameFactLocale("de-AT"), "de");
  assert.equal(getGameFactLocale("fr_FR"), "fr");
  assert.equal(getGameFactLocale("unknown"), "en");
  assert.deepEqual(parseGameFactParams({ id: "71", locale: "en" }), { gameId: 71, locale: "en" });
  for (const id of ["-1", "0", "1.5", "1e2", "9007199254740992", "1;delete"]) assert.equal(parseGameFactParams({ id, locale: "en" }), null);
  assert.equal(parseGameFactParams({ id: "71", locale: "xx" }), null);
});

test("source lookup accepts only exact Wikipedia article links from IGDB", () => {
  assert.equal(wikipediaTitle("https://en.wikipedia.org/wiki/Portal_(video_game)"), "Portal (video game)");
  for (const url of ["https://en.wikipedia.org.evil.com/wiki/Portal", "file:///wiki/Portal", "https://en.wikipedia.org:8080/wiki/Portal", "https://user@en.wikipedia.org/wiki/Portal", "https://en.wikipedia.org/wiki/Special:Random", "https://127.0.0.1/wiki/Portal", "https://en.wikipedia.org/wiki/%zz", "https://fr.wikipedia.org/wiki/Portal"]) assert.equal(wikipediaTitle(url), null);
});

test("extractor includes development sub-sections but excludes plot, story and reception", () => {
  const article = `Introduction\n\n== Plot ==\n${paragraph}\n\n== Development ==\n${paragraph}\n\n=== Story ===\n${paragraph}\n\n=== Soundtrack ===\n${paragraph}\n\n== Reception ==\n${paragraph}`;
  const result = extractDevelopmentSources(article, "Example", 1234);
  assert.equal(result.length, 2);
  assert.equal(result[0].id, "source-1");
  assert.equal(result[1].id, "source-2");
  assert.equal(result[0].url, "https://en.wikipedia.org/w/index.php?oldid=1234");
  assert.ok(result.every((item) => item.title.includes("Development")));
  assert.deepEqual(extractDevelopmentSources("No development heading", "Example", 1), []);
});

test("generation requires exact evidence, known sources, bounded copy and spoiler-free flags", () => {
  assert.equal(validateGeneratedFacts({ facts: [draft] }, [source]).length, 1);
  for (const change of [{ evidence: "This invented passage was never present in the source article." }, { sourceId: "https://evil.com" }, { spoiler: true }, { title: "x".repeat(81) }, { text: "x".repeat(321) }, { evidence: "short" }]) {
    assert.deepEqual(validateGeneratedFacts({ facts: [{ ...draft, ...change }] }, [source]), []);
  }
  assert.equal(validateGeneratedFacts({ facts: [draft, draft] }, [source]).length, 1);
  for (const malformed of [null, {}, { facts: [null, 7, "text"] }]) assert.deepEqual(validateGeneratedFacts(malformed, [source]), []);
});

test("the stack cycles every card back to its original position with one, two and three cards", () => {
  for (const count of [1, 2, 3]) {
    for (let active = 0; active < count * 3; active++) {
      const ranks = Array.from({ length: count }, (_, index) => factPosition(index, active % count, count));
      assert.deepEqual([...ranks].sort(), Array.from({ length: count }, (_, i) => i));
      assert.equal(ranks[active % count], 0);
    }
  }
});

test("swipe threshold supports left/right flicks without stealing taps and tiny drags", () => {
  assert.equal(shouldCycleFact(5, 1000, 340), false);
  assert.equal(shouldCycleFact(40, 100, 340), false);
  assert.equal(shouldCycleFact(-90, -100, 340), true);
  assert.equal(shouldCycleFact(20, 900, 340), true);
  assert.equal(shouldCycleFact(-20, -900, 340), true);
});
