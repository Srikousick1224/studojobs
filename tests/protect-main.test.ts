import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

/**
 * Tests for scripts/github/protect-main.sh without touching GitHub: a stand-in `gh` command records every call it receives and
 * answers like GitHub would (it echoes back what was set). So these tests prove what the script SENDS and how it REACTS; the first
 * real --apply on your repository is the only proof of what GitHub accepts, which is why the script previews by default.
 */
const ROOT = path.resolve(__dirname, "..");
const SCRIPT = path.join(ROOT, "scripts", "github", "protect-main.sh");

const FAKE_GH = `#!/usr/bin/env bash
echo "gh $*" >> "$FAKE_GH_LOG_DIR/calls.log"
case "$1" in
  auth) exit "\${FAKE_GH_AUTH_EXIT:-0}";;
  repo) if [ -n "\${FAKE_GH_REPO:-}" ]; then echo "$FAKE_GH_REPO"; exit 0; else exit 1; fi;;
  api) ;;
  *) exit 0;;
esac
shift
method="GET"; path=""; jq=""
while [ $# -gt 0 ]; do
  case "$1" in
    -X) method="$2"; shift 2;;
    --input) shift 2;;
    --jq) jq="$2"; shift 2;;
    -f) echo "field: $2" >> "$FAKE_GH_LOG_DIR/calls.log"; shift 2;;
    *) path="$1"; shift;;
  esac
done
case "$method:$path" in
  PUT:repos/*/branches/*/protection)
    if [ -n "\${FAKE_GH_FAIL_PUT:-}" ]; then echo "HTTP 403: Resource not accessible" >&2; exit 1; fi
    cat > "$FAKE_GH_LOG_DIR/protection-body.json"; exit 0;;
  PUT:repos/*/vulnerability-alerts|PUT:repos/*/automated-security-fixes|PATCH:repos/*)
    if [ -n "\${FAKE_GH_FAIL_SECURITY:-}" ]; then exit 1; fi
    exit 0;;
  GET:repos/*/branches/*/protection)
    node "$FAKE_GH_LOG_DIR/emulate-get.js" "$jq";;
  *) echo "fake gh: unexpected call $method $path" >&2; exit 1;;
esac
`;

const EMULATE_GET = `
const fs = require("fs");
const body = JSON.parse(fs.readFileSync(process.env.FAKE_GH_LOG_DIR + "/protection-body.json", "utf8"));
const drift = !!process.env.FAKE_GH_DRIFT;
const answers = {
  '.required_status_checks.contexts | sort | join(" | ")': drift ? "Secret scan" : [...body.required_status_checks.contexts].sort().join(" | "),
  ".required_pull_request_reviews.required_approving_review_count": drift ? 0 : body.required_pull_request_reviews.required_approving_review_count,
  ".allow_force_pushes.enabled": drift ? true : body.allow_force_pushes,
  ".allow_deletions.enabled": drift ? true : body.allow_deletions,
};
const expr = process.argv[2];
if (!(expr in answers)) { console.error("fake gh does not know this expression: " + expr); process.exit(1); }
console.log(String(answers[expr]));
`;

