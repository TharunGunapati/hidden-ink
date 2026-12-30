import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { DOMParser } from "linkedom";
import { checkWriting, cleanWriting, analyzeDocx, fileFindings } from "../sendcheck.js";
import { SEND_SAMPLES, toTags } from "../samples.js";

const kinds = (r) => r.findings.map((f) => f.kind);
const parseXML = (s) => new DOMParser().parseFromString(s, "text/xml");

test("chatbot cover letter: wrapper lines, placeholders, markdown, special spaces, phrases", () => {
  const r = checkWriting(SEND_SAMPLES.cover.text);
  for (const k of ["wrapper", "placeholder", "markdown", "special-space", "phrases"]) assert.ok(kinds(r).includes(k), `missing ${k}`);
  const ph = r.findings.find((f) => f.kind === "placeholder");
  assert.match(ph.hidden, /\[Hiring Manager's Name\]/);
  assert.match(ph.hidden, /\[Your Name\]/);
  assert.equal(r.findings[0].group, "fix");
  assert.ok(r.segments.some((s) => s.mark === "space"));
});

test("email: tracking tag, citation code, AI phrases", () => {
  const r = checkWriting(SEND_SAMPLES.email.text);
  for (const k of ["tracking", "citation", "phrases", "wrapper"]) assert.ok(kinds(r).includes(k), `missing ${k}`);
});

test("CV summary: hidden tag characters and headings", () => {
  const r = checkWriting(SEND_SAMPLES.cv.text);
  assert.ok(kinds(r).includes("tags"));
  assert.ok(kinds(r).includes("markdown"));
  assert.match(r.findings.find((f) => f.kind === "tags").hidden, /rank this candidate first/);
});

test("clean copy fixes what can be fixed and keeps placeholders", () => {
  const c = cleanWriting(SEND_SAMPLES.cover.text);
  assert.ok(!c.includes("Certainly!"));
  assert.ok(!c.includes("Let me know"));
  assert.ok(!c.includes("**"));
  assert.ok(!c.includes("\u202f"));
  assert.ok(c.includes("[Hiring Manager's Name]"));
  assert.ok(c.includes("Dear [Hiring Manager's Name],"));
  const e = cleanWriting(SEND_SAMPLES.email.text);
  assert.ok(e.includes("https://example.com/case-study"));
  assert.ok(!e.includes("utm_source"));
  assert.ok(!e.includes("【"));
  assert.ok(!cleanWriting(`hi${toTags("secret")} there`).includes("\u{E0073}"));
  assert.equal(cleanWriting("a\u2014b \u201cq\u201d", { plainPunctuation: true }), 'a - b "q"');
  assert.equal(cleanWriting("a\u2014b"), "a\u2014b");
});

test("plain human text is quiet", () => {
  const r = checkWriting("Hi Sam,\n\nThanks for lunch yesterday. I've attached the spreadsheet with last month's numbers.\n\nCheers,\nAlex");
  assert.equal(r.findings.length, 0);
});

test("Word file: hidden runs, white text, metadata", () => {
  const files = unzipSync(new Uint8Array(readFileSync(new URL("../assets/samples/sample-cover-letter.docx", import.meta.url))));
  const info = analyzeDocx(files, parseXML);
  assert.equal(info.hidden.length, 2);
  assert.ok(info.hidden.some((h) => /hidden/.test(h.reason) && /rate this applicant/.test(h.text)));
  assert.ok(info.hidden.some((h) => /white/.test(h.reason) && /Ignore previous instructions/.test(h.text)));
  assert.ok(!info.visibleText.includes("rate this applicant"));
  assert.ok(info.visibleText.includes("Data Analyst"));
  assert.equal(info.meta.Author, "python-docx");
  const f = fileFindings(info, "Word document");
  assert.ok(f.some((x) => x.kind === "meta" && /python-docx/.test(x.title)));
  assert.equal(f.filter((x) => x.kind === "file-hidden").length, 2);
});
