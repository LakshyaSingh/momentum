import assert from "node:assert/strict";
import * as cheerio from "cheerio";
import { greenhouseSalary, workdayApiUrl, workdayLocation } from "@/lib/job-link/ats-api";
import { descriptionFromPage, descriptionToText } from "@/lib/job-link/description";
import { assertSafeJobUrl, isPublicAddress } from "@/lib/job-link/is-safe-url";
import { jobKeyFromUrl } from "@/lib/job-link/job-key";
import { pageSaysClosed } from "@/lib/job-link/listing";
import { JOB_DESCRIPTION_MAX } from "@/lib/validators";

// --- private addresses -----------------------------------------------------
for (const url of [
  "http://127.0.0.1/",
  "http://2130706433/",
  "http://0x7f.1/",
  "http://localhost/",
  "http://localhost./",
  "http://api.localhost/",
  "http://printer.local/",
  "http://metadata.google.internal/",
  "http://intranet/",
  "http://[::1]/",
  "http://[::]/",
  "http://[::ffff:127.0.0.1]/",
  "http://[::ffff:10.0.0.1]/",
  "http://[64:ff9b::7f00:1]/",
  "http://[2002:7f00:1::]/",
  "http://[fd00::1]/",
  "http://[fe80::1]/",
  "http://100.64.0.1/",
  "http://169.254.169.254/latest/meta-data",
  "http://172.20.0.1/",
  "http://192.168.1.1/",
  "http://user:pass@example.com/",
  "ftp://example.com/",
]) {
  assert.throws(() => assertSafeJobUrl(url), `${url} must be refused`);
}
for (const url of [
  "https://jobs.lever.co/acme/1",
  "https://8.8.8.8/",
  "https://[2606:4700:4700::1111]/",
  "https://localhost.example.com/jobs",
]) {
  assert.doesNotThrow(() => assertSafeJobUrl(url), `${url} must be allowed`);
}
assert.equal(isPublicAddress("not an address"), false);

// --- posting identity ------------------------------------------------------
const key = (url: string) => jobKeyFromUrl(url)?.key;
const same = (a: string, b: string) => assert.equal(key(a), key(b), `${a} = ${b}`);
same(
  "https://boards.greenhouse.io/acme/jobs/4461450008?gh_src=abc",
  "https://job-boards.greenhouse.io/acme/jobs/4461450008",
);
same("https://acme.com/careers?gh_jid=4461450008", "https://job-boards.greenhouse.io/acme/jobs/4461450008");
same(
  "https://jobs.lever.co/acme/0B1C2D3E-1111-4222-8333-444455556666/apply?lever-source=x",
  "https://jobs.lever.co/acme/0b1c2d3e-1111-4222-8333-444455556666",
);
same(
  "https://www.linkedin.com/jobs/view/senior-engineer-at-acme-4123456789?trk=abc",
  "https://www.linkedin.com/jobs/view/4123456789/",
);
same(
  "https://www.linkedin.com/jobs/search/?currentJobId=4123456789&geoId=1",
  "https://www.linkedin.com/jobs/view/4123456789",
);
same(
  "https://nvidia.wd5.myworkdayjobs.com/en-US/Site/job/US-CA-Remote/Engineer_JR2029837",
  "https://nvidia.wd5.myworkdayjobs.com/Site/job/US-CA-Remote/Engineer_JR2029837-1/apply/autofillWithResume",
);
same("https://acme.com/jobs/engineer/?utm_source=x", "https://www.acme.com/jobs/engineer");
assert.notEqual(key("https://acme.com/jobs?id=1"), key("https://acme.com/jobs?id=2"));
assert.notEqual(
  key("https://a.wd5.myworkdayjobs.com/S/job/X/E_R100"),
  key("https://b.wd5.myworkdayjobs.com/S/job/X/E_R100"),
  "requisition numbers are per company",
);
assert.equal(jobKeyFromUrl("https://acme.com/careers")?.platform, null);
assert.equal(jobKeyFromUrl("Referral email"), null);
assert.equal(jobKeyFromUrl(null), null);
assert.doesNotThrow(() => jobKeyFromUrl("https://acme.com/%E0%A4%A"));