/** The part of GitHub's branch-protection request these tests look at. */
interface ProtectionBody {
  required_status_checks: { strict: boolean; contexts: string[] };
  required_pull_request_reviews: { required_approving_review_count: number; dismiss_stale_reviews: boolean };
  required_conversation_resolution: boolean;
  allow_force_pushes: boolean;
  allow_deletions: boolean;
  enforce_admins: boolean;
  restrictions: unknown;
}
interface Run { status: number | null; out: string; calls: string[]; body: ProtectionBody | null }
function run(args: string[], env: Record<string, string> = {}, { withGh = true }: { withGh?: boolean } = {}): Run {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "protect-main-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  if (withGh) { fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 }); fs.writeFileSync(path.join(dir, "emulate-get.js"), EMULATE_GET); }
  else { // a PATH that has the basic tools but no `gh`
    for (const tool of ["sed", "cat", "printf", "echo", "bash", "env", "dirname"]) {
      const found = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
      if (found.startsWith("/")) fs.symlinkSync(found, path.join(bin, tool));
    }
  }
  const nodeDir = path.dirname(process.execPath);
  const result = spawnSync("bash", [SCRIPT, ...args], {
    cwd: ROOT, encoding: "utf8", timeout: 30000,
    env: { NODE_ENV: "test", PATH: `${bin}${withGh ? `:${nodeDir}:/usr/bin:/bin` : ""}`, FAKE_GH_LOG_DIR: dir, HOME: dir, ...env }, // a deliberately tiny environment (Next's types insist on NODE_ENV)
  });
  const callsFile = path.join(dir, "calls.log"), bodyFile = path.join(dir, "protection-body.json");
  const calls = fs.existsSync(callsFile) ? fs.readFileSync(callsFile, "utf8").split("\n").filter(Boolean) : [];
  const body = fs.existsSync(bodyFile) ? JSON.parse(fs.readFileSync(bodyFile, "utf8")) : null;
  fs.rmSync(dir, { recursive: true, force: true });
  return { status: result.status, out: `${result.stdout}${result.stderr}`, calls, body };
}
/** The protection request the script sent (fails with the script's own output if it sent none). */
function sent(r: Run): ProtectionBody { assert.ok(r.body, `the script sent no protection request. Output: ${r.out}`); return r.body; }
const changed = (calls: string[]) => calls.filter((c) => /-X (PUT|PATCH|POST|DELETE)/.test(c));

function workflowJobNames(): string[] {
  const text = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  return [...text.matchAll(/^  [A-Za-z0-9_-]+:\n    name: (.+)$/gm)].map((m) => m[1].trim());
}

/** These tests start bash with a tiny Linux PATH, which cannot work on Windows. They still all run on GitHub CI (Ubuntu). */
const bashTest = (name: string, fn: () => void) => test(name, { skip: process.platform === "win32" ? "needs Linux bash (runs on GitHub CI)" : false }, fn);

bashTest("the three required checks are exactly the job names in .github/workflows/ci.yml (a wrong name would block every merge forever)", () => {
  const names = workflowJobNames();
  assert.equal(names.length, 3, `found ${names.length} jobs: ${names.join(" | ")}`);
  const r = run(["acme/studojob", "--apply"]);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual([...sent(r).required_status_checks.contexts].sort(), [...names].sort());
});

bashTest("preview (the default) changes nothing and says so", () => {
  const r = run(["acme/studojob"]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /PREVIEW ONLY\. Nothing was changed/);
  assert.match(r.out, /--apply/);
  assert.equal(changed(r.calls).length, 0, `unexpected changes: ${changed(r.calls).join(" ; ")}`);
  assert.equal(r.body, null);
  for (const job of workflowJobNames()) assert.ok(r.out.includes(job), `the preview should list ${job}`);
});

bashTest("--apply sends the protection rules GitHub needs for a safe main branch", () => {
  const r = run(["acme/studojob", "--apply"]);
  assert.equal(r.status, 0, r.out);
  assert.ok(r.calls.some((c) => c === "gh api -X PUT repos/acme/studojob/branches/main/protection --input -"), r.calls.join("\n"));
  const b = sent(r);
  assert.equal(b.required_status_checks.strict, true, "main must be up to date before merging");
  assert.equal(b.required_pull_request_reviews.required_approving_review_count, 1);
  assert.equal(b.required_pull_request_reviews.dismiss_stale_reviews, true);
  assert.equal(b.required_conversation_resolution, true);
  assert.equal(b.allow_force_pushes, false);
  assert.equal(b.allow_deletions, false);
  assert.equal(b.enforce_admins, false, "the founder keeps an emergency override");
  assert.equal(b.restrictions, null);
  assert.match(r.out, /All set/);
});

bashTest("--apply also switches on Dependabot alerts, security updates, secret scanning and push protection", () => {
  const r = run(["acme/studojob", "--apply"]);
  const calls = r.calls.join("\n");
  assert.match(calls, /-X PUT repos\/acme\/studojob\/vulnerability-alerts/);
  assert.match(calls, /-X PUT repos\/acme\/studojob\/automated-security-fixes/);
  assert.match(calls, /-X PATCH repos\/acme\/studojob/);
  assert.match(calls, /field: security_and_analysis\[secret_scanning\]\[status\]=enabled/);
  assert.match(calls, /field: security_and_analysis\[secret_scanning_push_protection\]\[status\]=enabled/);
});

