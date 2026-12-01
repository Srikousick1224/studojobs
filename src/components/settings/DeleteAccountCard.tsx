"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ResultNote, SettingsCard, useAction } from "@/components/settings/controls";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { PasswordField } from "@/components/ui/PasswordField";
import { deleteMyAccountAction } from "@/lib/account/delete-actions";
import { DELETE_PHRASE } from "@/lib/account/delete-core";

/**
 * Students delete their own account here (migration 015). The server decides everything that matters:
 * the phrase, the password (for password accounts), the role and the rate limit are all checked again there.
 * This card only has to ask clearly and say what happens. On success the server redirects to /account-deleted by itself.
 */
export function DeleteAccountCard({ usesPassword }: { usesPassword: boolean }) {
  const [open, setOpen] = useState(false);
  const wasOpened = useRef(false);

  // After Cancel, put the focus back on the button that opened the form, so a keyboard user is not dropped at the top of the page.
  useEffect(() => {
    if (!open && wasOpened.current) document.getElementById("delete-open")?.focus();
  }, [open]);

  return (
    <SettingsCard danger title="Delete account" text="This removes your account and everything in it, for good. We cannot bring it back.">
      <ul className="list-disc space-y-1 pl-5 text-sm text-ink-600">
        <li>Your profile, education and skills, and your settings.</li>
        <li>Your resumes, including the files themselves.</li>
        <li>Your applications and interview records. Employers will no longer see them.</li>
        <li>Your saved jobs, notifications and the reports you sent.</li>
        <li>Your community posts, comments, likes and bookmarks. Replies other people wrote under your posts go with them.</li>
      </ul>
      <p className="text-sm text-ink-500">
        Want a copy first? <a href="/api/account/export" download className="font-semibold text-brand-700 underline underline-offset-2">Download my data</a> before you continue.
      </p>
      {open ? (
        <DeleteForm usesPassword={usesPassword} onCancel={() => setOpen(false)} />
      ) : (
        <Button id="delete-open" variant="secondary" className="text-rose-700" onClick={() => { wasOpened.current = true; setOpen(true); }}>
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete my account…
        </Button>
      )}
    </SettingsCard>
  );
}

/** Its own component, so closing the form throws away everything typed and every old message. */
function DeleteForm({ usesPassword, onCancel }: { usesPassword: boolean; onCancel: () => void }) {
  const [phrase, setPhrase] = useState("");
  const [password, setPassword] = useState("");
  const del = useAction();

  useEffect(() => { document.getElementById("del-phrase")?.focus(); }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    // On success the server redirects to /account-deleted by itself; only a refusal comes back here, as a message.
    del.run(() => deleteMyAccountAction({ phrase, password: usesPassword ? password : undefined }));
  }

  return (
    <form id="delete-form" onSubmit={submit} className="max-w-md space-y-4 rounded-xl bg-rose-50 p-4 ring-1 ring-rose-200" noValidate>
      <Input
        id="del-phrase"
        label={`Type “${DELETE_PHRASE}” to confirm`}
        value={phrase}
        onChange={(e) => setPhrase(e.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      {usesPassword && (
        <PasswordField id="del-password" label="Your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" hint="We ask again so nobody else can delete your account from a shared computer." />
      )}
      <ResultNote result={del.result} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="danger" disabled={del.pending} aria-busy={del.pending}>
          {del.pending ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Deleting…</> : <><Trash2 className="h-4 w-4" aria-hidden="true" /> Delete my account for good</>}
        </Button>
        <Button type="button" variant="ghost" disabled={del.pending} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