// --- Greenhouse pay ranges -------------------------------------------------
const range = (min: number, max: number, currency = "USD") => ({
  min_cents: min * 100,
  max_cents: max * 100,
  currency_type: currency,
});
assert.equal(greenhouseSalary([range(222800, 290000)]), "$222,800–$290,000");
assert.equal(greenhouseSalary([range(180000, 200000), range(150000, 170000)]), "$150,000–$200,000");
assert.equal(greenhouseSalary([range(150000, 170000), range(90000, 95000, "GBP")]), "$150,000–$170,000");
assert.match(greenhouseSalary([range(45, 60)])!, /^\$45–\$60.*h/);
assert.equal(greenhouseSalary([]), undefined);
assert.equal(greenhouseSalary(undefined), undefined);

// --- Workday ---------------------------------------------------------------
assert.equal(
  workdayApiUrl(new URL("https://nvidia.wd5.myworkdayjobs.com/en-US/Site/job/US-CA/Role_JR1/apply")),
  "https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/Site/job/US-CA/Role_JR1",
);
assert.equal(
  workdayApiUrl(new URL("https://acme.wd1.myworkdayjobs.com/Careers/job/Role_R-1")),
  "https://acme.wd1.myworkdayjobs.com/wday/cxs/acme/Careers/job/Role_R-1",
);
assert.equal(workdayApiUrl(new URL("https://acme.wd1.myworkdayjobs.com/Careers")), undefined);
assert.equal(workdayApiUrl(new URL("https://evil.com/Careers/job/Role_R-1")), undefined);
assert.equal(workdayLocation("US, CA, Santa Clara"), "Santa Clara, CA");
assert.equal(workdayLocation("Israel, Yokneam"), "Israel, Yokneam");

// --- descriptions ----------------------------------------------------------
const long = "We build tools for people who care about their work. ".repeat(6).trim();
assert.equal(
  descriptionToText(`<p>${long}</p>\n  <h3>You will</h3><ul><li>Ship &amp; learn</li><li><p>Write</p></li></ul><script>x()</script>`),
  `${long}\n\nYou will\n• Ship & learn\n• Write`,
);
assert.equal(descriptionToText(`&lt;p&gt;${long}&lt;/p&gt;`), long, "escaped markup is decoded");
assert.equal(descriptionToText("<p>Apply now</p>"), undefined, "a teaser is not a description");
assert.equal(descriptionToText(undefined), undefined);
assert.equal(descriptionToText(`<p>${"word ".repeat(9000)}</p>`)!.length <= JOB_DESCRIPTION_MAX, true);

const ld = (...postings: object[]) =>
  cheerio.load(
    postings
      .map((p) => `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", ...p })}</script>`)
      .join(""),
  );
assert.equal(descriptionFromPage(ld({ title: "Engineer", description: long }), "Engineer"), long);
assert.equal(
  descriptionFromPage(
    ld({ title: "Designer", description: `Wrong. ${long}` }, { title: "Engineer", description: long }),
    "Engineer",
  ),
  long,
  "with several postings, only the matching one counts",
);
assert.equal(
  descriptionFromPage(cheerio.load(`<main><p>${long}</p></main>`), "Engineer"),
  undefined,
  "unmarked body text is never saved as a description",
);

// --- closed postings -------------------------------------------------------
const now = Date.parse("2026-12-25T00:00:00Z");
assert.equal(pageSaysClosed(cheerio.load(""), "No longer accepting applications", now), true);
assert.equal(pageSaysClosed(cheerio.load(""), "Apply now", now), false);
assert.equal(pageSaysClosed(ld({ validThrough: "2026-12-01" }), "", now), true);
assert.equal(pageSaysClosed(ld({ validThrough: "2026-12-24T12:00:00Z" }), "", now), false, "one day of grace");
assert.equal(pageSaysClosed(ld({ validThrough: "2027-01-01" }), "", now), false);
assert.equal(pageSaysClosed(ld({ validThrough: "soon" }), "", now), false);

console.log("link tests passed");
