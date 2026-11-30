import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PAGE_SIZE, describeEvent, formatWhen, pageCursor, parseBefore, parseEvents, shortId, tableLabel,
  type AuditEvent,
} from "../src/lib/admin/audit-core";

const ev = (over: Omit<Partial<AuditEvent>, "detail"> & { detail?: Partial<AuditEvent["detail"]> } = {}): AuditEvent => ({
  id: 7,
  at: "2026-11-20T07:14:00Z",
  actor_id: "11111111-2222-3333-4444-555555555555",
  actor_name: "Asha Admin",
  action: "update",
  target_table: "jobs",
  target_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  ...over,
  detail: { changed: [], from: {}, to: {}, ...(over.detail ?? {}) },
});
const row = (id: number, extra: Record<string, unknown> = {}) => ({
  id, at: "2026-11-20T07:14:00Z", actor_id: "u", actor_name: null, action: "update", target_table: "jobs", target_id: "t",
  detail: { changed: ["status"], from: { status: "a" }, to: { status: "b" } }, ...extra,
});

test("a page holds 50 events and is the size the loader asks for", () => {
  assert.equal(PAGE_SIZE, 50);
});

test("parseEvents: anything that is not a list gives an empty page, never an exception", () => {
  for (const bad of [null, undefined, {}, "x", 5]) {
    assert.deepEqual(parseEvents(bad), { events: [], skipped: 0, count: 0, oldestId: null });
  }
});

test("parseEvents: readable rows are kept in order, and a numeric id sent as text is accepted", () => {
  const r = parseEvents([row(9), row("8" as unknown as number), row(7)]);
  assert.deepEqual(r.events.map((e) => e.id), [9, 8, 7]);
  assert.equal(r.skipped, 0);
  assert.equal(r.count, 3);
  assert.equal(r.oldestId, 7);
});

test("parseEvents: rows of the wrong shape are COUNTED, never hidden", () => {
  const r = parseEvents([
    row(9),
    row(8, { detail: null }),              // no detail at all
    row(7, { action: "truncate" }),        // an action the page does not know
    row(6, { at: "soon" }),                // not a time
    { nonsense: true },
    null,
    row(5),
  ]);
  assert.deepEqual(r.events.map((e) => e.id), [9, 5]);
  assert.equal(r.skipped, 5);
  assert.equal(r.count, 7);
  assert.equal(r.events.length + r.skipped, r.count, "every row is either shown or counted");
});

test("parseEvents: the next page starts below the smallest id of ALL rows, so an unreadable last row cannot be shown again or skipped", () => {
  const r = parseEvents([row(30), row(20), row(10, { action: "truncate" })]);
  assert.equal(r.events.length, 2);
  assert.equal(r.oldestId, 10, "the unreadable row still counts for paging");
  assert.equal(parseEvents([row(30, { at: "x" })]).oldestId, 30);
  assert.equal(parseEvents([{ id: "abc" }, { id: -4 }, { id: 0 }]).oldestId, null, "ids that are not positive numbers never become a cursor");
});

test("parseEvents: a missing actor name and a missing target id are allowed (the account may be gone)", () => {
  const r = parseEvents([row(3, { actor_name: null, target_id: null })]);
  assert.equal(r.skipped, 0);
  assert.equal(r.events[0].actor_name, null);
  assert.equal(r.events[0].target_id, null);
});

test("parseEvents: a detail without lists still parses, with empty defaults", () => {
  const r = parseEvents([row(3, { detail: {} })]);
  assert.deepEqual(r.events[0].detail, { changed: [], from: {}, to: {} });
});

test("pageCursor: there is a next page only when this one was full", () => {
  assert.equal(pageCursor(PAGE_SIZE, 123), 123);
  assert.equal(pageCursor(PAGE_SIZE + 1, 123), 123);
  assert.equal(pageCursor(PAGE_SIZE - 1, 123), null);
  assert.equal(pageCursor(0, null), null);
  assert.equal(pageCursor(PAGE_SIZE, null), null, "a full page with no usable id cannot be continued");
});

test("tableLabel: known tables get plain words, unknown ones are made readable, never blank", () => {
  assert.equal(tableLabel("jobs"), "listing");
  assert.equal(tableLabel("company_verifications"), "company verification request");
  assert.equal(tableLabel("profiles"), "account");
  assert.equal(tableLabel("community_comments"), "community comment");
  assert.equal(tableLabel("some_new_table"), "some new table");
});

test("describeEvent: created and deleted rows use the right article", () => {
  assert.equal(describeEvent(ev({ action: "insert", target_table: "jobs" })), "Created a listing.");
  assert.equal(describeEvent(ev({ action: "delete", target_table: "profiles" })), "Deleted an account.");
  assert.equal(describeEvent(ev({ action: "delete", target_table: "interviews" })), "Deleted an interview.");
  assert.equal(describeEvent(ev({ action: "insert", target_table: "applications" })), "Created an application.");
});

