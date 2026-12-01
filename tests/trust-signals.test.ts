import assert from "node:assert/strict";
import { test } from "node:test";
import {
  companySignals, emailDomain, isDisposableDomain, isFreeMailDomain, listingSignals, registrableDomain, verificationChecklist, websiteHost,
  type ListingForReview,
} from "../src/lib/trust/signals";

const good: ListingForReview = {
  title: "Python Developer Intern",
  summary: "Work with our backend team on a Django service used by 2,000 students. You will write tests, fix bugs and ship small features each week.",
  responsibilities: ["Fix bugs in the Django API", "Write unit tests", "Join the weekly code review"],
  requirements: ["Basic Python", "Curiosity and a laptop"],
  perks: ["Certificate", "Mentor from the engineering team"],
  type: "internship", level: "internship", employment: "part_time", is_paid: true, pay_min: 10000, pay_max: 15000, pay_period: "month", pay_currency: "INR",
};
const ids = (l: ListingForReview) => listingSignals(l).map((s) => s.id);

test("a normal beginner listing raises no signals", () => {
  assert.deepEqual(listingSignals(good), []);
});

test("honest wording that mentions pay or fees is NOT flagged", () => {
  for (const text of [
    "We pay a stipend of Rs 15,000 per month on the last working day.",
    "No registration fee. We never ask candidates for a security deposit.",
    "There is no joining fee and no training fee, ever.",
    "Our interns pay nothing and receive a certificate.",
    "Beware of scams: StudoJob employers will not ask you to pay a fee.",
    "Applicants without any fee or deposit are welcome.",
    "You will work with the payments team on UPI integration tests.".replace("UPI", "invoice"),
  ]) {
    assert.deepEqual(ids({ ...good, summary: good.summary + " " + text }).filter((i) => i === "asks-for-money" || i === "payment-method"), [], text);
  }
});

test("asking a student for money is flagged high, with the words that triggered it", () => {
  for (const text of [
    "Pay a registration fee of Rs 500 to confirm your seat.",
    "Candidates must pay a refundable security deposit before joining.",
    "Students need to pay Rs 2000 for the training kit.",
    "Send ₹999 to book your slot",
    "Applicants should deposit an amount to get the offer letter.",
    "Buy our course to qualify for the job.",
    "A one-time processing fee applies.",
  ]) {
    const s = listingSignals({ ...good, summary: good.summary + " " + text }).find((x) => x.id === "asks-for-money");
    assert.ok(s, `should flag: ${text}`);
    assert.equal(s.level, "high");
    assert.ok(s.evidence && s.evidence.length > 3);
  }
});

test("evidence quotes the original wording, cut at word boundaries, without internal separators", () => {
  const l = { ...good, title: "Data Entry Executive Needed", summary: "Excellent chance to start your career with us. Registration Fee of Rs 500 is payable after selection, and then you begin training in our office." };
  const s = listingSignals(l).find((x) => x.id === "asks-for-money")!;
  assert.ok(s.evidence?.includes("Registration Fee"), `keeps capitals: ${s.evidence}`);
  assert.ok(!s.evidence?.includes(" . "), "no internal separator");
  const inner = s.evidence!.replace(/^…/, "").replace(/…$/, "");
  assert.ok(l.summary.includes(inner.split(" | ")[0]), `cut at word boundaries: ${inner}`);
});

test("a denial in a different sentence does not hide a money request", () => {
  const l = { ...good, summary: good.summary + " We have no openings for senior roles. Registration fee Rs 500 applies." };
  assert.ok(ids(l).includes("asks-for-money"));
});

test("sensitive documents and credentials are flagged unless denied", () => {
  assert.ok(ids({ ...good, summary: good.summary + " Send your Aadhaar and bank details to HR." }).includes("sensitive-documents"));
  assert.ok(!ids({ ...good, summary: good.summary + " Never share your OTP or password with anyone." }).includes("sensitive-documents"));
});

test("chat apps, phone numbers, free mail and short links are flagged as off-platform contact", () => {
  assert.ok(ids({ ...good, summary: good.summary + " Message us on WhatsApp to apply." }).includes("contact-outside-platform"));
  assert.ok(ids({ ...good, summary: good.summary + " Call 9876543210 today." }).includes("contact-outside-platform"));
  assert.ok(ids({ ...good, summary: good.summary + " Mail your CV to hiring.acme@gmail.com" }).includes("free-mail-in-text"));
  assert.ok(!ids({ ...good, summary: good.summary + " Mail careers@acme.co.in" }).includes("free-mail-in-text"));
  assert.ok(ids({ ...good, summary: good.summary + " Apply at https://bit.ly/3xYz" }).includes("short-link"));
  assert.ok(ids({ ...good, summary: good.summary + " Join https://t.me/abc123" }).includes("short-link"));
});

test("pay amounts are not mistaken for phone numbers", () => {
  const l = { ...good, summary: good.summary + " Stipend 15000 per month, bonus 1,00,000 for top performers, 2024-2025 batch." };
  assert.ok(!ids(l).includes("contact-outside-platform"));
});

test("too-good-to-be-true wording is flagged", () => {
  for (const text of ["100% placement guarantee.", "Guaranteed job after the course.", "No interview, direct joining.", "Earn Rs 5000 per day from home.", "Limited seats, hurry."]) {
    assert.ok(ids({ ...good, summary: good.summary + " " + text }).includes("too-good-to-be-true"), text);
  }
});

