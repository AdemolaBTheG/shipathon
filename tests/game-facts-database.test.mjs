import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const user = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const migration = await readFile(new URL("../supabase/add-game-facts.sql", import.meta.url), "utf8");

async function database() {
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec(migration);
  return db;
}
async function claim(db, id, locale = "en", version = 1, uid = user) {
  const { rows } = await db.query("select public.claim_game_facts($1,$2,$3,$4) as result", [id, locale, version, uid]);
  return rows[0].result;
}

test("atomic claims share the same pending job; ready/empty caches do not spend budget", async () => {
  const db = await database();
  try {
    const results = await Promise.all(Array.from({ length: 10 }, () => claim(db, 71)));
    assert.equal(results.filter((item) => item.status === "claimed").length, 1);
    assert.equal(results.filter((item) => item.status === "pending").length, 9);
    assert.equal((await db.query("select generations from game_fact_usage where subject='global'")).rows[0].generations, 1);
    await db.exec("update game_fact_sets set status='ready'");
    assert.equal((await claim(db, 71)).status, "ready");
    await db.exec("update game_fact_sets set status='empty'");
    assert.equal((await claim(db, 71)).status, "empty");
    assert.equal((await db.query("select generations from game_fact_usage where subject='global'")).rows[0].generations, 1);
    assert.equal((await claim(db, 71, "de")).status, "claimed");
    assert.equal((await claim(db, 71, "en", 2)).status, "claimed");
  } finally { await db.close(); }
});

test("quotas are enforced across users, with a zero-budget kill switch", async () => {
  const db = await database();
  try {
    await db.exec("update game_fact_budget set daily_limit=2,user_daily_limit=1");
    assert.equal((await claim(db, 1)).status, "claimed");
    assert.equal((await claim(db, 2)).status, "unavailable");
    assert.equal((await claim(db, 2, "en", 1, other)).status, "claimed");
    assert.equal((await claim(db, 3, "en", 1, other)).status, "unavailable");
    await db.exec("update game_fact_budget set daily_limit=0");
    assert.equal((await claim(db, 4)).status, "unavailable");
    assert.equal((await db.query("select count(*)::int as count from game_fact_sets")).rows[0].count, 2);
  } finally { await db.close(); }
});

test("expired leases retry safely and stale workers cannot overwrite the new lease", async () => {
  const db = await database();
  try {
    const first = await claim(db, 71);
    await db.exec("update game_fact_sets set lease_until=now()-interval '1 minute'");
    const next = await claim(db, 71);
    assert.notEqual(first.leaseId, next.leaseId);
    const stale = await db.query("update game_fact_sets set status='ready' where lease_id=$1 returning game_id", [first.leaseId]);
    assert.equal(stale.rows.length, 0);
    await db.exec("update game_fact_sets set status='failed', retry_after=now()+interval '1 day'");
    assert.equal((await claim(db, 71)).status, "unavailable");
    await db.exec("update game_fact_sets set retry_after=now()-interval '1 second'");
    assert.equal((await claim(db, 71)).status, "claimed");
    await db.exec("update game_fact_sets set lease_until=now()-interval '1 minute'");
    assert.equal((await claim(db, 71)).status, "unavailable");
  } finally { await db.close(); }
});

test("public and authenticated clients cannot read internal evidence, change budgets or claim work", async () => {
  const db = await database();
  try {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(() => db.query("select * from game_fact_sets"), /permission denied/);
      await assert.rejects(() => claim(db, 71), /permission denied/);
      await assert.rejects(() => db.exec("update game_fact_budget set daily_limit=9999"), /permission denied/);
      await db.exec("reset role");
    }
    await db.exec(migration); // Migration is safe to reapply.
  } finally { await db.close(); }
});
