import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * Guard for the rule "the app never holds a Supabase service-role (master) key", from the Big Engineering Plan.
 *
 * A service-role key skips every row-level-security rule. If one ever reached the app (a code file, a public variable, the CI
 * settings), anyone who found it could read every resume. This test fails the build when anything that looks like such a key,
 * or a way to bring one in, appears in the places the app is built from. The rules are tested against examples first (so the
 * guard itself cannot go quiet), then run over the real files.
 *
 * What it does NOT do: it cannot see a key typed into Vercel's settings page. That check is a manual line in the launch list.
 */
interface Rule { id: string; why: string; pattern: RegExp; flags: string[]; allows: string[] }

// Built from pieces so this test file never contains a real-looking key itself.
const JWT_SAMPLE = ["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", "eyJyb2xlIjoic2VydmljZV9yb2xlIn0", "c2lnbmF0dXJlc2lnbmF0dXJlc2lnbmF0dXJl"].join(".");
const SECRET_KEY_SAMPLE = "sb_" + "secret_" + "AbCdEf0123456789xyz";

const RULES: Rule[] = [
  {
    id: "service-role environment variable name",
    why: "naming the master key variable means someone plans to read it",
    pattern: /SUPABASE_SERVICE_ROLE|SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY|SUPABASE_SERVICE_KEY/i,
    flags: ["SUPABASE_SERVICE_ROLE_KEY=abc", "process.env.SUPABASE_SERVICE_ROLE_KEY", "const key = env.service_role_key", "NEXT_SUPABASE_SECRET_KEY"],
    allows: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "we deliberately do not use the service-role key", "the service role skips security rules"],
  },
  {
    id: "new-style secret key",
    why: "Supabase's new master keys start with sb_secret_",
    pattern: /sb_secret_[A-Za-z0-9_-]{8,}/,
    flags: [SECRET_KEY_SAMPLE, `key: "${SECRET_KEY_SAMPLE}"`],
    allows: ["sb_publishable_localstandin0000000000", "sb_secret_ is the prefix of a secret key", "sb_secret_abc"],
  },
  {
    id: "token that looks like a JWT",
    why: "the old service-role and anon keys are JWTs; neither belongs in a code file",
    pattern: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
    flags: [JWT_SAMPLE, `Authorization: Bearer ${JWT_SAMPLE}`],
    allows: ["eyJ", "eyJhbGciOi.short", "a.b.c", "version 1.2.3"],
  },
  {
    id: "a secret placed in a public variable",
    why: "every NEXT_PUBLIC_ variable is sent to every visitor's browser",
    pattern: /NEXT_PUBLIC_[A-Z0-9_]*(SECRET|SERVICE|PRIVATE|PASSWORD|TOKEN)/,
    flags: ["NEXT_PUBLIC_SUPABASE_SERVICE_KEY", "NEXT_PUBLIC_API_SECRET", "process.env.NEXT_PUBLIC_ADMIN_PASSWORD", "NEXT_PUBLIC_PRIVATE_KEY"],
    allows: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SITE_URL", "NEXT_PUBLIC_APP_ENV"],
  },
  {
    id: "the service_role role named in code",
    why: "asking Supabase for the service_role role from the app means using the master key",
    pattern: /["'`]service_role["'`]/,
    flags: [`role: "service_role"`, "const r = 'service_role'", "`service_role`"],
    allows: ["grant execute on function x to authenticated, service_role", "the service-role key", "service_role is mentioned in a sentence"],
  },
  {
    id: "a workflow reads a repository secret other than the built-in token",
    why: "CI must run with no keys; a Supabase key in GitHub secrets would let a pull request run with it",
    pattern: /\bsecrets\.(?!GITHUB_TOKEN\b)[A-Za-z_][A-Za-z0-9_]*/,
    flags: ["${{ secrets.SUPABASE_KEY }}", "env: KEY: ${{ secrets.PROD_DB }}"],
    allows: ["${{ secrets.GITHUB_TOKEN }}", "GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}", "keep these secrets safe"],
  },
];

test("each rule flags what it should and allows what it should (so the guard cannot silently go quiet)", () => {
  for (const rule of RULES) {
    for (const sample of rule.flags) assert.ok(rule.pattern.test(sample), `"${rule.id}" should flag: ${sample.slice(0, 60)}`);
    for (const sample of rule.allows) assert.ok(!rule.pattern.test(sample), `"${rule.id}" should allow: ${sample.slice(0, 60)}`);
  }
});

// ---- the real files ---------------------------------------------------------------------------------------------------------------
const ROOT = path.resolve(__dirname, "..");
const TEXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|md|mdx|txt|svg|yml|yaml|html)$/i;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", ".lighthouseci", "coverage"]);

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (TEXT.test(entry.name) || entry.name.startsWith(".env")) out.push(full);
  }
  return out;
}

/** Everything the deployed app is built from: its code, public files, config, environment example and CI workflows. */
function appFiles(): string[] {
  const files = [...walk(path.join(ROOT, "src")), ...walk(path.join(ROOT, "public")), ...walk(path.join(ROOT, ".github"))];
  for (const f of ["next.config.ts", "package.json", ".env.example", "vercel.json", "tsconfig.json"]) {
    const full = path.join(ROOT, f);
    if (fs.existsSync(full)) files.push(full);
  }
  return files;
}

test("the guard really looks at the app's files (not an empty list)", () => {
  const files = appFiles().map((f) => path.relative(ROOT, f).replace(/\\/g, "/"));
  assert.ok(files.length > 100, `only ${files.length} files found`);
  for (const must of ["src/lib/supabase/server.ts", "next.config.ts", ".env.example", ".github/workflows/ci.yml", "package.json"]) assert.ok(files.includes(must), `${must} is not being scanned`);
});

test("no file the app is built from contains a service-role key, a way to bring one in, or a secret in a public variable", () => {
  const problems: string[] = [];
  for (const file of appFiles()) {
    const text = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file).replace(/\\/g, "/");
    for (const rule of RULES) {
      // The workflow rule is only about workflow files; the others apply everywhere.
      if (rule.id.startsWith("a workflow") && !rel.startsWith(".github/")) continue;
      const lines = text.split("\n");
      lines.forEach((line, i) => { if (rule.pattern.test(line)) problems.push(`${rel}:${i + 1}  ${rule.id} (${rule.why})`); });
    }
  }
  assert.deepEqual(problems, [], "\n" + problems.join("\n"));
});

test(".gitignore keeps every .env file out of git, except the example", () => {
  const ignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8").split("\n").map((l) => l.trim());
  assert.ok(ignore.includes(".env*"), "the .env* rule is missing");
  assert.ok(ignore.includes("!.env.example"), "the example file must stay tracked");
  assert.ok(ignore.indexOf("!.env.example") > ignore.indexOf(".env*"), "the exception must come after the rule, or it does nothing");
});

test(".env.example holds no value for any key (it is a template, never a place for real keys)", () => {
  const lines = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8").split("\n");
  const assigned = lines.filter((l) => /^[A-Z][A-Z0-9_]*=/.test(l)).map((l) => l.split("=", 2) as [string, string]);
  assert.ok(assigned.length >= 4);
  for (const [name, value] of assigned) {
    if (/KEY|SECRET|TOKEN|PASSWORD/.test(name)) assert.equal(value.trim(), "", `${name} must be blank in the example`);
  }
});
