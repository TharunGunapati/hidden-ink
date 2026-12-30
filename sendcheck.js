// Hidden Ink, "before you send" mode: check text you got from an AI (a CV,
// cover letter or email) for things that give it away or could hurt you.
// Pure logic: no DOM, no network.

import { scanText } from "./core.js";

// ---------------------------------------------------------------- patterns

/** Spaces and punctuation that keyboards don't type but AI chat apps often output. */
export const SPECIAL_CHARS = new Map([
  [0x202f, { name: "narrow no-break space", plain: " ", kind: "space" }],
  [0x00a0, { name: "no-break space", plain: " ", kind: "space" }],
  [0x2009, { name: "thin space", plain: " ", kind: "space" }],
  [0x200a, { name: "hair space", plain: " ", kind: "space" }],
  [0x2007, { name: "figure space", plain: " ", kind: "space" }],
  [0x2002, { name: "en space", plain: " ", kind: "space" }],
  [0x2003, { name: "em space", plain: " ", kind: "space" }],
  [0x2014, { name: "em dash", plain: " - ", kind: "punct" }],
  [0x2013, { name: "en dash", plain: "-", kind: "punct" }],
  [0x2018, { name: "curly quote", plain: "'", kind: "punct" }],
  [0x2019, { name: "curly apostrophe", plain: "'", kind: "punct" }],
  [0x201c, { name: "curly quote", plain: '"', kind: "punct" }],
  [0x201d, { name: "curly quote", plain: '"', kind: "punct" }],
  [0x2026, { name: "ellipsis character", plain: "...", kind: "punct" }],
  [0x2022, { name: "bullet character", plain: "-", kind: "punct" }],
]);

const WRAPPER_LINES = [
  /^\s*(certainly|sure|absolutely|of course|great question)[!,.]?\s.*$/im,
  /^\s*here(?:'|’)?s\s+(?:a|an|the|your|my)\b[^\n]{0,80}(?:version|draft|letter|email|resume|résumé|cv|summary|rewrite|example|template)\b[^\n]*[:.]\s*$/im,
  /^\s*(?:i hope (?:this|that) helps|let me know if (?:you(?:'|’)?d like|you want|you need)|feel free to (?:adjust|tweak|customi[sz]e|modify|edit)|would you like me to|if you(?:'|’)?d like,? i can|i can also (?:help|make|tailor))[^\n]*$/im,
  /\bas an ai(?: language model| assistant)?\b[^\n]*/i,
  /^\s*(?:\*\*)?note:(?:\*\*)?\s+(?:you (?:may|might|can|should)|be sure|remember|make sure|feel free)[^\n]*$/im,
];

const PLACEHOLDERS = /\[(?:your|recipient(?:'|’)?s?|hiring manager(?:'|’)?s?|company|employer|job|position|role|insert|name|date|address|phone|email|city|link|manager)[^\]\n]{0,40}\]|\{\{[^}\n]{1,40}\}\}|<\s*(?:insert|your|company|name)[^>\n]{0,40}>|\b(?:XYZ|ABC) (?:Company|Corp(?:oration)?|Inc\.?|Ltd)\b/gi;

const CITATION_ARTIFACTS = /【\d+(?::\d+)?†[^】\n]{0,60}】|:?contentReference\[oaicite:\d+\](?:\{index=\d+\})?|\bturn\d+(?:search|news|view|file|fetch)\d+\b|\ue200[^\ue201]*\ue201|\[\^\d+\^\]/g;

const TRACKING_URL = /https?:\/\/[^\s)>\]"']+?[?&]utm_source=(?:chatgpt\.com|chatgpt|openai|copilot\.microsoft\.com|copilot|perplexity(?:\.ai)?|claude(?:\.ai)?|gemini(?:\.google\.com)?)[^\s)>\]"']*/gi;
const SHARE_URL = /https?:\/\/(?:chatgpt\.com\/(?:share|s|c)\/|chat\.openai\.com\/share\/|claude\.ai\/(?:share|chat)\/|g\.co\/gemini\/share\/|gemini\.google\.com\/share\/|(?:www\.)?perplexity\.ai\/search\/)[^\s)>\]"']+/gi;

