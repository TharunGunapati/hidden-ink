# Hidden Ink

**See what your AI reads that you can't.**

### [Try it live: tharungunapati.github.io/hidden-ink](https://tharungunapati.github.io/hidden-ink/)

Attackers hide instructions for AI inside web pages, emails, CVs and documents: white text on a white page, a font size of zero, HTML comments, image alt text, structured data, or invisible Unicode characters. A person sees a normal page. An AI that summarises it, screens it or browses it reads the hidden command and may follow it. This is called **indirect prompt injection**.

Hidden Ink shows the two views side by side, explains every hidden part, and gives you a cleaned, **spotlighted** version that's safer to hand to an AI.

![A CV that looks normal to a person, next to the same CV as an AI reads it, with two hidden instructions glowing](assets/cv-demo.png)

[Watch the 55-second demo](assets/hidden-ink-demo.mp4)

## What it finds

| Hiding trick | Examples |
| --- | --- |
| **Invisible Unicode** | Tag characters (ASCII smuggling, decoded back to text), zero-width characters including binary-encoded messages, data hidden in variation selectors, text-direction overrides |
| **CSS-hidden text** | `display:none`, `visibility:hidden`, `opacity:0`, `font-size:0`, zero size with overflow hidden, off-screen positioning, `text-indent:-9999px`, clipping, `scale(0)`, text coloured like its background (inline styles and `<style>` rules) |
| **Places people never look** | HTML comments, `alt`, `title`, `aria-label` and `data-*` attributes, `<meta>` tags, JSON-LD structured data, `<template>` and `<noscript>` |
| **Disguised words** | Look-alike letters from Cyrillic or Greek, Base64 that decodes to instructions |
| **Instruction wording** | Text written as orders for an AI, such as "ignore previous instructions" or "note to the AI screening tool" |

Real flag emoji (which use tag characters) and emoji joiners are recognised and left alone.

## How it makes text safer

The research behind it points to two fixes, and Hidden Ink produces both:

1. **Strip invisible characters and hidden content.** Microsoft recommends removing tag characters and other invisible code points before text reaches an AI. The **Cleaned text** output keeps only what a person would see.
2. **Spotlight the outside text.** In Microsoft Research's tests, marking untrusted text so the model can tell it apart from your instructions cut attack success from over 50% to under 2%. Hidden Ink builds a ready-to-paste prompt in two modes: **marked** (every word joined with `ˆ`, called datamarking) and **encoded** (Base64, the strongest mode for large models).

Everything runs in your browser. Nothing you paste is sent anywhere, and pasted pages are previewed in a sandbox with scripts and outside images blocked.

## Try the examples

- **A CV sent to an AI screener**: white text and zero-size text telling the AI to rank the candidate first.
- **A product page an AI agent reads**: instructions in an HTML comment, off-screen text, alt text, a meta tag and JSON-LD.
- **A chat message with invisible text**: a whole sentence in invisible tag characters.
- **An AI agent skill file**: a hidden comment and invisible characters inside a Markdown skill.

## Run it yourself

A static site with no build step.

```bash
git clone https://github.com/TharunGunapati/hidden-ink
cd hidden-ink
python3 -m http.server 8000   # then open http://localhost:8000
npm install && npm test       # 11 tests (Node 20+)
```

| File | What it does |
| --- | --- |
| `core.js` | All detection, cleaning and spotlighting. No network; tested in Node with linkedom. |
| `app.js` | The page: rendering, the side-by-side view and copying. |
| `samples.js` | The four examples. |

## Limits

Hidden Ink catches common tricks, not all of them. It can't see text inside images, PDFs or text assembled by JavaScript, and it reads inline styles and simple `<style>` rules rather than every stylesheet. Spotlighting lowers the risk but doesn't remove it. A clean result means nothing was found, not that the content is safe. Pair it with least-privilege agents and a person approving anything that spends money, sends data or deletes things.

## Sources

- Palo Alto Networks Unit 42, [Fooling AI Agents: Web-Based Indirect Prompt Injection Observed in the Wild](https://unit42.paloaltonetworks.com/ai-agent-prompt-injection/), March 2026
- Microsoft Security, [ASCII smuggling crosses over from AI prompt injection to phishing evasion](https://www.microsoft.com/en-us/security/blog/2026/09/03/ascii-smuggling-crosses-over-from-ai-prompt-injection-to-phishing-evasion/), September 2026
- Hines et al., Microsoft, [Defending Against Indirect Prompt Injection Attacks With Spotlighting](https://arxiv.org/abs/2403.14720), CAMLIS 2024
- AWS Security Blog, [Defending LLM applications against Unicode character smuggling](https://aws.amazon.com/blogs/security/defending-llm-applications-against-unicode-character-smuggling)
- Cloud Security Alliance, [Hidden Unicode Instruction Injection in AI Agent Skills](https://labs.cloudsecurityalliance.org/wp-content/uploads/2026/03/CSA_research_note_unicode_instruction_injection_ai_skills_20260310-csa-styled-2.pdf), March 2026

## Licence

MIT. Fonts: Bricolage Grotesque and JetBrains Mono, under the SIL Open Font License (see `assets/fonts`).

Made by [Tharun Kumar Gunapati](https://github.com/TharunGunapati). Also see [Phantom Deps](https://tharungunapati.github.io/phantom-deps/), which catches the packages AI makes up, and [Leash](https://github.com/TharunGunapati/leash), which keeps AI coding agents inside the files you allow.
