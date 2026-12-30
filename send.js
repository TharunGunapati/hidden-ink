// "Before you send" mode: paste or upload what an AI wrote for you and see what gives it away.
import { checkWriting, cleanWriting, analyzeDocx, fileFindings, CLEAN_DEFAULTS } from "./sendcheck.js";
import { SEND_SAMPLES } from "./samples.js";

const $ = (s, r = document) => r.querySelector(s);
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const GROUPS = {
  fix: { title: "Fix before you send it", tag: "Fix" },
  worth: { title: "Worth fixing", tag: "Worth fixing" },
  style: { title: "Reads like AI to a person", tag: "Style" },
  info: { title: "File details", tag: "Info" },
};
const LEGEND = [
  ["file-hidden", "Hidden in the file"], ["invisible", "Invisible character"], ["tracking", "AI link tag"],
  ["placeholder", "Placeholder"], ["leftover", "Chatbot leftover"], ["space", "Unusual space"], ["markdown", "Chat formatting"], ["style", "AI-sounding phrase"],
];

let state = { text: "", visible: null, findings: [], label: "" };
const opts = { ...CLEAN_DEFAULTS };

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v; else if (k === "text") n.textContent = v; else n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
  return n;
}

// ------------------------------------------------------------------ files

async function readPdf(buf) {
  const pdfjs = await import("./assets/vendor/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("./assets/vendor/pdf.worker.min.mjs", import.meta.url).toString();
  const pdf = await pdfjs.getDocument({ data: buf, isEvalSupported: false }).promise;
  const hidden = [];
  let all = "", visible = "";
  for (let p = 1; p <= Math.min(pdf.numPages, 10); p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport }).promise;
    const content = await page.getTextContent();
    let lastY = null;
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const str = item.str;
      const tx = pdfjs.Util.transform(viewport.transform, item.transform);
      const size = Math.hypot(item.transform[2], item.transform[3]);
      const h = Math.hypot(tx[2], tx[3]);
      const x = tx[4], y = tx[5] - h, w = Math.max(item.width * viewport.scale, 1);
      const newLine = lastY !== null && Math.abs(lastY - tx[5]) > 2;
      const sep = newLine ? (all.endsWith("\n") ? "" : "\n") : (all && !/\s$/.test(all) && str && !/^\s/.test(str) ? " " : "");
      lastY = tx[5];
      all += sep + str;
      if (item.hasEOL) all += "\n";
      if (!str.trim()) { if (!visible.endsWith("\n") || sep !== "\n") visible += sep + str; continue; }
      let reason = null;
      if (size < 2.5) reason = `set to ${size.toFixed(1)}pt, too small to read`;
      else if (x > canvas.width || x + w < 0 || y > canvas.height || y + h < 0) reason = "placed outside the page";
      else {
        const sx = Math.max(0, Math.floor(x)), sy = Math.max(0, Math.floor(y));
        const sw = Math.max(1, Math.min(canvas.width - sx, Math.ceil(w))), sh = Math.max(1, Math.min(canvas.height - sy, Math.ceil(h)));
        const data = ctx.getImageData(sx, sy, sw, sh).data;
        let min = 255, max = 0;
        for (let i = 0; i < data.length; i += 4) {
          const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (l < min) min = l; if (l > max) max = l;
        }
        if (max - min < 28) reason = "invisible on the page (same colour as the background)";
      }
      if (reason) {
        const last = hidden[hidden.length - 1];
        if (last && last.reason === reason) last.text += " " + str; else hidden.push({ text: str, reason });
      } else {
        visible += (sep === "\n" && visible.endsWith("\n") ? "" : sep) + str + (item.hasEOL ? "\n" : "");
      }
    }
    all += "\n";
    visible += "\n";
  }
  const meta = {};
  try {
    const { info } = await pdf.getMetadata();
    const fmt = (d) => (typeof d === "string" && /^D:\d{8}/.test(d) ? `${d.slice(2, 6)}-${d.slice(6, 8)}-${d.slice(8, 10)}` : d);
    for (const [k, label] of [["Title", "Title"], ["Author", "Author"], ["Creator", "Made with"], ["Producer", "PDF made by"], ["CreationDate", "Created"], ["ModDate", "Modified"], ["Keywords", "Keywords"]]) {
      if (info?.[k]) meta[label] = fmt(String(info[k]));
    }
  } catch { /* metadata is optional */ }
  return { text: all.replace(/[ \t]+\n/g, "\n").trim(), visibleText: visible.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), hidden, meta };
}