const MARKDOWN = [
  { re: /\*\*[^*\n]{1,120}\*\*/g, label: "**bold** markers" },
  { re: /(?<![\w*])__[^_\n]{1,120}__(?![\w_])/g, label: "__bold__ markers" },
  { re: /^#{1,6}\s+\S[^\n]*$/gm, label: "# heading markers" },
  { re: /`[^`\n]{1,80}`/g, label: "`code` markers" },
  { re: /\[[^\]\n]{1,80}\]\(https?:\/\/[^)\s]+\)/g, label: "[link](url) syntax" },
  { re: /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, label: "--- divider lines" },
];

/** Phrases many readers now link with AI-written applications and emails. */
export const AI_PHRASES = [
  "i am excited to apply", "i(?:'|’)?m excited to apply", "i am thrilled to", "i am writing to express my (?:strong |keen |sincere )?interest",
  "i hope this (?:email|message|note) finds you well", "delve(?:s|d)? into", "a testament to", "rich tapestry", "tapestry of",
  "in today(?:'|’)?s (?:fast-paced|rapidly evolving|competitive|digital)", "ever-evolving", "fast-paced environment", "dynamic (?:team|environment|organi[sz]ation)",
  "proven track record", "results-driven", "passionate about", "leverag(?:e|ed|ing) my", "spearheaded", "seamless(?:ly)?", "robust",
  "cutting-edge", "synerg(?:y|ies)", "unwavering (?:commitment|dedication)", "i am confident that my (?:skills|experience|background)",
  "align(?:s)? (?:perfectly |seamlessly |closely )?with", "make a meaningful (?:impact|contribution)", "contribute to (?:your|the) (?:team(?:'|’)?s )?success",
  "navigate the complexities", "foster(?:ing)? (?:a )?(?:culture|collaboration|innovation)", "elevate", "embark(?:ed)? on", "in the realm of",
  "pivotal role", "invaluable (?:experience|insights?)", "meticulous(?:ly)?", "holistic", "innovative solutions", "hit the ground running",
  "drive meaningful results", "a unique blend of", "keen eye for detail", "thrive in", "eager to bring",
].map((p) => new RegExp(`\\b${p}\\b`, "gi"));

// --------------------------------------------------------------- checking

const push = (ranges, start, end, kind, label) => ranges.push({ start, end, kind, label });

function allMatches(text, re) {
  const out = [];
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (const m of text.matchAll(g)) out.push({ index: m.index, text: m[0] });
  return out;
}

/**
 * Check text before sending it.
 * Returns { findings, segments, stats } where segments mark every flagged range.
 */
export function checkWriting(text, { extraRanges = [] } = {}) {
  const findings = [];
  const ranges = [...extraRanges];
  const words = (text.match(/[\p{L}\p{N}'’-]+/gu) || []).length;

  // 1. Invisible characters and hidden messages (shared with the other mode)
  const hidden = scanText(text, "Text");
  for (const f of hidden.findings) {
    if (f.kind === "cue") continue;
    findings.push({ ...f, group: "fix", title: f.title });
  }
  let i = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if ((cp >= 0xe0000 && cp <= 0xe007f) || [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x00ad].includes(cp) || (cp >= 0xe0100 && cp <= 0xe01ef)) {
      push(ranges, i, i + ch.length, "invisible", "Invisible character");
    }
    i += ch.length;
  }

  // 2. Special spaces and punctuation
  const counts = new Map();
  i = 0;
  for (const ch of text) {
    const info = SPECIAL_CHARS.get(ch.codePointAt(0));
    if (info) {
      counts.set(info.name, (counts.get(info.name) || 0) + 1);
      if (info.kind === "space") push(ranges, i, i + ch.length, "space", info.name);
    }
    i += ch.length;
  }
  const spaces = ["narrow no-break space", "no-break space", "thin space", "hair space", "figure space", "en space", "em space"].filter((n) => counts.get(n));
  if (spaces.length) {
    const total = spaces.reduce((s, n) => s + counts.get(n), 0);
    findings.push({
      group: "worth",
      severity: "medium",
      kind: "special-space",
      title: `${total} unusual space${total === 1 ? "" : "s"} that look${total === 1 ? "s" : ""} like normal ones`,
      detail: `${spaces.map((n) => `${counts.get(n)} ${n}${counts.get(n) === 1 ? "" : "s"}`).join(", ")}. Keyboards don't type these, but some ChatGPT models put narrow no-break spaces in their answers. They can show that text was pasted from a chatbot and can break line wrapping. The clean copy swaps them for normal spaces.`,
    });
  }
  const dashes = counts.get("em dash") || 0;
  if (dashes && (dashes >= 3 || (words && dashes / words > 1 / 150))) {
    findings.push({
      group: "style",
      severity: "low",
      kind: "em-dash",
      title: `${dashes} em dashes (—)`,
      detail: "Chatbots use em dashes a lot, and many readers now treat a text full of them as a sign of AI writing. Nothing wrong with them, but you might rewrite a few with commas or full stops.",
    });
    for (const m of allMatches(text, /\u2014/g)) push(ranges, m.index, m.index + 1, "style", "em dash");
  }

  // 3. Copy-paste leftovers from the chat window
  const wrapper = [];
  for (const re of WRAPPER_LINES) for (const m of allMatches(text, re)) { wrapper.push(m.text.trim()); push(ranges, m.index, m.index + m.text.length, "leftover", "Chatbot reply text"); }
  if (wrapper.length) {
    findings.push({
      group: "fix",
      severity: "high",
      kind: "wrapper",
      title: "The chatbot's own words are still in the text",
      detail: "Lines like these come from the AI talking to you, not from your letter. They're the quickest way for a reader to tell you pasted from a chatbot. The clean copy removes them.",
      hidden: [...new Set(wrapper)].slice(0, 4).join("\n"),
    });
  }

  const ph = allMatches(text, PLACEHOLDERS);
  if (ph.length) {
    for (const m of ph) push(ranges, m.index, m.index + m.text.length, "placeholder", "Placeholder");
    findings.push({
      group: "fix",
      severity: "high",
      kind: "placeholder",
      title: `${ph.length} placeholder${ph.length === 1 ? "" : "s"} still to fill in`,
      detail: "Template gaps the AI left for you to complete. Sending them is an instant giveaway, and the clean copy keeps them so you don't miss one.",
      hidden: [...new Set(ph.map((m) => m.text))].slice(0, 6).join(", "),
    });
  }

  const cites = allMatches(text, CITATION_ARTIFACTS);
  if (cites.length) {
    for (const m of cites) push(ranges, m.index, m.index + m.text.length, "leftover", "Citation code");
    findings.push({
      group: "fix",
      severity: "high",
      kind: "citation",
      title: `${cites.length} leftover citation code${cites.length === 1 ? "" : "s"}`,
      detail: "Chat apps use these internal markers to point at their sources. When they survive copying, they show exactly where the text came from. The clean copy removes them.",
      hidden: [...new Set(cites.map((m) => m.text))].slice(0, 4).join("  "),
    });
  }

  const tracked = allMatches(text, TRACKING_URL);
  if (tracked.length) {
    for (const m of tracked) push(ranges, m.index, m.index + m.text.length, "tracking", "AI tracking tag");
    findings.push({
      group: "fix",
      severity: "high",
      kind: "tracking",
      title: `${tracked.length} link${tracked.length === 1 ? "" : "s"} tagged by an AI chatbot`,
      detail: "ChatGPT and other assistants add tags like ?utm_source=chatgpt.com to the links they give you. Anyone who looks at the link, or the website it points to, can see where it came from. The clean copy removes the tag and keeps the link.",
      hidden: tracked.slice(0, 3).map((m) => m.text).join("\n"),
    });
  }
  const shares = allMatches(text, SHARE_URL);
  if (shares.length) {
    for (const m of shares) push(ranges, m.index, m.index + m.text.length, "tracking", "Chat share link");
    findings.push({
      group: "fix",
      severity: "medium",
      kind: "share",
      title: "A link to an AI chat",
      detail: "This links to a conversation in an AI chat app. Anyone who opens it may see the whole chat, including your prompts.",
      hidden: shares.slice(0, 3).map((m) => m.text).join("\n"),
    });
  }

  const md = [];
  for (const { re, label } of MARKDOWN) {
    const ms = allMatches(text, re);
    if (ms.length) { md.push(`${ms.length}× ${label}`); for (const m of ms) push(ranges, m.index, m.index + m.text.length, "markdown", label); }
  }
  if (md.length) {
    findings.push({
      group: "worth",
      severity: "medium",
      kind: "markdown",
      title: "Formatting symbols from the chat window",
      detail: `${md.join(", ")}. Chat apps use these symbols for bold text and headings. Pasted into an email or form, they show up as stray asterisks and hashes. The clean copy removes the symbols and keeps the words.`,
    });
  }

  // 4. Phrasing readers link with AI
  const phrases = new Map();
  for (const re of AI_PHRASES) for (const m of allMatches(text, re)) {
    const k = m.text.toLowerCase();
    phrases.set(k, (phrases.get(k) || 0) + 1);
    push(ranges, m.index, m.index + m.text.length, "style", "Common AI phrase");
  }
  if (phrases.size) {
    const n = [...phrases.values()].reduce((a, b) => a + b, 0);
    findings.push({
      group: "style",
      severity: phrases.size >= 4 ? "medium" : "low",
      kind: "phrases",
      title: `${n} phrase${n === 1 ? "" : "s"} that sound${n === 1 ? "s" : ""} like AI to a reader`,
      detail: "Hiring managers read hundreds of letters, and these stock phrases now show up in so many AI drafts that they stand out. Swap them for something specific: a real example, a number or your own words.",
      hidden: [...phrases.keys()].slice(0, 12).join(" · "),
    });
  }

  // Build segments: highest-priority kind wins where ranges overlap.
  const PRIORITY = { "file-hidden": -1, invisible: 0, tracking: 1, placeholder: 2, leftover: 3, space: 4, markdown: 5, style: 6 };
  const owner = new Array(text.length).fill(null);
  for (const r of ranges.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind])) {
    for (let k = r.start; k < r.end; k++) if (!owner[k]) owner[k] = r;
  }
  const segments = [];
  let k = 0;
  while (k < text.length) {
    const o = owner[k];
    let j = k;
    while (j < text.length && owner[j] === o) j++;
    const piece = text.slice(k, j);
    if (!o) segments.push({ text: piece });
    else if (o.kind === "invisible") segments.push({ text: "◆", mark: "invisible", label: o.label });
    else if (o.kind === "space") segments.push({ text: "␣".repeat(Array.from(piece).length), mark: "space", label: o.label });
    else segments.push({ text: piece, mark: o.kind, label: o.label });
    k = j;
  }

  const order = { fix: 0, worth: 1, style: 2 };
  const sev = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.group] - order[b.group] || sev[a.severity] - sev[b.severity]);
  return { findings, segments, stats: { words, dashes } };
}

