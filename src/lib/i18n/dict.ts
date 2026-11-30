/**
 * Tamil and Hindi (Group 2 item 8). A small dictionary for the header and the Find jobs page.
 * English is the source; a missing word falls back to English. Translations NOT yet reviewed by a native speaker.
 */
export const LANGS = ["en", "ta", "hi"] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_COOKIE = "studojob-lang";
export const LANG_NAME: Record<Lang, string> = { en: "English", ta: "தமிழ்", hi: "हिन्दी" };
/** For <html lang> and number formats. */
export const LOCALE: Record<Lang, string> = { en: "en-IN", ta: "ta-IN", hi: "hi-IN" };

const en = {
  "nav.jobs": "Jobs",
  "nav.internships": "Internships",
  "nav.companies": "Companies",
  "nav.community": "Community",
  "nav.resources": "Career resources",
  "nav.settings": "Settings",
  "lang.label": "Language",
  "jobs.title": "Find your next opportunity",
  "jobs.text": "Search jobs, internships and freelance work. Filter by work mode, level and pay.",
  "f.search": "Search",
  "f.searchHint": "Role, skill or company",
  "f.type": "Type",
  "f.allTypes": "All types",
  "f.jobs": "Jobs",
  "f.internships": "Internships",
  "f.freelance": "Freelance",
  "f.mode": "Work mode",
  "f.any": "Any",
  "f.remote": "Remote",
  "f.hybrid": "Hybrid",
  "f.onsite": "On-site",
  "f.level": "Experience level",
  "f.lvl.internship": "Internship",
  "f.lvl.entry": "Entry-level",
  "f.lvl.graduate": "Graduate",
  "f.lvl.junior": "Junior",
  "f.category": "Category",
  "f.anyCategory": "Any category",
  "f.location": "Location",
  "f.locationHint": "e.g. Bengaluru",
  "f.paid": "Paid opportunities only",
  "f.apply": "Apply filters",
  "f.clear": "Clear all",
  "r.one": "opportunity",
  "r.many": "opportunities",
  "card.job": "Job",
  "card.internship": "Internship",
  "card.freelance": "Freelance",
  "card.full_time": "Full-time",
  "card.part_time": "Part-time",
  "card.contract": "Contract",
  "card.unpaid": "Unpaid",
} as const;
export type Key = keyof typeof en;

const ta: Partial<Record<Key, string>> = {
  "nav.jobs": "வேலைகள்",
  "nav.internships": "இன்டர்ன்ஷிப்",
  "nav.companies": "நிறுவனங்கள்",
  "nav.community": "சமூகம்",
  "nav.resources": "தொழில் வழிகாட்டி",
  "nav.settings": "அமைப்புகள்",
  "lang.label": "மொழி",
  "jobs.title": "உங்கள் அடுத்த வாய்ப்பைக் கண்டறியுங்கள்",
  "jobs.text": "வேலைகள், இன்டர்ன்ஷிப் மற்றும் ஃப்ரீலான்ஸ் பணிகளைத் தேடுங்கள். பணி முறை, நிலை, சம்பளம் மூலம் வடிகட்டுங்கள்.",
  "f.search": "தேடல்",
  "f.searchHint": "பணி, திறன் அல்லது நிறுவனம்",
  "f.type": "வகை",
  "f.allTypes": "அனைத்து வகைகளும்",
  "f.jobs": "வேலைகள்",
  "f.internships": "இன்டர்ன்ஷிப்",
  "f.freelance": "ஃப்ரீலான்ஸ்",
  "f.mode": "பணி முறை",
  "f.any": "ஏதேனும்",
  "f.remote": "வீட்டிலிருந்து",
  "f.hybrid": "கலப்பு",
  "f.onsite": "அலுவலகத்தில்",
  "f.level": "அனுபவ நிலை",
  "f.lvl.internship": "இன்டர்ன்ஷிப்",
  "f.lvl.entry": "தொடக்க நிலை",
  "f.lvl.graduate": "பட்டதாரி",
  "f.lvl.junior": "ஜூனியர்",
  "f.category": "பிரிவு",
  "f.anyCategory": "எந்தப் பிரிவும்",
  "f.location": "இடம்",
  "f.locationHint": "எ.கா. பெங்களூரு",
  "f.paid": "சம்பளம் உள்ள வாய்ப்புகள் மட்டும்",
  "f.apply": "வடிகட்டு",
  "f.clear": "அனைத்தையும் அழி",
  "r.one": "வாய்ப்பு",
  "r.many": "வாய்ப்புகள்",
  "card.job": "வேலை",
  "card.internship": "இன்டர்ன்ஷிப்",
  "card.freelance": "ஃப்ரீலான்ஸ்",
  "card.full_time": "முழு நேரம்",
  "card.part_time": "பகுதி நேரம்",
  "card.contract": "ஒப்பந்தம்",
  "card.unpaid": "சம்பளம் இல்லை",
};

