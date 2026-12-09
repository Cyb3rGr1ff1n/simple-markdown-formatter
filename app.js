/* Simple Markdown Formatter - OneNote Web task pane */
(() => {
  const input = document.getElementById("markdown-input");
  const preview = document.getElementById("preview");
  const status = document.getElementById("office-status");
  const message = document.getElementById("message");
  const insertButton = document.getElementById("insert-btn");
  const wordCount = document.getElementById("word-count");
  let officeReady = false;
  let mermaidCounter = 0;

  const samples = {
  };

  function setMessage(text, isError=false) {
    message.textContent = text;
    message.style.color = isError ? "#ff8585" : "";
  }

  function registerKql() {
    if (!window.hljs || hljs.getLanguage("kql")) return;
    hljs.registerLanguage("kql", () => ({
      name: "Kusto Query Language",
      case_insensitive: true,
      keywords: {
        keyword: "and as asc by case_contains_cs case_insensitive contains count countif desc distinct extend false iff in in~ join let limit make_set max min not null or order project project-away project-keep project-reorder render summarize take top true union where",
        built_in: "ago bin datetime now strcat toupper tolower todouble toint tostring todatetime",
        literal: "true false null"
      },
      contains: [
        hljs.C_LINE_COMMENT_MODE,
        hljs.QUOTE_STRING_MODE,
        hljs.APOS_STRING_MODE,
        { className: "number", begin: "\\b\\d+(?:\\.\\d+)?\\b" },
        { className: "operator", begin: "[=!<>]=?|\\|\\|?|\\+|-|\\*|/" },
        { className: "built_in", begin: "\\b[A-Za-z_][\\w.]*\\s*(?=\\()" }
      ]
    }));
  }

  function configureMarkdown() {
    marked.setOptions({ gfm: true, breaks: false, pedantic: false });
    const renderer = new marked.Renderer();
    renderer.code = ({ text, lang }) => {
      if ((lang || "").toLowerCase() === "mermaid") {
        const id = `mermaid-${++mermaidCounter}`;
        return `<div class="mermaid-wrap" data-mermaid="${id}"><pre class="mermaid-source">${escapeHtml(text)}</pre></div>`;
      }
      let highlighted = escapeHtml(text);
      if (lang && hljs.getLanguage(lang)) {
        highlighted = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value;
      } else if (!lang) {
        highlighted = hljs.highlightAuto(text).value;
      }
      return `<pre><code class="hljs language-${escapeAttr(lang || "text")}">${highlighted}</code></pre>`;
    };
    marked.use({ renderer });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/`/g, "&#96;"); }

  async function render() {
    mermaidCounter = 0;
    registerKql();
    const raw = marked.parse(input.value);
    preview.innerHTML = DOMPurify.sanitize(raw, {
      ADD_TAGS: ["foreignObject"],
      ADD_ATTR: ["class", "style", "data-mermaid", "aria-label", "viewBox", "preserveAspectRatio"]
    });
    const diagrams = preview.querySelectorAll("[data-mermaid]");
    for (const el of diagrams) {
      const source = el.querySelector(".mermaid-source")?.textContent || "";
      try {
        const result = await mermaid.render(`mmd-${Date.now()}-${Math.random().toString(16).slice(2)}`, source);
        el.innerHTML = result.svg;
      } catch (e) {
        el.innerHTML = `<p class="diagram-error">Mermaid error: ${escapeHtml(e.message || e)}</p><pre><code>${escapeHtml(source)}</code></pre>`;
      }
    }
    const words = input.value.trim() ? input.value.trim().split(/\s+/).length : 0;
    wordCount.textContent = `${words} words · ${input.value.split("\n").length} lines`;
  }

  function oneNoteSafeHtml() {
    const clone = preview.cloneNode(true);
    // Convert rendered Mermaid SVGs into PNG data URIs because OneNote's import model supports images, not SVG markup.
    const svgNodes = [...clone.querySelectorAll("svg")];
    const convertSvg = (svg) => new Promise(resolve => {
      try {
        const source = new XMLSerializer().serializeToString(svg);
        const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, image.naturalWidth || 900);
          canvas.height = Math.max(1, image.naturalHeight || 500);
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(image, 0, 0);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL("image/png"));
        };
        image.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
        image.src = url;
      } catch { resolve(null); }
    });

    return Promise.all(svgNodes.map(async svg => {
      const data = await convertSvg(svg);
      if (data) {
        const img = document.createElement("img");
        img.src = data; img.alt = "Mermaid diagram"; img.style.maxWidth = "100%";
        svg.replaceWith(img);
      } else {
        const p = document.createElement("p");
        p.textContent = "[Mermaid diagram preview could not be converted; see source Markdown.]";
        svg.replaceWith(p);
      }
    })).then(() => {
      // OneNote's HTML import supports a subset of HTML. Flatten unsupported elements.
      clone.querySelectorAll("pre").forEach(pre => {
        const code = pre.querySelector("code");
        const p = document.createElement("p");
        p.style.fontFamily = "Consolas, Courier New, monospace";
        p.style.whiteSpace = "pre-wrap";
        p.style.backgroundColor = "#f1f3f5";
        p.style.padding = "8px";
        const appendHighlighted = (sourceNode, targetNode) => {
          if (sourceNode.nodeType === Node.TEXT_NODE) {
            const parts = sourceNode.nodeValue.split("\n");
            parts.forEach((part, index) => {
              if (index) targetNode.appendChild(document.createElement("br"));
              if (part) targetNode.appendChild(document.createTextNode(part));
            });
            return;
          }
          if (sourceNode.nodeType !== Node.ELEMENT_NODE) return;
          const span = document.createElement("span");
          span.style.fontFamily = "Consolas, Courier New, monospace";
          const computed = window.getComputedStyle(sourceNode);
          if (computed.color) span.style.color = computed.color;
          if (computed.fontWeight && computed.fontWeight !== "400") span.style.fontWeight = computed.fontWeight;
          if (computed.fontStyle && computed.fontStyle !== "normal") span.style.fontStyle = computed.fontStyle;
          [...sourceNode.childNodes].forEach(child => appendHighlighted(child, span));
          targetNode.appendChild(span);
        };
        const source = code || pre;
        [...source.childNodes].forEach(child => appendHighlighted(child, p));
        pre.replaceWith(p);
      });
      clone.querySelectorAll("code:not(pre code)").forEach(code => {
        const span = document.createElement("span");
        span.style.fontFamily = "Consolas, Courier New, monospace";
        span.style.backgroundColor = "#f1f3f5";
        span.textContent = code.textContent;
        code.replaceWith(span);
      });
      clone.querySelectorAll("blockquote").forEach(q => {
        const p = document.createElement("p");
        p.textContent = "NOTE: " + q.textContent;
        q.replaceWith(p);
      });
      // Normalize GFM table wrappers and header cells to OneNote's supported table subset.
      clone.querySelectorAll("thead, tbody, tfoot").forEach(wrapper => {
        const frag = document.createDocumentFragment();
        while (wrapper.firstChild) frag.appendChild(wrapper.firstChild);
        wrapper.replaceWith(frag);
      });
      clone.querySelectorAll("th").forEach(th => {
        const td = document.createElement("td");
        while (th.firstChild) td.appendChild(th.firstChild);
        td.style.fontWeight = "bold";
        th.replaceWith(td);
      });
      clone.querySelectorAll("hr").forEach(hr => {
        const p = document.createElement("p"); p.textContent = "────────────────────────";
        hr.replaceWith(p);
      });
      clone.querySelectorAll("div").forEach(div => {
        const frag = document.createDocumentFragment();
        while (div.firstChild) frag.appendChild(div.firstChild);
        div.replaceWith(frag);
      });
      clone.querySelectorAll("input").forEach(el => {
        const p = document.createElement("span");
        p.textContent = el.checked ? "☑ " : "☐ ";
        el.replaceWith(p);
      });
      // Keep only elements documented by OneNote's page-content HTML importer.
      const allowed = new Set(["HTML","BODY","DIV","SPAN","BR","P","IMG","A","UL","OL","LI","TABLE","TR","TD","H1","H2","H3","H4","H5","H6","B","EM","STRONG","I","U","DEL","SUP","SUB","CITE"]);
      const walker = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.reverse().forEach(node => {
        if (!allowed.has(node.tagName)) {
          const frag = document.createDocumentFragment();
          while (node.firstChild) frag.appendChild(node.firstChild);
          node.replaceWith(frag);
        } else {
          [...node.attributes].forEach(attr => {
            if (!["href","src","alt","title","style","colspan","rowspan","width","height"].includes(attr.name.toLowerCase())) node.removeAttribute(attr.name);
          });
        }
      });
      return clone.innerHTML;
    });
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
    } catch (err) {
      setMessage(`Could not insert content: ${err.message || err}`, true);
    } finally {
      insertButton.disabled = !officeReady;
    }
  }

  async function copyHtml() {
    try {
      const html = await oneNoteSafeHtml();
      await navigator.clipboard.writeText(html);
      setMessage("OneNote-compatible HTML copied to clipboard.");
    } catch (e) { setMessage("Clipboard copy failed: " + (e.message || e), true); }
  }

  function downloadMarkdown() {
    const blob = new Blob([input.value], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "soc-notes.md"; a.click();
    URL.revokeObjectURL(url);
    setMessage("Markdown file exported.");
  }

  input.addEventListener("input", render);
  document.getElementById("theme-toggle").addEventListener("click", () => document.body.classList.toggle("light"));
  document.getElementById("clear-btn").addEventListener("click", () => { input.value = ""; render(); setMessage("Editor cleared."); });
  document.getElementById("sample-select").addEventListener("change", e => {
    if (samples[e.target.value]) { input.value = samples[e.target.value]; render(); setMessage("Sample loaded."); }
    e.target.value = "";
  });
  document.getElementById("insert-btn").addEventListener("click", insertIntoOneNote);
  document.getElementById("copy-html-btn").addEventListener("click", copyHtml);
  document.getElementById("download-md-btn").addEventListener("click", downloadMarkdown);

  mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });
  configureMarkdown();
  input.value = samples.kql;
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
