import { z } from "zod";

/**
 * The pure rules for "a student deletes their own account" (migration 015, Big Engineering Plan section 7).
 * No database and no "server-only", so every rule here is unit-tested in tests/account-delete-core.test.ts.
 * The steps themselves (check the person, remove the files, call the database function) live in delete-actions.ts.
 */

export const DELETE_PHRASE = "delete my account";

/** Case and extra spaces do not matter: phone keyboards capitalise the first letter and people add a trailing space. */
export function phraseMatches(input: string): boolean {
  return input.trim().replace(/\s+/g, " ").toLowerCase() === DELETE_PHRASE;
}

export const deleteInput = z.object({
  phrase: z.string().max(100),
  password: z.string().max(256).optional(),
});

/**
 * "email" accounts have a StudoJob password; accounts that only use Google do not (there is nothing to re-check).
 * Decided on the SERVER from the identities Supabase holds, never from anything the browser says.
 */
export function usesPasswordFrom(identities: { provider: string }[] | null | undefined): boolean {
  const providers = (identities ?? []).map((i) => i.provider);
  return providers.length === 0 || providers.includes("email");
}

/** One entry of a Storage API folder listing. Folders come back with id null. */
export interface ListedObject {
  name: string;
  id?: string | null;
}

const safeName = (name: string) => name.length > 0 && !name.includes("/") && name !== "." && name !== "..";

/**
 * Full paths of the resume files to remove: whatever the folder listing shows plus whatever the person's resume rows point to.
 * Only paths inside the person's OWN folder are ever returned, so a wrong row or an odd file name can never make us remove someone else's file.
 */
export function resumePathsToRemove(uid: string, listed: ListedObject[], rowPaths: (string | null | undefined)[]): string[] {
  const prefix = `${uid}/`;
  const found = new Set<string>();
  for (const o of listed) {
    if (o.id === null) continue; // a sub-folder, not a file
    if (safeName(o.name)) found.add(prefix + o.name);
  }
  for (const p of rowPaths) {
    if (!p || !p.startsWith(prefix)) continue;
    const rest = p.slice(prefix.length);
    if (safeName(rest)) found.add(p);
  }
  return [...found].sort();
}

export const FILES_FAILED = "We could not remove your resume files, so your account was not deleted. Please try again.";

/** Turns the database's answer into words a student can act on. Never repeats the raw database text. */
export function deleteErrorMessage(error: { code?: string | null; message?: string | null }): string {
  switch (error.code) {
    case "28000":
      return "Please sign in again, then try once more.";
    case "42501":
      return "Only student accounts can be deleted here. Please contact us and we will help.";
    case "P0001":
      return "We could not remove all your resume files, so your account was not deleted. Please try again.";
    case "23503":
      return "Your account is linked to other records, so we need to delete it for you. Please contact us.";
    case "42883":
    case "PGRST202":
      return "Account deletion is not switched on yet. Please contact us and we will delete your account.";
    default:
      return "We could not delete your account. It is still active, but your resume files may already be gone. Please try again, or contact us.";
  }
}