async function readDocx(buf) {
  const { unzipSync } = await import("./assets/vendor/fflate.js");
  const files = unzipSync(new Uint8Array(buf));
  return analyzeDocx(files, (s) => new DOMParser().parseFromString(s, "application/xml"));
}

async function handleFile(file) {
  const status = $("#s-verdict");
  status.hidden = false;
  status.className = "verdict v-notice";
  $("#s-verdict-title").textContent = `Reading ${file.name}…`;
  $("#s-verdict-body").textContent = "This happens in your browser. The file isn't uploaded anywhere.";
  try {
    const buf = await file.arrayBuffer();
    const name = file.name.toLowerCase();
    let info, label;
    if (name.endsWith(".pdf") || file.type === "application/pdf") { info = await readPdf(buf); label = "PDF"; }
    else if (name.endsWith(".docx")) { info = await readDocx(buf); label = "Word document"; }
    else if (name.endsWith(".doc")) throw new Error("Old .doc files aren't supported. Save it as .docx or PDF and try again.");
    else { $("#s-input").value = new TextDecoder().decode(buf); run(); return; }
    $("#s-input").value = info.text;
    run({ file: info, kind: label, label: `${label}: ${file.name}` });
  } catch (e) {
    status.className = "verdict v-warning";
    $("#s-verdict-title").textContent = "Couldn't read that file";
    $("#s-verdict-body").textContent = e.message || String(e);
  }
}

// ----------------------------------------------------------------- render

function renderMarked(segments) {
  const pre = $("#s-marked");
  pre.replaceChildren();
  for (const s of segments) {
    if (!s.mark) { pre.append(document.createTextNode(s.text)); continue; }
    pre.append(el("mark", { class: `m m-${s.mark}`, title: s.label || "" }, s.text));
  }
  const used = new Set(segments.filter((s) => s.mark).map((s) => s.mark));
  $("#s-legend").replaceChildren(...LEGEND.filter(([k]) => used.has(k)).map(([k, t]) => el("li", {}, el("i", { class: `m m-${k}` }, " "), t)));
}

function renderFindings(findings) {
  const wrap = $("#s-findings");
  wrap.replaceChildren();
  for (const [key, g] of Object.entries(GROUPS)) {
    const list = findings.filter((f) => f.group === key);
    if (!list.length) continue;
    wrap.append(el("h4", { class: `group g-${key}` }, `${g.title} (${list.length})`));
    wrap.append(el("ul", { class: "findings-list" }, list.map((f) => el("li", { class: `finding sev-${f.severity} grp-${key}` },
      el("div", { class: "finding-head" }, el("span", { class: "sev", text: g.tag }), el("h4", { text: f.title })),
      el("p", { text: f.detail }),
      f.hidden ? el("blockquote", { class: "hidden-text" }, f.hidden) : null,
    ))));
  }
  if (!findings.length) wrap.append(el("p", { class: "sub", text: "Nothing to fix." }));
}

function renderClean() {
  const base = state.visible ?? state.text;
  $("#s-clean").value = cleanWriting(base, opts);
}

function verdict(findings) {
  const fix = findings.filter((f) => f.group === "fix").length;
  const worth = findings.filter((f) => f.group === "worth").length;
  const style = findings.filter((f) => f.group === "style").length;
  if (fix) return ["v-danger", `${fix} thing${fix === 1 ? "" : "s"} to fix before you send this`, "These would show a reader, or a website, that the text came straight from an AI, or could get an application rejected. The clean copy fixes most of them; placeholders you fill in yourself."];
  if (worth) return ["v-warning", "Nearly there: a few things worth fixing", "Nothing hidden or embarrassing, but there are small traces of the chat window. The clean copy removes them."];
  if (style) return ["v-notice", "No hidden traces, just some AI-sounding phrases", "Swap the marked phrases for specific examples and your own words, and it will read like you."];
  return ["v-clear", "Nothing found", "No hidden characters, chatbot leftovers, placeholders or AI link tags. Give it a final read in your own voice before you send it."];
}