bashTest("REVIEWS sets the number of required approvals (0 for someone working alone, still a pull request and passing checks)", () => {
  const solo = run(["acme/studojob", "--apply"], { REVIEWS: "0" });
  assert.equal(solo.status, 0, solo.out);
  assert.equal(sent(solo).required_pull_request_reviews.required_approving_review_count, 0);
  assert.ok(sent(solo).required_pull_request_reviews, "a pull request is still required");
  const two = run(["acme/studojob", "--apply"], { REVIEWS: "2" });
  assert.equal(sent(two).required_pull_request_reviews.required_approving_review_count, 2);
});

bashTest("a REVIEWS value that is not a number from 0 to 6 is refused before anything is sent", () => {
  for (const bad of ["abc", "9", "-1", "1; rm -rf /", ""]) {
    if (bad === "") continue; // empty means "use the default"
    const r = run(["acme/studojob", "--apply"], { REVIEWS: bad });
    assert.equal(r.status, 2, `REVIEWS=${bad}: ${r.out}`);
    assert.equal(changed(r.calls).length, 0);
  }
});

bashTest("a repository name that is not OWNER/REPO is refused", () => {
  for (const bad of ["studojob", "a b/c", "--apply-not"]) {
    const r = run([bad]);
    assert.notEqual(r.status, 0, bad);
    assert.equal(changed(r.calls).length, 0);
  }
  const r = run(["studojob", "--apply"]);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /OWNER\/REPO/);
});

bashTest("with no repository named, it uses the repository of the current folder, or asks you to name one", () => {
  const found = run(["--apply"], { FAKE_GH_REPO: "acme/found-here" });
  assert.equal(found.status, 0, found.out);
  assert.ok(found.calls.some((c) => c.includes("repos/acme/found-here/branches/main/protection")));
  const none = run(["--apply"]);
  assert.equal(none.status, 2, none.out);
  assert.match(none.out, /Say which repository/);
  assert.equal(changed(none.calls).length, 0);
});

bashTest("not signed in to GitHub: it stops with a clear message and changes nothing", () => {
  const r = run(["acme/studojob", "--apply"], { FAKE_GH_AUTH_EXIT: "1" });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /gh auth login/);
  assert.equal(changed(r.calls).length, 0);
});

bashTest("the GitHub CLI missing: it says how to install it", () => {
  const r = run(["acme/studojob", "--apply"], {}, { withGh: false });
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /cli\.github\.com/);
});

bashTest("if GitHub ends up with different settings than were asked for, the script says so and fails", () => {
  const r = run(["acme/studojob", "--apply"], { FAKE_GH_DRIFT: "1" });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /required checks: NOT as expected/);
  assert.match(r.out, /force-push blocked: NOT as expected/);
  assert.doesNotMatch(r.out, /All set/);
});

bashTest("security scanners a plan cannot have are skipped with a message; the branch protection itself still succeeds", () => {
  const r = run(["acme/studojob", "--apply"], { FAKE_GH_FAIL_SECURITY: "1" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Dependabot alerts: could not be switched on/);
  assert.match(r.out, /secret scanning and push protection: not available/);
  assert.match(r.out, /All set/);
});

bashTest("if GitHub refuses the branch protection itself (for example you are not an admin), the script fails and never says 'All set'", () => {
  const r = run(["acme/studojob", "--apply"], { FAKE_GH_FAIL_PUT: "1" });
  assert.notEqual(r.status, 0, r.out);
  assert.doesNotMatch(r.out, /All set/);
});

test("the script never contains a token, and never reads a secret from the environment", () => {
  const text = fs.readFileSync(SCRIPT, "utf8");
  assert.doesNotMatch(text, /ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/);
  assert.doesNotMatch(text, /GITHUB_TOKEN|GH_TOKEN/);
});
