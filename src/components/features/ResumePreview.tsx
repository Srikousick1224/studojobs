import { safeLink, tidyDraft, type ResumeDraft } from "@/lib/resume-builder/core";

const when = (a: string, b: string) => [a, b].filter(Boolean).join(" – ");
/** Only https addresses become clickable links. */
function L({ href }: { href: string }) {
  return safeLink(href) ? <a href={href} rel="noopener noreferrer" className="underline">{href.replace(/^https:\/\//, "")}</a> : <span>{href}</span>;
}
function H({ children }: { children: string }) {
  return <h3 className="mt-4 border-b border-black/30 pb-0.5 text-[11pt] font-bold uppercase tracking-wide">{children}</h3>;
}

/** The printed résumé: black on white (also in dark mode), A4, only https links are clickable. */
export function ResumePreview({ draft }: { draft: ResumeDraft }) {
  const d = tidyDraft(draft);
  return (
    <article id="resume-paper" className="resume-paper mx-auto w-full max-w-[210mm] bg-white p-[14mm] font-sans text-[10pt] leading-snug text-black shadow-soft ring-1 ring-ink-100">
      <header className="text-center">
        <h2 className="text-[18pt] font-bold">{d.name || "Your name"}</h2>
        {d.headline && <p className="text-[11pt]">{d.headline}</p>}
        <p className="mt-1 flex flex-wrap justify-center gap-x-3">
          {[d.email, d.phone, d.location].filter(Boolean).map((x) => <span key={x}>{x}</span>)}
          {d.links.map((l) => <L key={l} href={l} />)}
        </p>
      </header>
      {d.summary && (<><H>Summary</H><p className="mt-1 whitespace-pre-line">{d.summary}</p></>)}
      {d.education.length > 0 && (
        <><H>Education</H>
          {d.education.map((e, i) => (
            <div key={i} className="mt-1 flex justify-between gap-4">
              <div><span className="font-semibold">{e.school}</span>{e.degree && <>, {e.degree}</>}{e.score && <> · {e.score}</>}</div>
              <div className="shrink-0">{when(e.start, e.end)}</div>
            </div>
          ))}
        </>
      )}
      {d.experience.length > 0 && (
        <><H>Experience</H>
          {d.experience.map((e, i) => (
            <div key={i} className="mt-1.5">
              <div className="flex justify-between gap-4"><div><span className="font-semibold">{e.title}</span>{e.org && <>, {e.org}</>}</div><div className="shrink-0">{when(e.start, e.end)}</div></div>
              {e.bullets.length > 0 && <ul className="ml-5 list-disc">{e.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>}
            </div>
          ))}
        </>
      )}
      {d.projects.length > 0 && (
        <><H>Projects</H>
          {d.projects.map((p, i) => (
            <div key={i} className="mt-1.5">
              <div><span className="font-semibold">{p.name}</span>{p.link && <> · <L href={p.link} /></>}</div>
              {p.bullets.length > 0 && <ul className="ml-5 list-disc">{p.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>}
            </div>
          ))}
        </>
      )}
      {d.skills.length > 0 && (<><H>Skills</H><p className="mt-1">{d.skills.join(" · ")}</p></>)}
      {d.certifications.length > 0 && (<><H>Certifications</H><ul className="ml-5 mt-1 list-disc">{d.certifications.map((c, i) => <li key={i}>{c}</li>)}</ul></>)}
    </article>
  );
}
