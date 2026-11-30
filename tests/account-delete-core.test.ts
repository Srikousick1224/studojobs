import assert from "node:assert/strict";
import { test } from "node:test";
import { DELETE_PHRASE, deleteErrorMessage, deleteInput, phraseMatches, resumePathsToRemove, usesPasswordFrom } from "../src/lib/account/delete-core";

const UID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

test("the phrase: exact words, but case and spacing do not matter", () => {
  assert.equal(DELETE_PHRASE, "delete my account");
  assert.equal(phraseMatches("delete my account"), true);
  assert.equal(phraseMatches("Delete my account"), true);
  assert.equal(phraseMatches("  DELETE   MY ACCOUNT  "), true);
  assert.equal(phraseMatches("delete"), false);
  assert.equal(phraseMatches("delete my account please"), false);
  assert.equal(phraseMatches("delete my  accounts"), false);
  assert.equal(phraseMatches(""), false);
  assert.equal(phraseMatches("delete\tmy\naccount"), true, "any white space counts as a space");
});

test("the form: a phrase is required, the password is optional, nothing else is accepted through", () => {
  assert.equal(deleteInput.safeParse({ phrase: "x" }).success, true);
  assert.equal(deleteInput.safeParse({ phrase: "x", password: "secret" }).success, true);
  assert.equal(deleteInput.safeParse({}).success, false);
  assert.equal(deleteInput.safeParse({ phrase: 5 }).success, false);
  assert.equal(deleteInput.safeParse({ phrase: "x".repeat(101) }).success, false);
  assert.equal(deleteInput.safeParse({ phrase: "x", password: "p".repeat(257) }).success, false);
  const parsed = deleteInput.parse({ phrase: "x", role: "admin", userId: OTHER });
  assert.deepEqual(Object.keys(parsed), ["phrase"], "an id or a role sent by the browser is dropped");
});

test("usesPasswordFrom: email accounts re-check the password, Google-only accounts do not, an unknown list is treated as a password account", () => {
  assert.equal(usesPasswordFrom([{ provider: "email" }]), true);
  assert.equal(usesPasswordFrom([{ provider: "google" }, { provider: "email" }]), true);
  assert.equal(usesPasswordFrom([{ provider: "google" }]), false);
  assert.equal(usesPasswordFrom([]), true, "no identities listed: the safer choice is to ask");
  assert.equal(usesPasswordFrom(null), true);
  assert.equal(usesPasswordFrom(undefined), true);
});

test("resumePathsToRemove: the folder listing and the resume rows are combined, sorted, and without duplicates", () => {
  const listed = [{ name: "b.pdf", id: "1" }, { name: "a.pdf", id: "2" }];
  const rows = [`${UID}/a.pdf`, `${UID}/c.docx`];
  assert.deepEqual(resumePathsToRemove(UID, listed, rows), [`${UID}/a.pdf`, `${UID}/b.pdf`, `${UID}/c.docx`]);
});

test("resumePathsToRemove: sub-folders are not files, and a placeholder file IS removed (the database would refuse otherwise)", () => {
  assert.deepEqual(resumePathsToRemove(UID, [{ name: "old", id: null }, { name: ".emptyFolderPlaceholder", id: "9" }], []), [`${UID}/.emptyFolderPlaceholder`]);
  assert.deepEqual(resumePathsToRemove(UID, [{ name: "a.pdf" }], []), [`${UID}/a.pdf`], "an entry without an id field is still a file");
});

test("resumePathsToRemove: never returns a path outside the person's own folder", () => {
  const rows = [`${OTHER}/theirs.pdf`, `${UID}/../${OTHER}/x.pdf`, `${UID}`, `${UID}/`, `${UID}/sub/deep.pdf`, "", null, undefined, `${UID}-evil/a.pdf`, `/${UID}/a.pdf`];
  const listed = [{ name: "../x.pdf", id: "1" }, { name: "a/b.pdf", id: "2" }, { name: "..", id: "3" }, { name: ".", id: "4" }, { name: "", id: "5" }];
  assert.deepEqual(resumePathsToRemove(UID, listed, rows), []);
  for (const p of resumePathsToRemove(UID, [{ name: "ok.pdf", id: "1" }], [`${UID}/fine.pdf`, `${OTHER}/no.pdf`])) assert.ok(p.startsWith(`${UID}/`));
});

test("deleteErrorMessage: each database answer has its own plain message, and the raw database text is never shown", () => {
  const msgs = new Set(["28000", "42501", "P0001", "23503", "42883", "whatever"].map((code) => deleteErrorMessage({ code, message: "SECRET internal detail relation x" })));
  assert.equal(msgs.size, 6, "six different situations, six different messages");
  for (const m of msgs) assert.ok(!/SECRET|relation|constraint|violates/i.test(m));
  assert.equal(deleteErrorMessage({ code: "PGRST202" }), deleteErrorMessage({ code: "42883" }), "a missing function reads the same however it is reported");
  assert.match(deleteErrorMessage({ code: "P0001" }), /not deleted/);
  assert.match(deleteErrorMessage({ code: null }), /still active/);
  assert.match(deleteErrorMessage({}), /still active/);
});
