import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { LANG_COOKIE, langCookie, langFromCookieString, LANGS, parseLang, t, tCount, type Key } from "../src/lib/i18n/dict";

const KEYS: Key[] = ["nav.jobs", "jobs.title", "f.search", "f.paid", "card.unpaid", "card.full_time"];

test("parseLang accepts only known languages; anything else is English", () => {
  assert.deepEqual([...LANGS], ["en", "ta", "hi"]);
  assert.equal(parseLang("ta"), "ta");
  assert.equal(parseLang("hi"), "hi");
  for (const bad of ["TA", "fr", "", null, undefined, 3, "ta;evil"]) assert.equal(parseLang(bad), "en", String(bad));
});

test("Tamil and Hindi translate every key used on the header and Find jobs page", () => {
  for (const k of KEYS) {
    assert.notEqual(t("ta", k), t("en", k), `ta ${k}`);
    assert.notEqual(t("hi", k), t("en", k), `hi ${k}`);
  }
  assert.match(t("ta", "nav.jobs"), /[஀-௿]/, "Tamil script");
  assert.match(t("hi", "nav.jobs"), /[ऀ-ॿ]/, "Devanagari script");
});

test("every key exists in English, and Tamil/Hindi cover all of them", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "i18n", "dict.ts"), "utf8");
  const block = (name: string) => src.slice(src.indexOf(`const ${name}`), src.indexOf("\n}", src.indexOf(`const ${name}`)));
  const keys = (b: string) => [...b.matchAll(/^\s+"([a-z.A-Z_]+)":/gm)].map((m) => m[1]).sort();
  assert.deepEqual(keys(block("ta")), keys(block("en")));
  assert.deepEqual(keys(block("hi")), keys(block("en")));
});

test("tCount uses Indian digit grouping and singular/plural", () => {
  assert.equal(tCount("en", 1), "1 opportunity");
  assert.equal(tCount("en", 123456), "1,23,456 opportunities");
  assert.equal(tCount("ta", 2), "2 வாய்ப்புகள்");
});

test("the cookie is whole-site, one year, SameSite=Lax, and reads back", () => {
  assert.equal(langCookie("hi"), `${LANG_COOKIE}=hi; Path=/; Max-Age=31536000; SameSite=Lax`);
  assert.equal(langFromCookieString(`a=1; ${LANG_COOKIE}=ta; b=2`), "ta");
  assert.equal(langFromCookieString(`x${LANG_COOKIE}=ta`), "en", "a cookie with a longer name is not ours");
  assert.equal(langFromCookieString(`${LANG_COOKIE}=xx`), "en");
  assert.equal(langFromCookieString(""), "en");
});

test("the header shows the full menu only on wide screens for Tamil and Hindi", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "components", "layout", "SiteHeader.tsx"), "utf8");
  assert.match(src, /const wide = lang === "en" \? "md" : "2xl";/);
  assert.equal((src.match(/wide === "md" \?/g) ?? []).length, 4, "menu, buttons, ☰ button and the ☰ panel all switch together");
});