function run({ file = null, kind = "document", label = "", scroll = true } = {}) {
  const text = $("#s-input").value;
  if (!text.trim()) {
    $("#s-verdict").hidden = false;
    $("#s-verdict").className = "verdict v-notice";
    $("#s-verdict-title").textContent = "Paste something or upload a file";
    $("#s-verdict-body").textContent = "A CV, cover letter, email or any text you got from ChatGPT, Claude, Gemini or Copilot.";
    $("#s-results").hidden = true;
    return;
  }
  const extraRanges = [];
  if (file) for (const h of file.hidden) {
    const t = h.text.trim();
    let at = text.indexOf(t);
    if (at < 0) at = text.indexOf(t.split(" ").slice(0, 4).join(" "));
    if (at >= 0) extraRanges.push({ start: at, end: at + t.length, kind: "file-hidden", label: `Hidden: ${h.reason}` });
  }
  const r = checkWriting(text, { extraRanges });
  const findings = file ? [...fileFindings(file, kind), ...r.findings] : r.findings;
  const order = { fix: 0, worth: 1, style: 2, info: 3 };
  findings.sort((a, b) => order[a.group] - order[b.group]);
  state = { text, visible: file ? file.visibleText : null, findings, label };
  const [cls, title, body] = verdict(findings);
  const v = $("#s-verdict");
  v.hidden = false; v.className = `verdict ${cls}`;
  $("#s-verdict-title").textContent = title;
  $("#s-verdict-body").textContent = body;
  $("#s-results").hidden = false;
  $("#s-source").textContent = label || "Pasted text";
  renderMarked(r.segments);
  renderFindings(findings);
  renderClean();
  if (scroll) v.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
}

// ------------------------------------------------------------------ setup

export function setupSend() {
  const picker = $("#s-samples");
  for (const [key, s] of Object.entries(SEND_SAMPLES)) picker.append(el("button", { type: "button", "data-ssample": key, "aria-pressed": "false" }, s.label));
  picker.append(el("button", { type: "button", "data-sfile": "assets/samples/sample-cv.pdf", "aria-pressed": "false" }, "Sample CV (PDF)"));
  picker.append(el("button", { type: "button", "data-sfile": "assets/samples/sample-cover-letter.docx", "aria-pressed": "false" }, "Sample cover letter (Word)"));
  picker.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    picker.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    if (b.dataset.ssample) { $("#s-input").value = SEND_SAMPLES[b.dataset.ssample].text; run(); }
    if (b.dataset.sfile) {
      const res = await fetch(b.dataset.sfile);
      const blob = await res.blob();
      handleFile(new File([blob], b.dataset.sfile.split("/").pop(), { type: blob.type }));
    }
  });
  $("#s-check").addEventListener("click", () => run());
  $("#s-input").addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run(); });
  $("#s-file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) handleFile(f); e.target.value = ""; });
  const desk = $("#s-desk");
  desk.addEventListener("dragover", (e) => { e.preventDefault(); desk.classList.add("drop"); });
  desk.addEventListener("dragleave", () => desk.classList.remove("drop"));
  desk.addEventListener("drop", (e) => { e.preventDefault(); desk.classList.remove("drop"); const f = e.dataTransfer.files[0]; if (f) handleFile(f); });
  document.querySelectorAll("[data-opt]").forEach((c) => {
    c.checked = opts[c.dataset.opt];
    c.addEventListener("change", () => { opts[c.dataset.opt] = c.checked; renderClean(); });
  });
  $("#s-copy").addEventListener("click", async () => {
    const t = $("#s-clean").value;
    try { await navigator.clipboard.writeText(t); } catch { $("#s-clean").select(); document.execCommand("copy"); }
    $("#s-copy").textContent = "Copied";
    setTimeout(() => { $("#s-copy").textContent = "Copy clean text"; }, 1600);
  });
  $("#s-download").addEventListener("click", () => {
    const blob = new Blob([$("#s-clean").value], { type: "text/plain;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "clean-text.txt" });
    document.body.append(a); a.click(); a.remove();
  });
  $("#s-input").value = SEND_SAMPLES.cover.text;
  picker.querySelector('[data-ssample="cover"]').setAttribute("aria-pressed", "true");
}
