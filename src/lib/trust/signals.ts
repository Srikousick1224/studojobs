/**
 * Advisory "red flag" signals for moderators (no network, no database, safe on server and client).
 *
 * Why this exists: the plan's hard rule is "no listing may ever ask a student for money", and a company's contact email should
 * be on the company's own domain. A person still makes every decision. These functions only point at the words or facts a
 * moderator should look at first, and show the exact text that triggered each flag so the moderator can judge it.
 *
 * Honest limits: text rules miss clever wording and sometimes flag honest text. A listing with no signals is NOT proof it is
 * genuine, and a listing with signals is NOT proof it is a scam. Nothing here rejects, hides or publishes anything.
 */

export type SignalLevel = "high" | "medium" | "low";

export interface Signal {
  id: string;
  level: SignalLevel;
  title: string;
  /** One plain sentence: why a moderator should care. */
  detail: string;
  /** The exact words (or value) that triggered it, shortened. Empty when the signal is about something missing. */
  evidence?: string;
}

const ORDER: Record<SignalLevel, number> = { high: 0, medium: 1, low: 2 };
const sortSignals = (s: Signal[]) => [...s].sort((a, b) => ORDER[a.level] - ORDER[b.level]);

// ---------------------------------------------------------------------------------------------------------------------
// Domains
// ---------------------------------------------------------------------------------------------------------------------
const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.in", "yahoo.co.in", "yahoo.co.uk", "ymail.com", "rocketmail.com",
  "outlook.com", "outlook.in", "hotmail.com", "hotmail.co.in", "live.com", "live.in", "msn.com", "aol.com", "icloud.com",
  "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me", "rediffmail.com", "rediff.com", "gmx.com", "mail.com",
  "yandex.com", "zohomail.com", "zohomail.in", "tutanota.com", "tuta.com",
]);

const DISPOSABLE = new Set([
  "mailinator.com", "10minutemail.com", "guerrillamail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "sharklasers.com",
  "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com", "fakeinbox.com", "mintemail.com",
  "moakt.com", "tmpmail.org", "emailondeck.com", "burnermail.io",
]);

/** Free subdomains: normal for a two-person startup, so only a low signal. */
const FREE_HOSTING = ["wixsite.com", "blogspot.com", "weebly.com", "wordpress.com", "github.io", "netlify.app", "vercel.app", "pages.dev", "web.app", "firebaseapp.com", "herokuapp.com", "onrender.com", "carrd.co", "godaddysites.com", "business.site"];

const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "cutt.ly", "rb.gy", "is.gd", "shorturl.at", "t.me", "wa.me", "forms.gle"]);

/** Second-level public suffixes, so "acme.co.in" is read as one company domain and not as "co.in". Not the full public-suffix list. */
const TWO_LEVEL_SUFFIX = new Set([
  "co.in", "org.in", "net.in", "ac.in", "edu.in", "gov.in", "res.in", "firm.in", "gen.in", "ind.in", "co.uk", "org.uk", "ac.uk",
  "gov.uk", "com.au", "net.au", "org.au", "edu.au", "co.nz", "co.za", "com.sg", "com.my", "com.br", "co.jp", "com.cn", "com.hk",
  "com.pk", "com.bd", "com.lk", "com.np", "co.id", "com.ph", "com.ng",
]);

export function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at < 0 ? "" : email.slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
}

export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const lastTwo = parts.slice(-2).join(".");
  return TWO_LEVEL_SUFFIX.has(lastTwo) ? parts.slice(-3).join(".") : lastTwo;
}

export const isFreeMailDomain = (domain: string) => FREE_MAIL.has(registrableDomain(domain)) || FREE_MAIL.has(domain.toLowerCase());
export const isDisposableDomain = (domain: string) => DISPOSABLE.has(registrableDomain(domain)) || DISPOSABLE.has(domain.toLowerCase());

