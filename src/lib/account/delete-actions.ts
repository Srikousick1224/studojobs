"use server";

import { sharedRateLimit } from "@/lib/security/shared-rate-limit";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/dal";
import { getSupabaseEnv } from "@/lib/env";
import { tooManyMessage } from "@/lib/security/rate-limit";
import type { ActionResult } from "@/lib/stage-e/result";
import { createClient } from "@/lib/supabase/server";
import { DELETE_PHRASE, FILES_FAILED, deleteErrorMessage, deleteInput, phraseMatches, resumePathsToRemove, usesPasswordFrom, type ListedObject } from "./delete-core";

/**
 * A student deletes their own account (migration 015). The order matters:
 *   1. check the phrase, the person, and (for password accounts) the password again
 *   2. remove the resume FILES through the Storage API (deleting storage rows with SQL would leave the files behind)
 *   3. call public.delete_my_account(), which refuses while any file is left, then deletes the account and everything that cascades from it
 *   4. clear the sign-in cookies and redirect to the public goodbye page (on success this function never returns)
 * Everything runs AS THE STUDENT. The app never holds a service-role key.
 */

type Db = Awaited<ReturnType<typeof createClient>>;
const fail = (message: string): ActionResult => ({ ok: false, message });
const PAGE = 100;

/** Every file under the person's own folder in the resumes bucket, as the Storage API sees it. */
async function listOwnFolder(db: Db, uid: string): Promise<ListedObject[]> {
  const all: ListedObject[] = [];
  for (let offset = 0; offset < 5000; offset += PAGE) {
    const { data, error } = await db.storage.from("resumes").list(uid, { limit: PAGE, offset });
    if (error) throw new Error("list failed");
    all.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return all;
}

async function removeResumeFiles(db: Db, uid: string): Promise<boolean> {
  try {
    const [listed, rows] = await Promise.all([
      listOwnFolder(db, uid),
      db.from("resumes").select("storage_path").eq("student_id", uid),
    ]);
    const paths = resumePathsToRemove(uid, listed, (rows.data ?? []).map((r) => r.storage_path));
    for (let i = 0; i < paths.length; i += PAGE) {
      const { error } = await db.storage.from("resumes").remove(paths.slice(i, i + PAGE));
      if (error) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Checks the password WITHOUT touching the real session: a throwaway client that keeps nothing, then closes the session it opened. */
async function passwordIsRight(email: string, password: string): Promise<boolean> {
  const env = getSupabaseEnv();
  if (!env) return false;
  const plain = createPlainClient(env.url, env.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  try {
    const { data, error } = await plain.auth.signInWithPassword({ email, password });
    if (error || !data.session) return false;
    await plain.auth.signOut({ scope: "local" }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

/** The account is gone, so the sign-in cookies must go too (every cookie the Supabase client set starts with "sb-"). */
async function clearSessionCookies() {
  const jar = await cookies();
  for (const c of jar.getAll()) if (c.name.startsWith("sb-")) jar.delete(c.name);
}

export async function deleteMyAccountAction(payload: unknown): Promise<ActionResult> {
  const parsed = deleteInput.safeParse(payload);
  if (!parsed.success) return fail("Please check the form.");
  if (!phraseMatches(parsed.data.phrase)) return fail(`Type “${DELETE_PHRASE}” exactly to confirm.`);

  const viewer = await getViewer();
  if (!viewer) return fail("Please sign in again.");
  if (viewer.role !== "student") return fail("Only student accounts can be deleted here. Please contact us and we will help.");

  // Every try counts, including wrong passwords: this step is a password guess for anyone holding a stolen session.
  const limit = await sharedRateLimit("delete-account", 5, 60 * 60 * 1000, viewer.id);
  if (!limit.ok) return fail(tooManyMessage(limit));

  const db = await createClient();
  const { data: auth } = await db.auth.getUser();
  if (usesPasswordFrom(auth.user?.identities)) {
    const password = parsed.data.password ?? "";
    if (!password) return fail("Enter your password to confirm.");
    if (!(await passwordIsRight(viewer.email, password))) {
      return fail("That password is not correct. If you forgot it, use “Forgot password” on the login page first.");
    }
  }

  if (!(await removeResumeFiles(db, viewer.id))) return fail(FILES_FAILED);

  const { error } = await db.rpc("delete_my_account");
  if (error) return fail(deleteErrorMessage(error));

  await clearSessionCookies();
  // The goodbye page is public, so nothing needs the session. redirect() throws on purpose, so it stays outside any try/catch.
  // Redirecting here (instead of returning and navigating in the browser) means the response itself leaves the settings page:
  // Next re-renders the current page whenever an action changes a cookie, and that page would otherwise send the person to /login.
  redirect("/account-deleted");
}
