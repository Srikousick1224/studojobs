import assert from "node:assert/strict";
import { test } from "node:test";
import { allowsSearchEngines, bannerText, resolveAppEnvironment, type AppEnvironment } from "../src/lib/app-env";

const env = (o: Record<string, string>) => resolveAppEnvironment(o);
const ALL: AppEnvironment[] = ["production", "staging", "preview", "local"];

test("NEXT_PUBLIC_APP_ENV is the explicit switch and wins over everything else", () => {
  assert.equal(env({ NEXT_PUBLIC_APP_ENV: "staging", VERCEL_ENV: "production", NODE_ENV: "production" }), "staging");
  assert.equal(env({ NEXT_PUBLIC_APP_ENV: "production", VERCEL_ENV: "preview" }), "production");
  assert.equal(env({ NEXT_PUBLIC_APP_ENV: "local", NODE_ENV: "production" }), "local");
  for (const name of ALL) assert.equal(env({ NEXT_PUBLIC_APP_ENV: name }), name);
});

test("the explicit value ignores capitals and spaces", () => {
  assert.equal(env({ NEXT_PUBLIC_APP_ENV: " Staging " }), "staging");
  assert.equal(env({ NEXT_PUBLIC_APP_ENV: "PRODUCTION" }), "production");
});

test("an unknown explicit value (a typo) counts as a TEST copy, never as production", () => {
  for (const typo of ["prod", "stagin", "live", "yes", "1"]) {
    assert.equal(env({ NEXT_PUBLIC_APP_ENV: typo, VERCEL_ENV: "production", NODE_ENV: "production" }), "preview", typo);
  }
});

test("an empty explicit value is the same as not set", () => {
  assert.equal(env({ NEXT_PUBLIC_APP_ENV: "", VERCEL_ENV: "preview" }), "preview");
  assert.equal(env({ NEXT_PUBLIC_APP_ENV: "   ", NODE_ENV: "production" }), "production");
});

test("without the explicit switch, Vercel's own variable decides", () => {
  assert.equal(env({ VERCEL_ENV: "production", NODE_ENV: "production" }), "production");
  assert.equal(env({ VERCEL_ENV: "preview", NODE_ENV: "production" }), "preview");
  assert.equal(env({ VERCEL_ENV: "development", NODE_ENV: "development" }), "local");
  assert.equal(env({ VERCEL_ENV: " Preview ", NODE_ENV: "production" }), "preview", "capitals and spaces are ignored here too");
});

test("with neither, a production build is production and everything else is a developer's computer", () => {
  assert.equal(env({ NODE_ENV: "production" }), "production");
  assert.equal(env({ NODE_ENV: "development" }), "local");
  assert.equal(env({ NODE_ENV: "test" }), "local");
  assert.equal(env({}), "local");
});

test("only production may be found by search engines", () => {
  assert.deepEqual(ALL.filter(allowsSearchEngines), ["production"]);
});

test("production never shows a banner; every other copy always does, and says the data is practice data", () => {
  assert.equal(bannerText("production"), null);
  for (const name of ALL.filter((n) => n !== "production")) {
    const text = bannerText(name);
    assert.ok(text && /practice data only/i.test(text), name);
  }
  assert.match(bannerText("staging")!, /do not enter real personal details/);
  assert.match(bannerText("preview")!, /do not enter real personal details/);
});

test("each copy names itself in its banner", () => {
  assert.match(bannerText("staging")!, /^Staging/);
  assert.match(bannerText("preview")!, /^Preview/);
  assert.match(bannerText("local")!, /^Local/);
});