/** Host of a web address with a leading "www." removed, or "" if it is not a valid address. */
export function websiteHost(website: string | null | undefined): string {
  if (!website) return "";
  try {
    return new URL(website).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------------------------------------------------
const NEGATORS = new Set([
  "no", "not", "never", "without", "zero", "nil", "free", "nothing", "none", "neither", "nor", "avoid", "beware",
  "don't", "dont", "doesn't", "doesnt", "cannot", "can't", "cant", "won't", "wont", "isn't", "isnt", "aren't", "arent",
]);

const clean = (t: string) => t.replace(/[.,;:!?()"'`]+$/g, "").replace(/^[.,;:!?()"'`]+/g, "");

/**
 * Is the matched phrase denied in the same sentence ("No registration fee", "we never ask for a deposit")?
 * Looks at up to 5 words before and 2 after the match, inside the same sentence only.
 */
function isNegated(text: string, index: number, length: number): boolean {
  const before = text.slice(0, index);
  const sentenceBefore = before.slice(Math.max(before.lastIndexOf("."), before.lastIndexOf("!"), before.lastIndexOf("?"), before.lastIndexOf(";")) + 1);
  const wordsBefore = sentenceBefore.trim().split(/\s+/).filter(Boolean).slice(-5).map(clean);
  const after = text.slice(index + length);
  const sentenceAfter = after.split(/[.!?;]/)[0] ?? "";
  const wordsAfter = sentenceAfter.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(clean);
  return [...wordsBefore, ...wordsAfter].some((w) => NEGATORS.has(w));
}

/**
 * Everything a student can read in a listing, with sentence breaks between fields.
 * `lower` is what the rules read; `shown` is the same text in its original capitals, used only to quote evidence to the moderator.
 */
function listingText(l: ListingForReview): { lower: string; shown: string } {
  const parts = [l.title, l.summary, ...(l.responsibilities ?? []), ...(l.requirements ?? []), ...(l.perks ?? [])];
  const shown = parts.filter(Boolean).join(" . ").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ");
  return { lower: shown.toLowerCase(), shown };
}

/** A short quote around the match, cut at word boundaries, with the internal field separator shown as " | ". */
const snippet = (text: string, index: number, length: number) => {
  let start = Math.max(0, index - 30);
  if (start > 0) {
    const sp = text.indexOf(" ", start);
    if (sp !== -1 && sp < index) start = sp + 1;
  }
  let end = Math.min(text.length, index + length + 30);
  if (end < text.length) {
    const sp = text.lastIndexOf(" ", end);
    if (sp > index + length) end = sp;
  }
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim().replace(/ \. /g, " | ")}${end < text.length ? "…" : ""}`;
};

/** First un-negated match of any pattern, or null. */
function firstUnnegated(text: string, patterns: RegExp[]): { index: number; length: number } | null {
  for (const re of patterns) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of text.matchAll(g)) {
      if (m.index === undefined) continue;
      if (!isNegated(text, m.index, m[0].length)) return { index: m.index, length: m[0].length };
    }
  }
  return null;
}

const FEE_WORDS = "(?:registration|enrol(?:l)?ment|joining|training|security|processing|admission|application|kit|laptop|id[- ]?card|verification|onboarding|certification|course|booking|confirmation|refundable|token)";

/** Asking a student to pay. "We pay Rs 15,000" must NOT match: the payer has to be the candidate. */
const MONEY_REQUEST: RegExp[] = [
  new RegExp(`\\b${FEE_WORDS}\\s+(?:fee|fees|charge|charges|deposit|amount|payment)\\b`),
  /\b(?:refundable|non[- ]refundable)\s+(?:deposit|fee|amount)\b/,
  /\bsecurity deposit\b/,
  /\b(?:you|candidates?|students?|applicants?|interns?|freshers?)\s+(?:will\s+|would\s+)?(?:need\s+to\s+|have\s+to\s+|has\s+to\s+|must\s+|should\s+|shall\s+|are\s+required\s+to\s+|required\s+to\s+)?(?:pay|deposit|transfer|send)\b/,
  /\bpay(?:ment)?\s+(?:a\s+|an\s+)?(?:small\s+|nominal\s+|one[- ]time\s+)?(?:fee|amount|deposit|charge)s?\b/,
  /\b(?:pay|send|transfer|deposit)\s+(?:rs\.?|inr|₹)\s*\d[\d,]*\s+(?:to|for|as|before|and)\b/,
  /\b(?:buy|purchase)\s+(?:our|the|a|your)\s+(?:kit|laptop|software|course|package|plan|training)\b/,
];

const PAYMENT_METHOD = [/\b(?:upi|paytm|phonepe|gpay|google ?pay|bhim|net ?banking|ifsc|bank transfer|western union|bitcoin|crypto(?:currency)?|gift cards?)\b/];

const SENSITIVE_DOCS = [/\b(?:aadhaar|aadhar|pan card|passport|bank (?:account|details|statement|passbook)|credit card|debit card|cvv|otp|atm pin|password|selfie with)\b/];

const CHAT_ONLY = [/\b(?:whats\s?app|telegram|signal app|wechat|insta(?:gram)?\s*dm|dm me|text me)\b/];
const PHONE = [/(?<![\d,.])(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/, /\+\d{1,3}[\s-]?\d{6,12}(?!\d)/];

const TOO_GOOD = [
  /\b(?:guaranteed|assured)\s+(?:job|placement|selection|income|salary|returns?)\b/,
  /\b100\s*%\s*(?:job|placement|guarantee|guaranteed|selection)\b/,
  /\b(?:no|without)\s+interview\b/,
  /\blimited\s+seats?\b/,
  /\bearn\s+(?:up\s*to\s+|upto\s+)?(?:rs\.?|inr|₹)\s*\d[\d,]*\s*(?:per|\/|a)\s*(?:day|daily|week|hour)\b/,
  /\b(?:work from home|online)\s+(?:and\s+)?earn\b/,
];

const EMAIL_RE = /[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)([a-z0-9.-]+\.[a-z]{2,})(?:[/?#][^\s]*)?/gi;

// ---------------------------------------------------------------------------------------------------------------------
// Listing signals
// ---------------------------------------------------------------------------------------------------------------------
export interface ListingForReview {
  title: string;
  summary: string;
  responsibilities?: string[];
  requirements?: string[];
  perks?: string[];
  type?: string;
  level?: string;
  employment?: string;
  is_paid?: boolean;
  pay_min?: number | string | null;
  pay_max?: number | string | null;
  pay_period?: string | null;
  pay_currency?: string;
}

/** Beginner roles paying at least this much per month (INR) are worth a second look. Adjustable. */
export const HIGH_BEGINNER_PAY_INR_PER_MONTH = 100_000;

export function listingSignals(l: ListingForReview): Signal[] {
  const out: Signal[] = [];
  const { lower: text, shown } = listingText(l);
  // Lower-casing can change the length of rare characters; if it did, quote the lower-case text so positions stay correct.
  const quote = shown.length === text.length ? shown : text;
  const add = (s: Signal) => out.push(s);

  const money = firstUnnegated(text, MONEY_REQUEST);
  if (money) {
    add({
      id: "asks-for-money", level: "high", title: "May ask the student to pay",
      detail: "Hard rule: no listing may ask a student for money (fees, deposits, kits). Read the full text before publishing.",
      evidence: snippet(quote, money.index, money.length),
    });
  }

  const docs = firstUnnegated(text, SENSITIVE_DOCS);
  if (docs) {
    add({
      id: "sensitive-documents", level: "high", title: "Mentions sensitive documents or credentials",
      detail: "Employers must not ask for identity documents, bank details, OTPs or passwords in a listing.",
      evidence: snippet(quote, docs.index, docs.length),
    });
  }

  const method = firstUnnegated(text, PAYMENT_METHOD);
  if (method) {
    add({
      id: "payment-method", level: "medium", title: "Mentions a payment method",
      detail: "UPI, wallets, bank transfer or crypto in a job listing usually means money is being collected.",
      evidence: snippet(quote, method.index, method.length),
    });
  }

  const chat = firstUnnegated(text, CHAT_ONLY);
  const phone = firstUnnegated(text, PHONE);
  if (chat || phone) {
    const hit = chat ?? phone!;
    add({
      id: "contact-outside-platform", level: "medium", title: "Moves the conversation off StudoJob",
      detail: "A chat app or a phone number in the listing can pull students into private chats. Applications should go through StudoJob.",
      evidence: snippet(quote, hit.index, hit.length),
    });
  }

  const freeEmails: string[] = [];
  for (const m of text.matchAll(EMAIL_RE)) if (isFreeMailDomain(m[1])) freeEmails.push(m[0]);
  if (freeEmails.length > 0) {
    add({
      id: "free-mail-in-text", level: "medium", title: "Free email address in the listing",
      detail: "A company that is really hiring normally uses an address on its own domain.",
      evidence: freeEmails[0],
    });
  }

  const links: string[] = [];
  for (const m of text.matchAll(URL_RE)) if (SHORTENERS.has(registrableDomain(m[1]))) links.push(m[0]);
  if (links.length > 0) {
    add({
      id: "short-link", level: "medium", title: "Shortened or chat link",
      detail: "Short links and chat links hide where the student will land.",
      evidence: links[0],
    });
  }

  const good = firstUnnegated(text, TOO_GOOD);
  if (good) {
    add({
      id: "too-good-to-be-true", level: "medium", title: "Too-good-to-be-true wording",
      detail: "Guarantees, no-interview hiring and \"earn per day\" claims are common in scam listings.",
      evidence: snippet(quote, good.index, good.length),
    });
  }

  if ((l.pay_currency ?? "INR") === "INR" && l.is_paid && (l.level === "internship" || l.level === "entry")) {
    const max = Number(l.pay_max);
    const monthly = l.pay_period === "month" ? max : l.pay_period === "year" ? max / 12 : NaN;
    if (Number.isFinite(monthly) && monthly >= HIGH_BEGINNER_PAY_INR_PER_MONTH) {
      add({
        id: "high-pay-for-beginner", level: "medium", title: "Unusually high pay for a beginner role",
        detail: `About ₹${Math.round(monthly).toLocaleString("en-IN")} a month for an ${l.level}-level role. Check that the company and the role are real.`,
        evidence: `${l.level} level`,
      });
    }
  }

  const detailChars = [l.summary, ...(l.responsibilities ?? []), ...(l.requirements ?? [])].join(" ").trim().length;
  if (detailChars < 120) {
    add({
      id: "thin-description", level: "low", title: "Very little detail about the work",
      detail: "Under about 120 characters of description. Students cannot tell what they would actually do.",
      evidence: `${detailChars} characters`,
    });
  }

  const letters = l.title.replace(/[^A-Za-z]/g, "");
  const upper = letters.replace(/[^A-Z]/g, "").length;
  if ((letters.length >= 10 && upper / letters.length > 0.7) || /!{2,}/.test(l.title)) {
    add({
      id: "shouting-title", level: "low", title: "Title is SHOUTING or full of exclamation marks",
      detail: "Often a sign of mass-posted or low-quality listings.",
      evidence: l.title.slice(0, 80),
    });
  }

  if (l.is_paid === false && l.employment === "full_time" && l.type === "job") {
    add({
      id: "unpaid-full-time-job", level: "low", title: "Unpaid full-time job",
      detail: "Unpaid roles are allowed when clearly disclosed, but an unpaid full-time job (not an internship) deserves a look.",
    });
  }

  return sortSignals(out);
}

// ---------------------------------------------------------------------------------------------------------------------
// Company signals and the human verification checklist
// ---------------------------------------------------------------------------------------------------------------------
export interface CompanyForReview {
  name: string;
  business_email: string;
  website?: string | null;
  registration_number?: string | null;
}

export function companySignals(c: CompanyForReview): Signal[] {
  const out: Signal[] = [];
  const domain = emailDomain(c.business_email);
  const host = websiteHost(c.website);

  if (domain && isDisposableDomain(domain)) {
    out.push({ id: "disposable-email", level: "high", title: "Throw-away email address", detail: "This domain gives out temporary inboxes. A real company does not verify with one.", evidence: domain });
  } else if (domain && isFreeMailDomain(domain)) {
    out.push({ id: "free-mail", level: "high", title: "Business email is on a free mail service", detail: "Ask for an address on the company's own domain, for example name@company.com.", evidence: domain });
  } else if (domain && host && registrableDomain(domain) !== registrableDomain(host)) {
    out.push({ id: "email-website-mismatch", level: "medium", title: "Email domain does not match the website", detail: "The business email and the company website should share a domain, unless the company can explain why not.", evidence: `${domain} vs ${host}` });
  }

  if (!host) {
    out.push({ id: "no-website", level: "medium", title: c.website ? "Website address looks invalid" : "No website given", detail: "A real business almost always has some web presence. Ask for a website or a public company page." });
  } else if (FREE_HOSTING.some((h) => host === h || host.endsWith(`.${h}`))) {
    out.push({ id: "free-hosting", level: "low", title: "Website is on a free hosting address", detail: "Normal for a very early startup, but ask whether they have their own domain.", evidence: host });
  }

  if (!c.registration_number || c.registration_number.trim().length < 3) {
    out.push({ id: "no-registration", level: "low", title: "No registration number given", detail: "Ask for a registration, GST or LLP number you can check on the official register." });
  }

  return sortSignals(out);
}

export interface ChecklistItem {
  id: string;
  /** "auto" items were worked out by the computer from the form. "manual" items are done by the moderator. */
  kind: "auto" | "manual";
  state: "pass" | "fail" | "unknown" | "todo";
  label: string;
  detail?: string;
}

/** The plan's company check: own-domain email, real website, real registration, a person talks to them, no red flags. */
export function verificationChecklist(c: CompanyForReview): ChecklistItem[] {
  const domain = emailDomain(c.business_email);
  const host = websiteHost(c.website);
  const signals = companySignals(c);

  let emailState: ChecklistItem["state"] = "unknown";
  let emailDetail = "No website to compare with.";
  if (!domain) { emailState = "fail"; emailDetail = "No valid email address."; }
  else if (isDisposableDomain(domain) || isFreeMailDomain(domain)) { emailState = "fail"; emailDetail = `${domain} is not a company domain.`; }
  else if (host) {
    const same = registrableDomain(domain) === registrableDomain(host);
    emailState = same ? "pass" : "fail";
    emailDetail = same ? `${domain} matches ${host}.` : `${domain} does not match ${host}.`;
  }

  const hasHigh = signals.some((s) => s.level === "high");
  const hasMedium = signals.some((s) => s.level === "medium");
  return [
    { id: "own-domain-email", kind: "auto", state: emailState, label: "Contact email is on the company's own domain", detail: emailDetail },
    { id: "website-real", kind: "manual", state: "todo", label: "Open the website: it describes a real business that matches the listings", detail: host || "No website given" },
    { id: "registration-real", kind: "manual", state: "todo", label: "Registration number checks out on the official register", detail: c.registration_number?.trim() || "No number given" },
    { id: "person-contact", kind: "manual", state: "todo", label: "Call or video-call a named person at the company", detail: "Write the name and date in your review notes." },
    { id: "red-flags", kind: "auto", state: hasHigh ? "fail" : hasMedium ? "unknown" : "pass", label: "No red flags from the form", detail: signals.length === 0 ? "Nothing flagged." : `${signals.length} signal${signals.length === 1 ? "" : "s"} above.` },
  ];
}
