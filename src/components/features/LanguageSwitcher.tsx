"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LANG_NAME, LANGS, LOCALE, langCookie, parseLang, t, type Lang } from "@/lib/i18n/dict";

/** Language menu. Saves the choice in a cookie (no account needed), then reloads the page data in that language. */
export function LanguageSwitcher({ lang, compact = false }: { lang: Lang; compact?: boolean }) {
  const router = useRouter();
  useEffect(() => { document.documentElement.lang = LOCALE[lang]; }, [lang]);
  return (
    <label className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600">
      <span className={compact ? "sr-only" : ""}>{t(lang, "lang.label")}</span>
      <select
        value={lang}
        onChange={(e) => { document.cookie = langCookie(parseLang(e.target.value)); router.refresh(); }}
        className="h-9 rounded-lg bg-transparent px-2 text-sm ring-1 ring-ink-200 hover:bg-ink-100"
      >
        {LANGS.map((l) => <option key={l} value={l} lang={LOCALE[l]}>{LANG_NAME[l]}</option>)}
      </select>
    </label>
  );
}
