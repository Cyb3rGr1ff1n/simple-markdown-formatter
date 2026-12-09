/* Simple Markdown Formatter - OneNote Web task pane */
(() => {
  "use strict";

  const input = document.getElementById("markdown-input");
  const preview = document.getElementById("preview");
  const status = document.getElementById("office-status");
  const message = document.getElementById("message");
  const insertButton = document.getElementById("insert-btn");
  const wordCount = document.getElementById("word-count");
  const sampleSelect = document.getElementById("sample-select");

  let officeReady = false;
  let mermaidCounter = 0;
  let renderVersion = 0;

  // Generic examples only: no company, product, SIEM, or internal-tool references.
  const samples = {
    query: `# Simple SQL example

A small, generic query:

\`\`\`sql
SELECT
    product_name,
    category,
    price
FROM products
WHERE price > 20
ORDER BY price DESC;
\`\`\`

You can replace this example with any Markdown or code snippet.`,

    notes: `# Meeting notes

## Topics
- Project status
- Upcoming milestones
- Open questions

## Decisions
1. Confirm the next delivery date.
2. Share the updated documentation.
3. Review progress at the next meeting.

## Action items
- [ ] Update the project plan
- [ ] Send the meeting summary
- [ ] Schedule the follow-up`,

    mermaid: `# Simple workflow

\`\`\`mermaid
flowchart TD
    A[Start] --> B{Information complete?}
    B -->|Yes| C[Continue]
    B -->|No| D[Request details]
    D --> B
    C --> E[Finish]
\`\`\``
  };

  function setMessage(text, isError = false) {
    if (!message) return;
    message.textContent = text;
    message.style.color = isError ? "#ff8585" : "";
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/`/g, "&#96;");
  }

  function highlightQueryLanguage(source, language) {
    const keywords = language === "kql"
      ? /\b(where|project|extend|summarize|by|count|join|on|let|union|order|sort|take|limit|top|distinct|render|as|and|or|not|contains|has|startswith|endswith|in|between|true|false|null)\b/gi
      : /\b(SELECT|FROM|WHERE|AND|OR|NOT|IN|LIKE|AS|BY|SORT|TOP|LIMIT|DEDUP|STATS|EVAL|RENAME|TABLE|FIELDS|SEARCH|RETURN|TRUE|FALSE|NULL)\b/gi;
    const tokenPattern = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\b\d+(?:\.\d+)?\b)/g;
    let output = "";
    let last = 0;
    for (const match of source.matchAll(tokenPattern)) {
      output += highlightKeywords(escapeHtml(source.slice(last, match.index)), keywords);
      const token = match[0];
      const type = /^(\/\*|\/\/|#)/.test(token) ? "hljs-comment"
        : /^['"]/.test(token) ? "hljs-string" : "hljs-number";
      output += `<span class="${type}">${escapeHtml(token)}</span>`;
      last = match.index + token.length;
    }
    output += highlightKeywords(escapeHtml(source.slice(last)), keywords);
    return output;
  }

  function highlightKeywords(escapedText, keywordPattern) {
    // Input is already HTML-escaped; only wrap keyword matches, never inject source HTML.
    return escapedText.replace(keywordPattern, match => `<span class="hljs-keyword">${match}</span>`);
  }

  function configureMarkdown() {
    if (!window.marked) {
      throw new Error("The Markdown library (Marked) did not load.");
    }

    marked.setOptions({
      gfm: true,
      breaks: false,
      pedantic: false
    });

    const renderer = new marked.Renderer();

    // Marked 15 supplies a token object. The string form is also accepted
    // for compatibility with older Marked renderer signatures.
    renderer.code = (token, legacyLanguage) => {
      const codeText = (typeof token === "string")
        ? token
        : String(token?.text ?? "");
      const rawLanguage = (typeof token === "string")
        ? (legacyLanguage ?? "")
        : (token?.lang ?? "");
      const language = String(rawLanguage).trim().split(/\s+/, 1)[0].toLowerCase();

      if (language === "mermaid") {
        const id = `mermaid-${++mermaidCounter}`;
        return `<div class="mermaid-wrap" data-mermaid="${id}"><pre class="mermaid-source">${escapeHtml(codeText)}</pre></div>`;
      }

      // Use Highlight.js when the requested grammar is bundled. KQL/SPL are
      // not included in the common bundle, so provide lightweight query
      // highlighting for those languages. Unknown languages remain readable
      // and are still identified in the preview label.
      let highlightedCode = escapeHtml(codeText);
      if ((language === "kql" || language === "spl") && codeText) {
        highlightedCode = highlightQueryLanguage(codeText, language);
      } else if (language && window.hljs && typeof hljs.getLanguage === "function" && hljs.getLanguage(language)) {
        try {
          highlightedCode = hljs.highlight(codeText, {
            language,
            ignoreIllegals: true
          }).value;
        } catch (error) {
          console.warn(`Highlighting failed for language "${language}". Showing plain text instead.`, error);
        }
      }

      const languageClass = escapeAttr(language || "text");
      const languageLabel = escapeAttr(language || "text").toUpperCase();
      return `<pre class="code-block" data-language="${languageLabel}"><code class="hljs language-${languageClass}">${highlightedCode}</code></pre>`;
    };

    marked.use({ renderer });
  }

  function updateWordCount() {
    const value = input.value;
    const words = value.trim() ? value.trim().split(/\s+/).length : 0;
    const lines = value.length ? value.split("\n").length : 1;
    wordCount.textContent = `${words} words · ${lines} lines`;
  }

  async function render() {
    const thisRender = ++renderVersion;
    mermaidCounter = 0;
    updateWordCount();

    try {
      // Parse the full editor value on every input event, including backticks.
      const html = marked.parse(input.value);
      preview.innerHTML = DOMPurify.sanitize(html, {
        ADD_TAGS: ["foreignObject"],
        ADD_ATTR: ["class", "style", "data-mermaid", "aria-label", "viewBox", "preserveAspectRatio"]
      });
    } catch (error) {
      console.error("Markdown preview render failed:", error);
      // Keep the preview responsive even if a parser/plugin encounters bad input.
      preview.textContent = input.value;
      setMessage(`Preview error: ${error?.message || error}`, true);
      return;
    }

    // Render Mermaid diagrams separately. A slow earlier render must not
    // overwrite a newer preview after the user continues typing.
    const diagrams = [...preview.querySelectorAll("[data-mermaid]")];
    for (const element of diagrams) {
      if (thisRender !== renderVersion) return;

      const source = element.querySelector(".mermaid-source")?.textContent || "";
      try {
        if (!window.mermaid) throw new Error("Mermaid did not load.");
        const result = await mermaid.render(
          `mermaid-render-${thisRender}-${++mermaidCounter}`,
          source
        );
        if (thisRender !== renderVersion || !element.isConnected) return;
        element.innerHTML = result.svg;
      } catch (error) {
        if (thisRender !== renderVersion || !element.isConnected) return;
        element.innerHTML = `<p class="diagram-error">Diagram preview unavailable: ${escapeHtml(error?.message || error)}</p><pre><code>${escapeHtml(source)}</code></pre>`;
      }
    }
  }

  async function oneNoteSafeHtml() {
    const clone = preview.cloneNode(true);
    const svgNodes = [...clone.querySelectorAll("svg")];

    const convertSvg = svg => new Promise(resolve => {
      try {
        const source = new XMLSerializer().serializeToString(svg);
        const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const image = new Image();

        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, image.naturalWidth || 900);
          canvas.height = Math.max(1, image.naturalHeight || 500);
          const context = canvas.getContext("2d");
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL("image/png"));
        };

        image.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(null);
        };
        image.src = url;
      } catch {
        resolve(null);
      }
    });

    await Promise.all(svgNodes.map(async svg => {
      const dataUrl = await convertSvg(svg);
      if (dataUrl) {
        const image = document.createElement("img");
        image.src = dataUrl;
        image.alt = "Diagram";
        image.style.maxWidth = "100%";
        svg.replaceWith(image);
      } else {
        const paragraph = document.createElement("p");
        paragraph.textContent = "[Diagram preview could not be converted; see the source Markdown.]";
        svg.replaceWith(paragraph);
      }
    }));

    // Convert code blocks to OneNote-friendly paragraphs with preserved spacing.
    clone.querySelectorAll("pre").forEach(pre => {
      const code = pre.querySelector("code");
      const text = code ? code.textContent : pre.textContent;
      const paragraph = document.createElement("p");
      paragraph.style.fontFamily = "Consolas, Courier New, monospace";
      paragraph.style.whiteSpace = "pre-wrap";
      paragraph.style.backgroundColor = "#f1f3f5";
      paragraph.style.padding = "8px";

      text.split("\n").forEach((line, index) => {
        if (index) paragraph.appendChild(document.createElement("br"));
        const span = document.createElement("span");
        span.textContent = line || " ";
        span.style.fontFamily = "Consolas, Courier New, monospace";
        paragraph.appendChild(span);
      });
      pre.replaceWith(paragraph);
    });

    clone.querySelectorAll("blockquote").forEach(quote => {
      const paragraph = document.createElement("p");
      paragraph.textContent = "NOTE: " + quote.textContent;
      quote.replaceWith(paragraph);
    });

    clone.querySelectorAll("hr").forEach(rule => {
      const paragraph = document.createElement("p");
      paragraph.textContent = "────────────────────────";
      rule.replaceWith(paragraph);
    });

    clone.querySelectorAll("div").forEach(div => {
      const fragment = document.createDocumentFragment();
      while (div.firstChild) fragment.appendChild(div.firstChild);
      div.replaceWith(fragment);
    });

    clone.querySelectorAll("input").forEach(element => {
      const span = document.createElement("span");
      span.textContent = element.checked ? "☑ " : "☐ ";
      element.replaceWith(span);
    });

    const allowed = new Set([
      "HTML", "BODY", "DIV", "SPAN", "BR", "P", "IMG", "A", "UL", "OL", "LI",
      "TABLE", "TR", "TD", "H1", "H2", "H3", "H4", "H5", "H6", "B", "EM",
      "STRONG", "I", "U", "DEL", "SUP", "SUB", "CITE"
    ]);
    const walker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    nodes.reverse().forEach(node => {
      if (!allowed.has(node.tagName)) {
        const fragment = document.createDocumentFragment();
        while (node.firstChild) fragment.appendChild(node.firstChild);
        node.replaceWith(fragment);
      } else {
        [...node.attributes].forEach(attribute => {
          if (!["href", "src", "alt", "title", "style", "colspan", "rowspan", "width", "height"].includes(attribute.name.toLowerCase())) {
            node.removeAttribute(attribute.name);
          }
        });
      }
    });

    return clone.innerHTML;
  }

  async function insertIntoOneNote() {
    if (!officeReady || !window.OneNote) {
      setMessage("OneNote API is unavailable. Open this add-in from OneNote Web.", true);
      return;
    }

    insertButton.disabled = true;
    setMessage("Preparing formatted content…");
    try {
      const html = await oneNoteSafeHtml();
      if (!html.trim()) throw new Error("There is no content to insert.");

      await OneNote.run(async context => {
        const page = context.application.getActivePage();
        page.addOutline(40, 100, html);
        await context.sync();
      });
      setMessage("Content inserted into the current OneNote page.");
    } catch (error) {
      setMessage(`Could not insert content: ${error?.message || error}`, true);
    } finally {
      insertButton.disabled = !officeReady;
    }
  }

  async function copyHtml() {
    try {
      const html = await oneNoteSafeHtml();
      await navigator.clipboard.writeText(html);
      setMessage("OneNote-compatible HTML copied to clipboard.");
    } catch (error) {
      setMessage("Clipboard copy failed: " + (error?.message || error), true);
    }
  }

  function downloadMarkdown() {
    const blob = new Blob([input.value], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "notes.md";
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("Markdown file exported.");
  }

  // The input event fires for typing, paste, cut, drag/drop, and other edits.
  input.addEventListener("input", () => {
    render();
    setMessage("Preview updated.");
  });

  document.getElementById("theme-toggle").addEventListener("click", () => {
    document.body.classList.toggle("light");
  });

  document.getElementById("clear-btn").addEventListener("click", () => {
    input.value = "";
    render();
    setMessage("Editor cleared.");
  });

  sampleSelect.addEventListener("change", event => {
    const sample = samples[event.target.value];
    if (sample) {
      input.value = sample;
      render();
      setMessage("Sample loaded.");
    }
    event.target.value = "";
  });

  insertButton.addEventListener("click", insertIntoOneNote);
  document.getElementById("copy-html-btn").addEventListener("click", copyHtml);
  document.getElementById("download-md-btn").addEventListener("click", downloadMarkdown);

  if (window.mermaid) {
    mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });
  }

  try {
    configureMarkdown();
  } catch (error) {
    console.error(error);
    setMessage(error.message || String(error), true);
  }

  input.value = "";
  render();

  if (window.Office) {
    Office.onReady(info => {
      if (info.host === Office.HostType.OneNote) {
        officeReady = true;
        status.textContent = "Connected to OneNote";
        status.classList.add("ready");
        insertButton.disabled = false;
      } else {
        status.textContent = "Open in OneNote Web";
        status.classList.add("error");
      }
    });
  } else {
    status.textContent = "Preview mode";
  }
})();