test("very high pay for a beginner role is flagged; the same pay for a junior role is not", () => {
  const rich = { ...good, pay_min: 90000, pay_max: 150000 };
  assert.ok(ids(rich).includes("high-pay-for-beginner"));
  assert.ok(!ids({ ...rich, level: "junior" }).includes("high-pay-for-beginner"));
  assert.ok(ids({ ...good, pay_max: 1_800_000, pay_period: "year" }).includes("high-pay-for-beginner")); // 1.5 lakh a month
  assert.ok(!ids({ ...good, pay_max: 600_000, pay_period: "year" }).includes("high-pay-for-beginner"));
  assert.ok(!ids({ ...rich, pay_currency: "USD" }).includes("high-pay-for-beginner"), "only INR is judged");
});

test("thin description, shouting title and unpaid full-time job are low signals", () => {
  const thin = listingSignals({ ...good, summary: "Need a helper for work.", responsibilities: [], requirements: [] });
  assert.ok(thin.some((s) => s.id === "thin-description" && s.level === "low"));
  assert.ok(ids({ ...good, title: "URGENT HIRING NOW!!!" }).includes("shouting-title"));
  assert.ok(ids({ ...good, type: "job", employment: "full_time", is_paid: false, pay_min: null, pay_max: null, pay_period: null }).includes("unpaid-full-time-job"));
  assert.ok(!ids({ ...good, is_paid: false, pay_min: null, pay_max: null, pay_period: null }).includes("unpaid-full-time-job"), "an unpaid internship is allowed");
});

test("signals are sorted high, then medium, then low", () => {
  const s = listingSignals({ ...good, title: "HIRING NOW!!!", summary: "Pay registration fee. WhatsApp us.", responsibilities: [], requirements: [] });
  const order = s.map((x) => x.level);
  const rank = { high: 0, medium: 1, low: 2 } as const;
  assert.deepEqual(order, [...order].sort((a, b) => rank[a] - rank[b]));
  assert.equal(order[0], "high");
});

// ----- domains -------------------------------------------------------------------------------------------------------
test("domain helpers read emails, websites and two-part suffixes", () => {
  assert.equal(emailDomain("Hr@Acme.CO.IN"), "acme.co.in");
  assert.equal(emailDomain("not-an-email"), "");
  assert.equal(registrableDomain("mail.acme.co.in"), "acme.co.in");
  assert.equal(registrableDomain("careers.acme.com"), "acme.com");
  assert.equal(registrableDomain("acme.com"), "acme.com");
  assert.equal(websiteHost("https://www.Acme.com/about"), "acme.com");
  assert.equal(websiteHost("not a url"), "");
  assert.equal(websiteHost(null), "");
  assert.ok(isFreeMailDomain("gmail.com") && isFreeMailDomain("mail.gmail.com") && isFreeMailDomain("yahoo.co.in"));
  assert.ok(!isFreeMailDomain("acme.com"));
  assert.ok(isDisposableDomain("mailinator.com") && !isDisposableDomain("acme.com"));
});

// ----- companies -----------------------------------------------------------------------------------------------------
const company = { name: "Acme Robotics", business_email: "hr@acme.co.in", website: "https://www.acme.co.in", registration_number: "U72900TN2020PTC123456" };

test("a company with an own-domain email, a website and a number has no signals", () => {
  assert.deepEqual(companySignals(company), []);
});

test("free mail and throw-away addresses are high signals", () => {
  assert.equal(companySignals({ ...company, business_email: "acme.hr@gmail.com" })[0].id, "free-mail");
  assert.equal(companySignals({ ...company, business_email: "x@mailinator.com" })[0].id, "disposable-email");
  assert.equal(companySignals({ ...company, business_email: "acme.hr@gmail.com" })[0].level, "high");
});

test("an email domain that differs from the website is a medium signal; subdomains are fine", () => {
  assert.equal(companySignals({ ...company, business_email: "hr@other-firm.com" })[0].id, "email-website-mismatch");
  assert.deepEqual(companySignals({ ...company, business_email: "hr@mail.acme.co.in" }), []);
});

test("missing website and number, and free hosting, are noted", () => {
  const none = companySignals({ ...company, website: null, registration_number: null }).map((s) => s.id);
  assert.deepEqual(none.sort(), ["no-registration", "no-website"]);
  assert.ok(companySignals({ ...company, website: "https://acme.vercel.app", business_email: "hr@acme.vercel.app" }).some((s) => s.id === "free-hosting"));
});

test("the checklist separates what the computer checked from what a person must do", () => {
  const c = verificationChecklist(company);
  assert.equal(c.find((i) => i.id === "own-domain-email")?.state, "pass");
  assert.equal(c.find((i) => i.id === "red-flags")?.state, "pass");
  for (const id of ["website-real", "registration-real", "person-contact"]) {
    const item = c.find((i) => i.id === id)!;
    assert.equal(item.kind, "manual");
    assert.equal(item.state, "todo", "a person has not done it yet");
  }
  const bad = verificationChecklist({ ...company, business_email: "hr@gmail.com" });
  assert.equal(bad.find((i) => i.id === "own-domain-email")?.state, "fail");
  assert.equal(bad.find((i) => i.id === "red-flags")?.state, "fail");
  assert.equal(verificationChecklist({ ...company, website: null }).find((i) => i.id === "own-domain-email")?.state, "unknown");
});