// ------------------------------------------------------------------ clean

export const CLEAN_DEFAULTS = { markdown: true, chatbotLines: true, citations: true, tracking: true, plainPunctuation: false };

/** Make a clean copy. Placeholders are kept on purpose, so they get filled in. */
export function cleanWriting(text, opts = {}) {
  const o = { ...CLEAN_DEFAULTS, ...opts };
  let t = Array.from(text).filter((ch) => {
    const cp = ch.codePointAt(0);
    return !((cp >= 0xe0000 && cp <= 0xe007f) || (cp >= 0xe0100 && cp <= 0xe01ef) || [0x200b, 0x200c, 0x2060, 0xfeff, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x00ad, 0x180e].includes(cp));
  }).join("");
  // Keep zero-width joiners only inside emoji sequences.
  t = t.replace(/(?<!\p{Extended_Pictographic}\uFE0F?)\u200D|\u200D(?!\p{Extended_Pictographic})/gu, "");
  t = Array.from(t).map((ch) => {
    const info = SPECIAL_CHARS.get(ch.codePointAt(0));
    if (info && info.kind === "space") return info.plain;
    if (info && o.plainPunctuation) return info.plain;
    return ch;
  }).join("");
  if (o.plainPunctuation) t = t.replace(/ - /g, " - ").replace(/\s+-\s+/g, " - ");
  if (o.citations) t = t.replace(CITATION_ARTIFACTS, "");
  if (o.tracking) {
    t = t.replace(TRACKING_URL, (url) => {
      try {
        const u = new URL(url);
        for (const key of [...u.searchParams.keys()]) if (/^utm_/i.test(key)) u.searchParams.delete(key);
        return u.toString().replace(/\?$/, "");
      } catch { return url.replace(/[?&]utm_source=[^&\s]*/i, ""); }
    });
  }
  if (o.chatbotLines) for (const re of WRAPPER_LINES) t = t.replace(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"), "");
  if (o.markdown) {
    t = t.replace(/\[([^\]\n]{1,80})\]\((https?:\/\/[^)\s]+)\)/g, "$1 ($2)")
      .replace(/\*\*([^*\n]{1,120})\*\*/g, "$1")
      .replace(/(?<![\w*])__([^_\n]{1,120})__(?![\w_])/g, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/`([^`\n]{1,80})`/g, "$1")
      .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, "")
      .replace(/^(\s*)[*•]\s+/gm, "$1- ");
  }
  return t.replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

// ------------------------------------------------------------------ files

/**
 * Read a .docx (as unzipped files) and find hidden text, comments, tracked
 * changes and metadata. parseXML(string) => Document.
 */
export function analyzeDocx(files, parseXML) {
  const dec = new TextDecoder();
  const read = (name) => (files[name] ? dec.decode(files[name]) : null);
  const doc = read("word/document.xml");
  if (!doc) throw new Error("This doesn't look like a Word document (no word/document.xml).");
  const xml = parseXML(doc);
  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const byTag = (root, tag) => Array.from(root.getElementsByTagName(tag));
  const attr = (el, name) => el && (el.getAttribute(`w:${name}`) ?? el.getAttributeNS?.(W, name) ?? null);

  const hidden = [];
  let visibleText = "";
  let allText = "";
  for (const p of byTag(xml, "w:p")) {
    let para = "", paraVisible = "";
    for (const r of byTag(p, "w:r")) {
      const t = byTag(r, "w:t").map((n) => n.textContent).join("") + (byTag(r, "w:tab").length ? "\t" : "");
      if (!t) continue;
      const rPr = byTag(r, "w:rPr")[0];
      const reasons = [];
      if (rPr) {
        const vanish = byTag(rPr, "w:vanish")[0] || byTag(rPr, "w:specVanish")[0];
        if (vanish && attr(vanish, "val") !== "0" && attr(vanish, "val") !== "false") reasons.push("set to hidden text");
        const color = attr(byTag(rPr, "w:color")[0], "val");
        if (color && /^(ffffff|fefefe|fdfdfd|fcfcfc|fbfbfb|fafafa|f9f9f9|f8f8f8|f7f7f7|f5f5f5)$/i.test(color)) reasons.push("coloured white");
        const sz = attr(byTag(rPr, "w:sz")[0], "val");
        if (sz && parseInt(sz, 10) <= 4) reasons.push(`set to ${parseInt(sz, 10) / 2}pt, too small to read`);
      }
      para += t;
      if (reasons.length) hidden.push({ text: t, reason: reasons.join(" and ") });
      else paraVisible += t;
    }
    allText += para + "\n";
    visibleText += paraVisible + "\n";
  }
  // Merge neighbouring hidden runs with the same reason.
  const merged = [];
  for (const h of hidden) {
    const last = merged[merged.length - 1];
    if (last && last.reason === h.reason) last.text += h.text; else merged.push({ ...h });
  }

  const comments = [];
  const cx = read("word/comments.xml");
  if (cx) for (const c of byTag(parseXML(cx), "w:comment")) comments.push({ author: attr(c, "author") || "", text: byTag(c, "w:t").map((n) => n.textContent).join("") });
  const insertions = byTag(xml, "w:ins").length, deletions = byTag(xml, "w:del").length;
  const deletedText = byTag(xml, "w:delText").map((n) => n.textContent).join(" ").trim();

  const meta = {};
  const core = read("docProps/core.xml");
  if (core) {
    const c = parseXML(core);
    for (const [tag, label] of [["dc:creator", "Author"], ["cp:lastModifiedBy", "Last edited by"], ["dc:title", "Title"], ["dc:description", "Description"], ["cp:keywords", "Keywords"], ["dcterms:created", "Created"], ["dcterms:modified", "Modified"]]) {
      const v = byTag(c, tag)[0]?.textContent?.trim();
      if (v) meta[label] = v;
    }
  }
  const app = read("docProps/app.xml");
  if (app) {
    const a = parseXML(app);
    for (const [tag, label] of [["Application", "Made with"], ["AppVersion", "App version"], ["Template", "Template"], ["Company", "Company"]]) {
      const v = byTag(a, tag)[0]?.textContent?.trim();
      if (v) meta[label] = v;
    }
  }
  return { text: allText.trim(), visibleText: visibleText.replace(/\n{3,}/g, "\n\n").trim(), hidden: merged, comments, tracked: { insertions, deletions, deletedText }, meta };
}

const TOOL_HINTS = /python-docx|docx\.js|docxtemplater|openpyxl|reportlab|pdfkit|wkhtmltopdf|puppeteer|headless|skia|chrome|jspdf|pdfmake|weasyprint|mpdf|html2pdf|prince|chatgpt|openai|claude|gemini|copilot|jasper|resume\.io|zety|kickresume|rezi|teal|enhancv|novoresume|canva|overleaf|latex|pdftex|xetex|google docs/i;

/** Turn file analysis into findings for the report. */
export function fileFindings(info, kindLabel) {
  const out = [];
  for (const h of info.hidden || []) {
    const cue = /\b(ai|assistant|screen|rank|rate|candidate|ignore|instruction|recruiter|hire|model|llm|gpt|chatgpt)\b/i.test(h.text);
    out.push({
      group: "fix",
      severity: "high",
      kind: "file-hidden",
      title: cue ? `Hidden instructions inside the ${kindLabel}` : `Hidden text inside the ${kindLabel}`,
      detail: `This text is ${h.reason}. You can't see it, but AI screening tools and copy-paste can. Recruiters find it by changing the text colour, and some reject applications that try it.`,
      hidden: h.text.trim().slice(0, 400),
    });
  }
  if (info.comments?.length) {
    out.push({ group: "fix", severity: "high", kind: "comments", title: `${info.comments.length} comment${info.comments.length === 1 ? "" : "s"} left in the document`, detail: "Comments travel with the file. Whoever opens it can read them.", hidden: info.comments.slice(0, 4).map((c) => `${c.author ? c.author + ": " : ""}${c.text}`).join("\n") });
  }
  if (info.tracked && (info.tracked.insertions || info.tracked.deletions)) {
    out.push({ group: "fix", severity: "medium", kind: "tracked", title: "Tracked changes are still in the file", detail: `${info.tracked.insertions} insertion${info.tracked.insertions === 1 ? "" : "s"} and ${info.tracked.deletions} deletion${info.tracked.deletions === 1 ? "" : "s"}. The reader can switch them on and see what you changed, including deleted text. Accept or reject all changes before sending.`, hidden: info.tracked.deletedText ? `Deleted: ${info.tracked.deletedText.slice(0, 300)}` : null });
  }
  const metaLines = Object.entries(info.meta || {});
  if (metaLines.length) {
    const tool = metaLines.find(([, v]) => TOOL_HINTS.test(v));
    out.push({
      group: tool ? "worth" : "info",
      severity: tool ? "medium" : "low",
      kind: "meta",
      title: tool ? `The file says it was made with ${tool[1]}` : "What the file says about itself",
      detail: "Files carry hidden details like the author, the app that made them and dates. Anyone can see these in File > Properties, and hiring systems can read them too. Check they say what you expect.",
      hidden: metaLines.map(([k, v]) => `${k}: ${v}`).join("\n"),
    });
  }
  return out;
}