const hi: Partial<Record<Key, string>> = {
  "nav.jobs": "नौकरियाँ",
  "nav.internships": "इंटर्नशिप",
  "nav.companies": "कंपनियाँ",
  "nav.community": "समुदाय",
  "nav.resources": "करियर संसाधन",
  "nav.settings": "सेटिंग्स",
  "lang.label": "भाषा",
  "jobs.title": "अपना अगला अवसर खोजें",
  "jobs.text": "नौकरियाँ, इंटर्नशिप और फ्रीलांस काम खोजें। काम के तरीके, स्तर और वेतन से छाँटें।",
  "f.search": "खोजें",
  "f.searchHint": "पद, कौशल या कंपनी",
  "f.type": "प्रकार",
  "f.allTypes": "सभी प्रकार",
  "f.jobs": "नौकरियाँ",
  "f.internships": "इंटर्नशिप",
  "f.freelance": "फ्रीलांस",
  "f.mode": "काम का तरीका",
  "f.any": "कोई भी",
  "f.remote": "घर से",
  "f.hybrid": "हाइब्रिड",
  "f.onsite": "ऑफ़िस में",
  "f.level": "अनुभव स्तर",
  "f.lvl.internship": "इंटर्नशिप",
  "f.lvl.entry": "शुरुआती स्तर",
  "f.lvl.graduate": "स्नातक",
  "f.lvl.junior": "जूनियर",
  "f.category": "श्रेणी",
  "f.anyCategory": "कोई भी श्रेणी",
  "f.location": "स्थान",
  "f.locationHint": "जैसे बेंगलुरु",
  "f.paid": "केवल वेतन वाले अवसर",
  "f.apply": "फ़िल्टर लगाएँ",
  "f.clear": "सब हटाएँ",
  "r.one": "अवसर",
  "r.many": "अवसर",
  "card.job": "नौकरी",
  "card.internship": "इंटर्नशिप",
  "card.freelance": "फ्रीलांस",
  "card.full_time": "पूर्णकालिक",
  "card.part_time": "अंशकालिक",
  "card.contract": "अनुबंध",
  "card.unpaid": "बिना वेतन",
};

const DICTS: Record<Lang, Partial<Record<Key, string>>> = { en, ta, hi };

export const parseLang = (v: unknown): Lang => (typeof v === "string" && (LANGS as readonly string[]).includes(v) ? (v as Lang) : "en");
export const t = (lang: Lang, key: Key): string => DICTS[lang][key] ?? en[key];
/** "1,23,456 opportunities" with Indian digit grouping. */
export const tCount = (lang: Lang, n: number) => `${new Intl.NumberFormat("en-IN").format(n)} ${t(lang, n === 1 ? "r.one" : "r.many")}`;
/** The cookie the switcher writes: one year, whole site, not readable cross-site. */
export const langCookie = (lang: Lang) => `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
/** Reads the language from a document.cookie string. */
export function langFromCookieString(cookie: string): Lang {
  const m = cookie.split(";").map((p) => p.trim()).find((p) => p.startsWith(`${LANG_COOKIE}=`));
  return parseLang(m?.slice(LANG_COOKIE.length + 1));
}