test("describeEvent: suspending and lifting a suspension have their own wording", () => {
  assert.equal(describeEvent(ev({ target_table: "profiles", detail: { changed: ["is_suspended"], from: { is_suspended: false }, to: { is_suspended: true } } })), "Suspended an account.");
  assert.equal(describeEvent(ev({ target_table: "profiles", detail: { changed: ["is_suspended"], from: { is_suspended: true }, to: { is_suspended: false } } })), "Lifted the suspension on an account.");
});

test("describeEvent: a status change shows the before and after in plain words", () => {
  assert.equal(
    describeEvent(ev({ detail: { changed: ["status"], from: { status: "pending_review" }, to: { status: "published" } } })),
    "Updated a listing: status pending review → published.",
  );
  assert.equal(
    describeEvent(ev({ target_table: "companies", detail: { changed: ["verification_status"], from: { verification_status: "pending" }, to: { verification_status: "verified" } } })),
    "Updated a company: verification status pending → verified.",
  );
  assert.equal(
    describeEvent(ev({ target_table: "profiles", detail: { changed: ["role"], from: { role: "student" }, to: { role: "admin" } } })),
    "Updated an account: account type student → admin.",
  );
});

test("describeEvent: a missing value reads 'none', never 'null' or 'undefined'", () => {
  const s = describeEvent(ev({ detail: { changed: ["status"], from: {}, to: { status: null } } }));
  assert.equal(s, "Updated a listing: status none → none.");
  assert.ok(!/null|undefined/.test(s));
});

test("describeEvent: other changed columns are listed by NAME only, joined in plain English", () => {
  assert.equal(describeEvent(ev({ detail: { changed: ["title"] } })), "Updated a listing: changed title.");
  assert.equal(describeEvent(ev({ detail: { changed: ["summary", "title"] } })), "Updated a listing: changed summary and title.");
  assert.equal(describeEvent(ev({ detail: { changed: ["apply_url", "location", "summary"] } })), "Updated a listing: changed apply url, location and summary.");
});

test("describeEvent: a state change plus other columns says 'also changed'", () => {
  assert.equal(
    describeEvent(ev({ detail: { changed: ["status", "published_at"], from: { status: "pending_review" }, to: { status: "published" } } })),
    "Updated a listing: status pending review → published; also changed published at.",
  );
  assert.equal(
    describeEvent(ev({ target_table: "profiles", detail: { changed: ["is_suspended", "suspended_reason"], from: { is_suspended: false }, to: { is_suspended: true } } })),
    "Updated an account: suspended; also changed suspended reason.",
  );
});

test("describeEvent: an update with nothing listed still reads as a sentence", () => {
  assert.equal(describeEvent(ev({ detail: { changed: [] } })), "Updated a listing.");
});

test("describeEvent never prints a value the log was not meant to hold, even if the database sent one", () => {
  // The database only copies state columns. If a future change ever sent more, the page must still show names only.
  const s = describeEvent(ev({
    target_table: "profiles",
    detail: {
      changed: ["status", "full_name", "email", "resume_text"],
      from: { status: "a", full_name: "Old Secret Name", email: "old@secret.example", resume_text: "OLD RESUME" },
      to: { status: "b", full_name: "New Secret Name", email: "new@secret.example", resume_text: "NEW RESUME" },
    },
  }));
  assert.equal(s, "Updated an account: status a → b; also changed full name, email and resume text.");
  for (const leak of ["Secret", "secret.example", "RESUME"]) assert.ok(!s.includes(leak), `leaked ${leak}`);
});

test("shortId: eight characters of an id, or 'no id'", () => {
  assert.equal(shortId("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"), "aaaaaaaa");
  assert.equal(shortId("abc"), "abc");
  assert.equal(shortId(null), "no id");
  assert.equal(shortId(""), "no id");
});

test("formatWhen always says UTC and does not depend on the server's time zone", () => {
  const saved = process.env.TZ;
  try {
    for (const tz of ["UTC", "Asia/Kolkata", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      assert.equal(formatWhen("2026-11-20T07:14:00Z"), "20 Nov 2026, 07:14 UTC", tz);
      assert.equal(formatWhen("2026-12-31T23:59:00+00:00"), "31 Dec 2026, 23:59 UTC", tz);
    }
  } finally {
    if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved;
  }
  assert.equal(formatWhen("2026-11-20T01:05:00+05:30"), "19 Nov 2026, 19:35 UTC", "an offset is converted, not ignored");
});

test("formatWhen: text that is not a time is returned as it came, not shown as 'Invalid Date'", () => {
  assert.equal(formatWhen("not a time"), "not a time");
});

test("parseBefore: only a plain positive whole number gets through to the database", () => {
  assert.equal(parseBefore("123"), 123);
  assert.equal(parseBefore("1"), 1);
  assert.equal(parseBefore("999999999999999"), 999999999999999);
  for (const bad of [undefined, "", "0", "00", "-5", "1.5", "1e3", " 5", "5 ", "abc", "12abc", "1; drop table x", "９", "1000000000000000", ["5", "6"]]) {
    assert.equal(parseBefore(bad as string), null, `should refuse ${JSON.stringify(bad)}`);
  }
});
