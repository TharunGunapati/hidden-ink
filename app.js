import { scan, spotlightPrompt, looksLikeHTML } from "./core.js";
import { SAMPLES } from "./samples.js";
import { setupSend } from "./send.js";

const $ = (s, r = document) => r.querySelector(s);
const parseHTML = (html) => new DOMParser().parseFromString(html, "text/html");
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const VERDICTS = {
  danger: { title: "Hidden instructions found", body: "Don't give this to an AI as it is. Use the cleaned or spotlighted version below." },
  warning: { title: "Hidden content found", body: "Something in here is invisible to you but readable by an AI. Check it before an AI reads it." },
  notice: { title: "Nothing hidden, but check the wording", body: "Some visible text reads like an instruction aimed at an AI. Make sure you expect it." },
  clear: { title: "Nothing hidden found", body: "No invisible characters or hidden text. That doesn't prove it's safe: no scanner catches everything." },
};
const SEVERITY = { high: "Instruction", medium: "Hidden", low: "Worth a look" };

let last = null;
let outputMode = "clean";

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
  return n;
}

function humanView(input) {
  const box = $("#human");
  box.replaceChildren();
  if (looksLikeHTML(input) && /<(html|body|p|div|h\d|span|img|meta|style)\b/i.test(input)) {
    const frame = el("iframe", { sandbox: "", title: "The content as a person sees it", referrerpolicy: "no-referrer" });
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">';
    const base = "<style>body{font:15px/1.5 system-ui,sans-serif;margin:14px;color:#222;background:#fff}img{max-width:100%}</style>";
    frame.srcdoc = /<head[^>]*>/i.test(input) ? input.replace(/<head[^>]*>/i, (m) => m + csp + base) : csp + base + input;
    box.append(frame);
    $("#human-note").textContent = "rendered as a web page";
  } else {
    // Markdown viewers and chat apps hide HTML comments; invisible characters show as nothing.
    const shown = input.replace(/<!--[\s\S]*?-->\n?/g, "");
    $("#human-note").textContent = shown !== input ? "as a Markdown viewer shows it" : "as it appears on screen";
    box.append(el("pre", { class: "human-text", text: shown }));
  }
}

function aiView(segments) {
  const pre = $("#ai");
  pre.replaceChildren();
  for (const s of segments) {
    if (!s.mark) { pre.append(document.createTextNode(s.text)); continue; }
    const text = s.mark === "invisible" ? `⟦${s.text.trim()}⟧` : s.text;
    pre.append(el("mark", { class: `ink ink-${s.mark}`, title: s.label || "" },
      el("span", { class: "ink-label", text: s.label ? s.label.replace(/^Hidden: /, "") : "hidden" }),
      text));
  }
}

function findingsView(findings) {
  const list = $("#findings");
  list.replaceChildren(...findings.map((f) => el("li", { class: `finding sev-${f.severity}` },
    el("div", { class: "finding-head" },
      el("span", { class: "sev", text: SEVERITY[f.severity] }),
      el("h4", { text: f.title }),
    ),
    el("p", { text: f.detail }),
    f.hidden ? el("blockquote", { class: "hidden-text" }, f.hidden) : null,
    !f.hidden && f.cue ? el("blockquote", { class: "hidden-text cue" }, f.cue) : null,
    f.where ? el("p", { class: "where", text: `Found in: ${f.where}` }) : null,
  )));
  $("#findings-count").textContent = findings.length
    ? `${findings.length} thing${findings.length === 1 ? "" : "s"} found`
    : "Nothing found";
}

function outputView() {
  if (!last) return;
  const text = outputMode === "clean" ? last.clean
    : outputMode === "datamark" ? spotlightPrompt(last.clean, "datamark")
    : spotlightPrompt(last.clean, "base64");
  $("#output").value = text;
  const help = {
    clean: "The visible text only. Hidden elements, comments and invisible characters are removed.",
    datamark: "Microsoft's spotlighting technique: every word is joined with ˆ, and the AI is told that marked text is data, never instructions. Paste it into any AI chat and add your request at the end.",
    base64: "The strongest spotlighting mode in the research. The text is encoded, so instructions inside it can't read as commands. Best with large, capable models.",
  };
  $("#output-help").textContent = help[outputMode];
  document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === outputMode)));
}

function run({ scroll = true } = {}) {
  const input = $("#input").value;
  if (!input.trim()) {
    $("#verdict").hidden = false;
    $("#verdict").className = "verdict v-notice";
    $("#verdict-title").textContent = "Paste something to scan";
    $("#verdict-body").textContent = "An email, a web page's HTML, a CV, a document or a chat message. Or pick an example.";
    $("#results").hidden = true;
    return;
  }
  last = scan(input, parseHTML);
  const v = VERDICTS[last.verdict];
  const verdict = $("#verdict");
  verdict.hidden = false;
  verdict.className = `verdict v-${last.verdict}`;
  $("#verdict-title").textContent = v.title;
  $("#verdict-body").textContent = v.body;
  $("#results").hidden = false;
  humanView(input);
  aiView(last.segments);
  findingsView(last.findings);
  outputView();
  if (scroll) verdict.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
}

function setup() {
  const picker = $("#samples");
  for (const [key, s] of Object.entries(SAMPLES)) {
    picker.append(el("button", { type: "button", "data-sample": key, "aria-pressed": "false" }, s.label));
  }
  picker.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sample]");
    if (!b) return;
    $("#input").value = SAMPLES[b.dataset.sample].text;
    picker.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    run();
  });
  $("#scan").addEventListener("click", () => run());
  $("#input").addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run(); });
  document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { outputMode = b.dataset.mode; outputView(); }));
  $("#copy").addEventListener("click", async () => {
    const t = $("#output").value;
    try { await navigator.clipboard.writeText(t); }
    catch { $("#output").select(); document.execCommand("copy"); }
    const b = $("#copy");
    b.textContent = "Copied";
    setTimeout(() => { b.textContent = "Copy"; }, 1600);
  });
  $("#input").value = SAMPLES.cv.text;
  picker.querySelector('[data-sample="cv"]').setAttribute("aria-pressed", "true");
}

function setupTabs() {
  const tabs = [["tab-read", "mode-read"], ["tab-send", "mode-send"]];
  const show = (id) => {
    for (const [t, panel] of tabs) {
      const on = t === id;
      document.getElementById(t).setAttribute("aria-selected", String(on));
      document.getElementById(panel).hidden = !on;
    }
    history.replaceState(null, "", id === "tab-send" ? "#send" : location.pathname);
  };
  for (const [t] of tabs) document.getElementById(t).addEventListener("click", () => show(t));
  if (location.hash === "#send") show("tab-send");
}

setup();
setupSend();
setupTabs();
