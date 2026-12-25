import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import { isJobPostingNode, walkJson, type JsonObject } from "@/lib/job-link/text-utils";
import { JOB_DESCRIPTION_MAX } from "@/lib/validators";

/** Shorter than this is a teaser or a cookie notice, not a description. */
const MIN_LENGTH = 200;

const BLOCKS =
  "p, div, section, article, ul, ol, h1, h2, h3, h4, h5, h6, table, tr, blockquote, header";

/**
 * A posting's HTML as readable plain text: paragraphs and bullets kept, markup
 * gone. Plain text because it is rendered from a third party's page.
 */
export function descriptionToText(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;

  // Greenhouse and some JSON-LD escape the markup itself (&lt;p&gt;).
  const html =
    !/<[a-z]/i.test(value) && /&lt;\/?[a-z]/i.test(value)
      ? cheerio.load(value, null, false).text()
      : value;

  const isMarkup = /<[a-z][^>]*>/i.test(html);
  let text = html;
  if (isMarkup) {
    // Source line breaks mean nothing in HTML; only the markup's own do.
    const $ = cheerio.load(html.replace(/\s+/g, " "), null, false);
    $("script, style, noscript, button, svg").remove();
    $("br").replaceWith("\n");
    $("li").each((_, el) => {
      $(el).prepend("\n• ");
    });
    $(BLOCKS).each((_, el) => {
      $(el).prepend("\n\n").append("\n\n");
    });
    text = $.root().text();
  } else {
    text = cheerio.load(html, null, false).text(); // entities in plain text
  }

  const clean = text
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/•\s+/g, "• ")
    .replace(/\n{2,}(?=• )/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (clean.length < MIN_LENGTH) return undefined;
  return clean.length > JOB_DESCRIPTION_MAX
    ? `${clean.slice(0, JOB_DESCRIPTION_MAX - 1).trimEnd()}…`
    : clean;
}

/** Every schema.org JobPosting on the page. */
export function jobPostings($: CheerioAPI): JsonObject[] {
  const postings: JsonObject[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      walkJson(JSON.parse($(el).text()), (node) => {
        if (isJobPostingNode(node)) postings.push(node);
      });
    } catch {
      /* malformed JSON-LD */
    }
  });
  return postings;
}

const sameTitle = (a: unknown, b: string) =>
  typeof a === "string" && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The description from a page, only where the page marks it as one. Guessing at
 * the body text would save menus and cookie notices, which is worse than
 * saving nothing.
 */
export function descriptionFromPage($: CheerioAPI, role: string | undefined): string | undefined {
  const postings = jobPostings($);
  const posting =
    postings.length === 1
      ? postings[0]
      : postings.find((candidate) => role && sameTitle(candidate.title, role));

  return (
    descriptionToText(posting?.description) ??
    descriptionToText($(".show-more-less-html__markup").first().html()) ?? // LinkedIn
    descriptionToText($('[itemprop="description"]').first().html())
  );
}
