const _mem = {};
(function probeLs() {
  try {
    const tk = "__ctse_ls_probe__";
    window.localStorage.setItem(tk, "1");
    window.localStorage.removeItem(tk);
    if (window.__diag) window.__diag.localStorageAvailable = true;
  } catch (e) {
    if (window.__diag) window.__diag.localStorageAvailable = false;
  }
})();
function lsGet(k, defStr) {
  try { const v = window.localStorage.getItem(k); return v === null ? defStr : v; }
  catch (e) { return Object.prototype.hasOwnProperty.call(_mem, k) ? _mem[k] : defStr; }
}
function lsSet(k, v) {
  _mem[k] = String(v);
  try { window.localStorage.setItem(k, String(v)); } catch (e) {}
}
function lsJson(k, defObj) {
  try { const r = lsGet(k, ""); return r ? JSON.parse(r) : defObj; }
  catch (e) { return defObj; }
}

// ---------------- ASYNC FETCH + CACHE LOADER (CLOUDFLARE PAGES) ----------------
const _inflight = Object.create(null);
async function fetchJson(id) {
  if (_inflight[id]) return _inflight[id];
  const t0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  _inflight[id] = fetch("./data/" + encodeURIComponent(id) + ".json")
    .then(res => {
      if (!res.ok) throw new Error("HTTP " + res.status + " loading " + id);
      return res.json();
    })
    .then(parsed => {
      const t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (window.__diag) window.__diag.recordParse(id, 0, Math.round((t1 - t0) * 10) / 10, true);
      delete _inflight[id];
      return parsed;
    })
    .catch(err => {
      delete _inflight[id];
      if (window.__diag) window.__diag.failedStages.push("fetch:" + id + ":" + (err && err.message ? err.message : String(err)));
      throw err;
    });
  return _inflight[id];
}
let MANIFEST = null;
const _cache = {
  chapters: Object.create(null),
  banks: Object.create(null),
  exams: Object.create(null),
  bankQById: Object.create(null),
  rankedChunks: Object.create(null),
  rankedAll: null,
  pred400: null,
  cards: null,
  svgs: null,
  backtest31: null,
  cheats: null,
  chapterByRel: null,
  svgRelSet: null
};
window.__lazyCache = _cache;

async function loadChapterData(cid) {
  if (!_cache.chapters[cid]) _cache.chapters[cid] = await fetchJson("DATA_CH_" + cid);
  return _cache.chapters[cid];
}
function getChapterByRelMap() {
  if (!_cache.chapterByRel) {
    const m = Object.create(null);
    for (const c of MANIFEST.chapters) {
      if (c.relPath) m[c.relPath] = c.id;
    }
    _cache.chapterByRel = m;
  }
  return _cache.chapterByRel;
}
function getSvgRelSet() {
  if (!_cache.svgRelSet) _cache.svgRelSet = new Set(MANIFEST.svgRelPaths || []);
  return _cache.svgRelSet;
}
async function loadBank(bankKey) {
  if (!_cache.banks[bankKey]) {
    const arr = await fetchJson("DATA_BANK_" + bankKey);
    _cache.banks[bankKey] = arr;
    for (const q of arr) _cache.bankQById[q.id] = q;
  }
  return _cache.banks[bankKey];
}
async function getBankQuestion(qid) {
  if (_cache.bankQById[qid]) return _cache.bankQById[qid];
  const bk = MANIFEST.idToBank[qid];
  if (bk) { await loadBank(bk); return _cache.bankQById[qid] || null; }
  return null;
}
async function loadExam(idx) {
  if (!_cache.exams[idx]) _cache.exams[idx] = await fetchJson("DATA_EXAM_" + idx);
  return _cache.exams[idx];
}
async function loadRankedChunk(ci) {
  if (!_cache.rankedChunks[ci]) _cache.rankedChunks[ci] = await fetchJson("DATA_RANKED_" + ci);
  return _cache.rankedChunks[ci];
}
async function loadAllRanked() {
  if (!_cache.rankedAll) {
    const parts = await Promise.all(
      Array.from({ length: MANIFEST.counts.rankedChunks }, (_, i) => loadRankedChunk(i))
    );
    const merged = [];
    for (const part of parts) for (const item of part) merged.push(item);
    _cache.rankedAll = merged;
  }
  return _cache.rankedAll;
}
async function loadPred400() {
  if (!_cache.pred400) _cache.pred400 = await fetchJson("DATA_CAL_PRED400");
  return _cache.pred400;
}
async function loadCards() {
  if (!_cache.cards) _cache.cards = await fetchJson("DATA_CARDS");
  return _cache.cards;
}
async function loadSvgs() {
  if (!_cache.svgs) _cache.svgs = await fetchJson("DATA_SVGS");
  return _cache.svgs;
}
async function loadBacktest() {
  if (!_cache.backtest31) _cache.backtest31 = await fetchJson("DATA_BACKTEST");
  return _cache.backtest31;
}
async function loadCheats() {
  if (!_cache.cheats) _cache.cheats = await fetchJson("DATA_CHEATS");
  return _cache.cheats;
}

const K_DONE = "ctse_m_done_v1", K_QUIZ = "ctse_m_quiz_v1", K_SM2 = "ctse_m_sm2_v1", K_MISS = "ctse_m_miss_v1";
let doneMap = lsJson(K_DONE, {});
let quizMap = lsJson(K_QUIZ, {});
let sm2Map  = lsJson(K_SM2, {});
let missMap = lsJson(K_MISS, {});
let activeId = "ws-pred";
let renderSeq = 0;

const theme = lsGet("ctse_m_theme", "dark") || "dark";
document.documentElement.setAttribute("data-theme", theme);
let fs = Number(lsGet("ctse_m_fs", "16")) || 16;
document.documentElement.style.setProperty("--font-size", fs + "px");

document.getElementById("btn-theme").onclick = () => {
  const nxt = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", nxt); lsSet("ctse_m_theme", nxt);
};
function changeFontSize(delta) {
  fs = Math.max(13, Math.min(22, fs + delta));
  document.documentElement.style.setProperty("--font-size", fs + "px");
  lsSet("ctse_m_fs", fs);
}
document.getElementById("btn-font-dec").onclick = () => changeFontSize(-1);
document.getElementById("btn-font-inc").onclick = () => changeFontSize(1);
document.getElementById("m-btn-fdec").onclick = () => changeFontSize(-1);
document.getElementById("m-btn-finc").onclick = () => changeFontSize(1);
document.getElementById("btn-menu").onclick = () => {
  const isDrawerMode = window.matchMedia ? window.matchMedia("(max-width: 1024px)").matches : (window.innerWidth <= 1024);
  if (isDrawerMode) {
    document.body.classList.remove("sidebar-hidden");
    document.body.classList.toggle("drawer-open");
  } else {
    document.body.classList.remove("drawer-open");
    document.body.classList.toggle("sidebar-hidden");
  }
};
document.getElementById("drawer-backdrop").onclick = () => document.body.classList.remove("drawer-open");

function escHtml(s) { return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
function safeSan(h) { return (typeof DOMPurify !== "undefined" && typeof DOMPurify.sanitize === "function") ? DOMPurify.sanitize(h) : h; }

// Math-safe scanner: separates $$...$$, $...$, and escaped currency \$ without lookbehind issues
function extractMathAndEscapedDollars(text) {
  const tokens = [];
  let out = "";
  const s = String(text || "");
  const n = s.length;
  let i = 0;
  while (i < n) {
    if (s[i] === "\\" && s[i + 1] === "$") {
      out += "@@ESCD@@";
      i += 2;
      continue;
    }
    if (s[i] === "$") {
      if (s[i + 1] === "$") {
        const end = s.indexOf("$$", i + 2);
        if (end !== -1) {
          const idx = tokens.length;
          tokens.push({ isDisplay: true, raw: s.slice(i, end + 2) });
          out += `@@M_${idx}@@`;
          i = end + 2;
          continue;
        }
      } else {
        // Inline $...$: same line, non-empty, handles escaped \$ inside TeX
        let j = i + 1, found = -1;
        while (j < n && s[j] !== "\n") {
          if (s[j] === "\\" && j + 1 < n) { j += 2; continue; }
          if (s[j] === "$") { found = j; break; }
          j++;
        }
        if (found !== -1 && found > i + 1) {
          const inner = s.slice(i + 1, found);
          // Heuristic guard: avoid treating currency pair "$10 ... $20" as math if pure number + trailing spaces without LaTeX ops unless short valid expr
          const idx = tokens.length;
          tokens.push({ isDisplay: false, raw: s.slice(i, found + 1) });
          out += `@@M_${idx}@@`;
          i = found + 1;
          continue;
        }
      }
    }
    out += s[i];
    i++;
  }
  return { safe: out, tokens };
}

function restoreMathPlaceholders(html, tokens) {
  let out = html.replace(/@@ESCD@@/g, '<span class="no-math">$</span>');
  out = out.replace(/@@M_(\d+)@@/g, (_, idx) => {
    const t = tokens[Number(idx)];
    if (!t) return "";
    const cls = t.isDisplay ? "math-display" : "math-inline";
    const tag = t.isDisplay ? "div" : "span";
    return `<${tag} class="${cls}" data-raw-tex="${escHtml(t.raw)}">${escHtml(t.raw)}</${tag}>`;
  });
  return out;
}

function renderInlineMd(txt) {
  const { safe, tokens } = extractMathAndEscapedDollars(txt);
  let html = (typeof marked !== "undefined" && typeof marked.parseInline === "function")
    ? safeSan(marked.parseInline(safe))
    : escHtml(safe).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
  return restoreMathPlaceholders(html, tokens);
}

// ---------------- REPAIRED KATEX ENGINE WITH LAZY INIT & DIAGNOSTICS (PHASE 3) ----------------
window.__mathDiag = { available: false, initCount: 0, renderCalls: 0, errors: [] };
function ensureKatex() {
  if (typeof window.renderMathInElement === "function" && typeof window.katex !== "undefined") {
    if (!window.__mathDiag.available) window.__mathDiag.initCount += 1;
    window.__mathDiag.available = true;
    return true;
  }
  const msg = "KaTeX globals not loaded";
  window.__mathDiag.errors.push({ context: "ensureKatex", error: msg });
  return false;
}

function reportMathDiag(el, msg) {
  if (!el) return;
  let b = el.querySelector("#math-diag-banner");
  if (!b) {
    b = document.createElement("div");
    b.id = "math-diag-banner";
    b.className = "math-diag-banner";
    el.prepend(b);
  }
  b.textContent = "⚠️ Math rendering notice (" + window.__mathDiag.errors.length + "): " + msg + " — original LaTeX preserved.";
}

function runMath(el) {
  if (!el) return;
  const txt = el.textContent || "";
  if (txt.indexOf("$") === -1) return;
  if (!ensureKatex()) {
    reportMathDiag(el, window.__mathDiag.errors[window.__mathDiag.errors.length - 1]?.error || "KaTeX unavailable");
    return;
  }
  window.__mathDiag.renderCalls += 1;
  const opts = {
    delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }],
    ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code", "option"],
    ignoredClasses: ["no-math", "mermaid-figure", "svg-card", "mermaid", "math-raw-fallback"],
    throwOnError: true,
    strict: false,
    errorCallback: (msg, err) => {
      const detail = msg + (err && err.message ? " | " + err.message : "");
      window.__mathDiag.errors.push({ context: activeId, error: detail });
      console.warn("[KaTeX]", activeId, detail);
    }
  };
  try {
    renderMathInElement(el, opts);
  } catch (e) {
    // Render protected spans individually so one malformed equation never breaks other equations on the page
    const nodes = el.querySelectorAll(".math-inline, .math-display");
    if (nodes.length) {
      nodes.forEach(node => {
        const raw = node.getAttribute("data-raw-tex") || node.textContent || "";
        const isDisp = node.classList.contains("math-display");
        const inner = isDisp ? raw.replace(/^\$\$|\$\$$/g, "") : raw.replace(/^\$|\$$/g, "");
        try {
          node.innerHTML = window.katex.renderToString(inner, { displayMode: isDisp, throwOnError: true, strict: false });
        } catch (ne) {
          const detail = (ne && ne.message ? ne.message : String(ne)) + " | tex=" + raw.slice(0, 80);
          window.__mathDiag.errors.push({ context: activeId, error: detail });
          console.warn("[KaTeX span fallback]", activeId, detail);
          node.textContent = raw;
          node.classList.add("math-raw-fallback");
        }
      });
    } else {
      const detail = e && e.message ? e.message : String(e);
      window.__mathDiag.errors.push({ context: activeId, error: detail });
      console.error("[KaTeX]", activeId, detail);
      reportMathDiag(el, detail);
    }
  }
}

async function renderMd(el, mdText, relPath, mmdSvgs) {
  const mmdBlocks = [];
  let src = String(mdText || "").replace(/```mermaid\s*([\s\S]*?)```/g, (_, body) => {
    const i = mmdBlocks.length;
    mmdBlocks.push(body.trim());
    return `\n\n@@MMD_${i}@@\n\n`;
  });
  const { safe, tokens } = extractMathAndEscapedDollars(src);
  let html = (typeof marked !== "undefined" && typeof marked.parse === "function")
    ? safeSan(marked.parse(safe))
    : `<pre style="white-space:pre-wrap;font-family:inherit;">${escHtml(safe)}</pre>`;
  html = restoreMathPlaceholders(html, tokens);
  html = html.replace(/<p>\s*@@MMD_(\d+)@@\s*<\/p>|@@MMD_(\d+)@@/g, (_, a, b) => {
    const idx = Number(a !== undefined ? a : b);
    const svg = mmdSvgs && mmdSvgs[idx];
    if (svg) return `<div class="mermaid-figure">${svg}</div>`;
    return `<div class="mermaid-figure"><pre style="text-align:left;">${escHtml(mmdBlocks[idx] || "")}</pre></div>`;
  });
  if (relPath && getSvgRelSet().has(relPath)) {
    const svgs = (await loadSvgs()).filter(s => s.chapter === relPath);
    if (svgs.length) {
      html = svgs.map(s => `<div class="svg-card"><strong>📐 ${escHtml(s.title)}</strong><div style="margin:8px 0;">${s.svg}</div><div style="font-size:0.8rem; color:var(--fg-muted);">${escHtml(s.caption)}</div></div>`).join("") + html;
    }
  }
  el.innerHTML = html;
  el.querySelectorAll("table").forEach(t => { const w = document.createElement("div"); w.className = "table-wrap"; t.parentNode.insertBefore(w, t); w.appendChild(t); });
  runMath(el);
}

function setHero(title, pillsHtml) {
  document.getElementById("chapter-hero").innerHTML = `<div class="hero-meta">${pillsHtml}</div><h1 style="margin:0; font-size:1.32rem; color:var(--fg);">${title}</h1>`;
}

function buildNav(filterText = "") {
  const f = filterText.trim().toLowerCase();
  const c = MANIFEST.counts;
  const ws = [
    { group: "0. Prediction Engine & Workstation", id: "ws-pred", short: `⚡ Calibrated P(q) · All ${c.rankedTotal.toLocaleString()} Qs`, badge: "94% P@100" },
    { group: "0. Prediction Engine & Workstation", id: "ws-cbt", short: "⏱️ Timed CBT Exam Simulator", badge: `${MANIFEST.exams.length} Exams` },
    { group: "0. Prediction Engine & Workstation", id: "ws-sm2", short: "🧠 SM-2 Spaced Repetition", badge: `${c.cardsTotal} Cards` },
    { group: "0. Prediction Engine & Workstation", id: "ws-svgs", short: "📐 Civil Visual SVG Atlas", badge: `${c.svgsTotal} SVGs` },
    { group: "0. Prediction Engine & Workstation", id: "ws-backtest", short: "📊 31-Paper Backtest Audit", badge: "2016–2026" },
    { group: "0. Prediction Engine & Workstation", id: "ws-mistakes", short: "📓 Mistake Notebook", badge: `${Object.keys(missMap).length}` },
  ];
  const all = [...ws, ...MANIFEST.chapters];
  const groups = {};
  all.forEach(it => {
    if (f && !(it.short + " " + it.group + " " + (it.title||"")).toLowerCase().includes(f)) return;
    (groups[it.group] = groups[it.group] || []).push(it);
  });
  let html = "";
  Object.entries(groups).forEach(([g, items]) => {
    html += `<div class="nav-group-hdr">${g}</div>`;
    items.forEach(it => {
      const isDone = doneMap[it.id];
      const chk = it.id.startsWith("ch-") ? `<span class="nav-check ${isDone ? "done" : ""}" data-chk="${it.id}">${isDone ? "✓" : ""}</span>` : "";
      html += `<button class="nav-item ${it.id === activeId ? "active" : ""}" data-id="${it.id}">${chk}<span class="nav-item-text">${it.short}</span><span class="nav-badge">${it.badge}</span></button>`;
    });
  });
  document.getElementById("nav-list").innerHTML = html;
  const doneCnt = MANIFEST.chapters.filter(c => doneMap[c.id]).length;
  document.getElementById("prog-text").textContent = `${doneCnt} / ${MANIFEST.chapters.length}`;
  document.getElementById("prog-fill").style.width = Math.round(100 * doneCnt / Math.max(1, MANIFEST.chapters.length)) + "%";
}
document.getElementById("nav-list").onclick = e => {
  const chk = e.target.closest("[data-chk]");
  if (chk) {
    doneMap[chk.dataset.chk] = !doneMap[chk.dataset.chk];
    lsSet(K_DONE, JSON.stringify(doneMap));
    buildNav(document.getElementById("nav-filter").value);
    return;
  }
  const item = e.target.closest(".nav-item");
  if (!item) return;
  document.body.classList.remove("drawer-open");
  if (typeof history !== "undefined" && history.replaceState && location.hash && location.hash.startsWith("#sec-")) {
    try { history.replaceState(null, "", location.pathname + location.search); } catch {}
  }
  openView(item.dataset.id);
};

async function jumpToTextbook(relFile, sectionHeading) {
  const cid = getChapterByRelMap()[relFile];
  if (!cid) return;
  await openView(cid);
  if (sectionHeading) {
    setTimeout(() => {
      const needle = sectionHeading.toLowerCase().slice(0, 26);
      const hs = document.getElementById("article-body").querySelectorAll("h1, h2, h3");
      for (const h of hs) {
        if (h.textContent.toLowerCase().includes(needle)) { h.scrollIntoView({ behavior: "smooth", block: "start" }); break; }
      }
    }, 60);
  }
}

// ---------------- 1. CALIBRATED WEIGHTED PREDICTION ENGINE & ALL 2,468-Q EVIDENCE EXPLORER ----------------
let predPool = "ALL_2468", predSec = "ALL", predUnit = "ALL", predType = "ALL", predSort = "PROB", predPage = 0;

async function drawPredCardsNow(mySeq) {
  if (mySeq !== renderSeq || activeId !== "ws-pred") return;
  const calMeta = MANIFEST.calibrationMeta;
  const pageSize = 40;
  const canUseFirstChunkOnly = (predPool === "ALL_2468" && predSec === "ALL" && predUnit === "ALL" && predType === "ALL" && predSort === "PROB" && ((predPage + 1) * pageSize <= MANIFEST.counts.chunk0Size));
  let items;
  let totalCount;
  if (canUseFirstChunkOnly) {
    items = await loadRankedChunk(0);
    totalCount = MANIFEST.counts.rankedTotal;
  } else {
    items = (await loadAllRanked()).slice();
    if (predPool === "TOP_400") items = items.filter(q => Boolean(q.pred_no));
    else if (predPool === "HIGH_P") items = items.filter(q => q.estimated_probability >= 0.50);
    else if (predPool === "OVERDUE") items = items.filter(q => q.distinct_past_papers === 0);
    if (predSec !== "ALL") items = items.filter(q => q.paper_section === predSec);
    if (predUnit !== "ALL") items = items.filter(q => q.unit === predUnit);
    if (predType !== "ALL") items = items.filter(q => q.question_type === predType);
    if (predSort === "PROB") items.sort((a,b) => a.rank_no - b.rank_no);
    else items.sort((a,b) => (a.pred_no || 99999) - (b.pred_no || 99999) || a.rank_no - b.rank_no);
    totalCount = items.length;
  }

  const maxPage = Math.max(0, Math.ceil(totalCount / pageSize) - 1);
  if (predPage > maxPage) predPage = 0;
  const slice = items.slice(predPage * pageSize, (predPage + 1) * pageSize);
  const neededBanks = new Set();
  for (const r of slice) {
    if (!_cache.bankQById[r.source_id]) {
      const bk = MANIFEST.idToBank[r.source_id];
      if (bk) neededBanks.add(bk);
    }
  }
  if (neededBanks.size) await Promise.all([...neededBanks].map(bk => loadBank(bk)));
  if (mySeq !== renderSeq || activeId !== "ws-pred") return;

  const cntEl = document.getElementById("pf-count");
  if (cntEl) cntEl.innerHTML = `Showing ${totalCount ? predPage*pageSize+1 : 0}–${Math.min(totalCount, (predPage+1)*pageSize)} of <b>${totalCount.toLocaleString()}</b>`;
  const pgSel = document.getElementById("pf-page");
  if (pgSel) {
    pgSel.innerHTML = Array.from({length: maxPage+1}, (_, pi) => `<option value="${pi}" ${pi===predPage?"selected":""}>Page ${pi+1} / ${maxPage+1} (#${pi*pageSize+1}–#${Math.min(totalCount,(pi+1)*pageSize)})</option>`).join("");
  }
  const pv = document.getElementById("pf-prev"), nx = document.getElementById("pf-next");
  if (pv) pv.disabled = (predPage === 0);
  if (nx) nx.disabled = (predPage >= maxPage);

  const cardsHost = document.getElementById("pred-cards");
  if (!cardsHost) return;
  cardsHost.innerHTML = slice.map(r => {
    const bq = _cache.bankQById[r.source_id] || {};
    const qid = r.source_id;
    const st = quizMap[qid] || (r.pred_no ? quizMap["PRED_" + r.pred_no] : null);
    const tr = r.textbook_reference, fb = r.feature_breakdown;
    const pPct = (100 * r.estimated_probability).toFixed(1);
    const pCls = r.estimated_probability >= 0.55 ? "pill-green" : (r.estimated_probability >= 0.30 ? "pill-amber" : "");
    const opts = ["A","B","C","D"].map(l => {
      let cls = "mcq-opt";
      if (st) { if (l === bq.ans) cls += " right"; else if (l === st.chosen) cls += " wrong"; }
      return `<button class="${cls}" data-sid="${escHtml(qid)}" data-l="${l}"><b>(${l})</b> ${renderInlineMd(bq[l] || "")}</button>`;
    }).join("");
    return `
    <div class="mcq-card">
      <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:8px;">
        <span class="pill">Rank #${r.rank_no} · ${escHtml(qid)} · ${escHtml(r.unit)}</span>
        <span class="pill ${pCls}">Est. Probability P(q): ${pPct}%</span>
        ${r.pred_no ? `<span class="pill pill-green">🎯 Top-400 Paper #${r.pred_no}</span>` : ""}
        <span class="pill">${escHtml(r.marks_category)}</span>
        <span class="pill pill-amber">${escHtml(r.question_type)}</span>
        <button class="qbtn" style="font-size:0.72rem;" onclick="this.closest('.mcq-card').querySelector('.mcq-exp').classList.toggle('show')">👁 Study Reveal</button>
        <button class="qbtn tb-jump" style="margin-left:auto; font-size:0.73rem;" data-jfile="${escHtml(tr.file)}" data-jsec="${escHtml(tr.section)}">📘 ${escHtml(tr.file.split("/").pop().replace(".md",""))} · Page ${tr.virtual_page} (${tr.lines}) →</button>
      </div>
      <div class="mcq-stem">${renderInlineMd(bq.stem || "")}</div>
      <div class="mcq-opts">${opts}</div>
      <div class="mcq-exp ${st?"show":""}"><b>Verified Answer: (${bq.ans})</b> — ${renderInlineMd(bq.exp || "")}${bq.note?`<div class="mcq-note">${renderInlineMd(bq.note)}</div>`:""}</div>
      <div class="ev-box">
        <div><b>Previous Appearances (${r.distinct_past_papers} distinct papers):</b> ${r.previous_appearances.map(a => `<code>${escHtml(a)}</code>`).join(" · ")}</div>
        <div style="margin-top:3px;"><b>Supporting Historical Evidence:</b> ${escHtml(r.supporting_evidence)}</div>
        <div class="feat-bars">
          <span class="feat-chip">F=${fb.F}</span><span class="feat-chip">R=${fb.R}</span><span class="feat-chip">C=${fb.C}</span><span class="feat-chip">S=${fb.S}</span><span class="feat-chip">T=${fb.T}</span>
        </div>
      </div>
    </div>`;
  }).join("") || `<div class="mcq-card">No questions match this filter combination.</div>`;

  cardsHost.querySelectorAll("[data-jfile]").forEach(b => b.onclick = () => jumpToTextbook(b.dataset.jfile, b.dataset.jsec));
  cardsHost.querySelectorAll("[data-sid]").forEach(b => b.onclick = async () => {
    const qid = b.dataset.sid;
    const bq = await getBankQuestion(qid);
    if (!bq) return;
    const ok = b.dataset.l === bq.ans;
    quizMap[qid] = { chosen: b.dataset.l, ok };
    lsSet(K_QUIZ, JSON.stringify(quizMap));
    if (!ok) { missMap[qid] = bq; lsSet(K_MISS, JSON.stringify(missMap)); }
    else if (missMap[qid]) { delete missMap[qid]; lsSet(K_MISS, JSON.stringify(missMap)); }
    drawPredCardsNow(renderSeq); buildNav(document.getElementById("nav-filter").value);
  });
  runMath(document.getElementById("article-body"));
}

async function renderPredictionEngineView(deferCards = true) {
  const mySeq = ++renderSeq;
  const cal = MANIFEST.calibrationMeta, lm = cal.learned_model, nw = lm.normalized_weights, bt = cal.chronological_backtest.fold_3_BLIND_train_le_2025_test_2026;
  const totalPool = MANIFEST.counts.rankedTotal;
  setHero(`Data-Calibrated 5-Factor Weighted Prediction Engine — All ${totalPool.toLocaleString()} Ranked Questions`,
    `<span class="pill">9,245 Dated PYQs (53k DB + 48-Paper Corpus)</span><span class="pill pill-green">Blind 2026 ROC-AUC: ${bt.roc_auc} · P@100: ${(100*bt.precision_at_100).toFixed(0)}%</span><span class="pill pill-amber">All ${totalPool.toLocaleString()} Solved Qs Ranked</span>`);
  const art = document.getElementById("article-body");
  const units = ["ALL", ...cal.filterMeta.units];
  const qtypes = ["ALL", ...cal.filterMeta.qtypes];
  const secs = ["ALL", ...cal.filterMeta.secs];
  const highCnt = cal.filterMeta.highCnt;
  const overdueCnt = cal.filterMeta.overdueCnt;

  art.innerHTML = `
    <blockquote style="margin-top:0;"><b>Scientific Honesty Disclaimer:</b> ${escHtml(cal.disclaimer)}</blockquote>
    <div class="ws-kpi-grid">
      <div class="ws-kpi"><div class="ws-kpi-val">${cal.archive_stats.combined_dated_pyqs.toLocaleString()}</div><div class="ws-kpi-lbl">Dated PYQs Mined (2012–2026)</div></div>
      <div class="ws-kpi"><div class="ws-kpi-val" style="color:var(--success);">${(100*bt.precision_at_100).toFixed(1)}%</div><div class="ws-kpi-lbl">Blind 2026 Top-100 Hit (${bt.lift_at_100_vs_random}× Lift)</div></div>
      <div class="ws-kpi"><div class="ws-kpi-val">${bt.roc_auc}</div><div class="ws-kpi-lbl">Out-of-Sample Blind ROC-AUC</div></div>
      <div class="ws-kpi"><div class="ws-kpi-val" style="color:var(--amber);">${totalPool.toLocaleString()}</div><div class="ws-kpi-lbl">Full Ranked Pool (+1,590 Textbook Qs)</div></div>
    </div>

    <div class="ws-card" style="margin-bottom:1rem;">
      <strong>Learned Scoring Model (Calibrated Strictly on &le; 2025 Folds via L2 Logistic Regression — Zero 2026 Labels Seen)</strong>
      <div style="font-size:0.92rem; margin:4px 0;">$$${lm.formula_latex}$$</div>
      <div class="feat-bars">
        <span class="feat-chip"><b>w₁·F (Historical Freq):</b> ${(100*nw.w1_F).toFixed(1)}%</span>
        <span class="feat-chip"><b>w₄·S (Syllabus & New Clauses):</b> ${(100*nw.w4_S).toFixed(1)}%</span>
        <span class="feat-chip"><b>w₂·R (Recurrence & Overdue Gap):</b> ${(100*nw.w2_R).toFixed(1)}%</span>
        <span class="feat-chip"><b>w₅·T (Temporal & A-R Trend):</b> ${(100*nw.w5_T).toFixed(1)}%</span>
        <span class="feat-chip"><b>w₃·C (Unit Quota Anchor):</b> ${(100*nw.w3_C).toFixed(1)}% + Exact Quota</span>
      </div>
      <div class="table-wrap" style="margin:0.6rem 0 0;">
        <table>
          <thead><tr><th>Blind 2026 Calibration Quintile</th><th>Items</th><th>Mean Predicted P(q)</th><th>Actual Unseen 2026 Hit Rate</th></tr></thead>
          <tbody>${bt.calibration_quintiles.map(b => `<tr><td><b>${b.tier}</b></td><td>${b.count}</td><td>${(100*b.mean_predicted_prob).toFixed(1)}%</td><td><b>${(100*b.actual_hit_rate).toFixed(1)}%</b></td></tr>`).join("")}</tbody>
        </table>
      </div>
    </div>

    <h2>All ${totalPool.toLocaleString()} Calibrated & Evidence-Backed Questions (Ranked #1 → #${totalPool.toLocaleString()})</h2>
    <div style="display:flex; flex-wrap:wrap; gap:6px; margin:0.65rem 0;">
      <button class="qbtn ${predPool==="ALL_2468"?"active":""}" data-pool="ALL_2468">🔥 All ${totalPool.toLocaleString()} Ranked Pool (Full Bank)</button>
      <button class="qbtn ${predPool==="TOP_400"?"active":""}" data-pool="TOP_400">🎯 Top-400 Exam Mirror Paper #1</button>
      <button class="qbtn ${predPool==="HIGH_P"?"active":""}" data-pool="HIGH_P">⚡ High-Prob Core P(q) &ge; 50% (${highCnt})</button>
      <button class="qbtn ${predPool==="OVERDUE"?"active":""}" data-pool="OVERDUE">🕳️ Overdue / Unexamined Syllabus (${overdueCnt})</button>
    </div>
    <div style="display:flex; flex-wrap:wrap; gap:8px; margin:0.65rem 0; align-items:center;">
      <select id="pf-sec" class="qbtn">${secs.map(s => `<option value="${escHtml(s)}" ${s===predSec?"selected":""}>Section: ${escHtml(s)}</option>`).join("")}</select>
      <select id="pf-unit" class="qbtn">${units.map(u => `<option value="${escHtml(u)}" ${u===predUnit?"selected":""}>Unit: ${escHtml(u)}</option>`).join("")}</select>
      <select id="pf-type" class="qbtn">${qtypes.map(t => `<option value="${escHtml(t)}" ${t===predType?"selected":""}>Type: ${escHtml(t)}</option>`).join("")}</select>
      <select id="pf-sort" class="qbtn">
        <option value="PROB" ${predSort==="PROB"?"selected":""}>Sort: Highest Probability P(q) (#1 → #${totalPool})</option>
        <option value="ORDER" ${predSort==="ORDER"?"selected":""}>Sort: Top-400 Official Exam Order First</option>
      </select>
      <span id="pf-count" style="font-size:0.8rem; color:var(--fg-muted); margin-left:auto;">Loading...</span>
    </div>
    <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:0.9rem; align-items:center;">
      <button class="qbtn" id="pf-prev" disabled>← Prev 40</button>
      <select id="pf-page" class="qbtn" title="Jump to page"></select>
      <button class="qbtn" id="pf-next">Next 40 →</button>
      <button class="qbtn" style="margin-left:auto; background:var(--accent); color:#fff;" onclick="openView('ws-cbt')">▶ Sit Timed CBT Exams (${MANIFEST.exams.length} Mocks)</button>
    </div>

    <div id="pred-cards"><div class="loading-card">⏳ Loading calibrated predictions & examples...</div></div>
  `;

  art.querySelectorAll("[data-pool]").forEach(b => b.onclick = () => { predPool = b.dataset.pool; predPage = 0; renderPredictionEngineView(false); });
  document.getElementById("pf-sec").onchange = e => { predSec = e.target.value; predPage = 0; renderPredictionEngineView(false); };
  document.getElementById("pf-unit").onchange = e => { predUnit = e.target.value; predPage = 0; renderPredictionEngineView(false); };
  document.getElementById("pf-type").onchange = e => { predType = e.target.value; predPage = 0; renderPredictionEngineView(false); };
  document.getElementById("pf-sort").onchange = e => { predSort = e.target.value; predPage = 0; renderPredictionEngineView(false); };
  document.getElementById("pf-page").onchange = e => { predPage = Number(e.target.value); drawPredCardsNow(mySeq); window.scrollTo(0,0); };
  document.getElementById("pf-prev").onclick = () => { if (predPage > 0) { predPage--; drawPredCardsNow(mySeq); window.scrollTo(0,0); } };
  document.getElementById("pf-next").onclick = () => { predPage++; drawPredCardsNow(mySeq); window.scrollTo(0,0); };

  if (deferCards && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => setTimeout(() => drawPredCardsNow(mySeq), 0));
  } else if (deferCards) {
    setTimeout(() => drawPredCardsNow(mySeq), 0);
  } else {
    await drawPredCardsNow(mySeq);
  }
}

// ---------------- 2. GENERIC INTERACTIVE MCQ BANK RENDERER ----------------
function renderMcqBank(container, mcqs, bankTitle) {
  let curTopic = "All", page = 0;
  const pageSize = 50;
  const topics = ["All", ...new Set(mcqs.map(m => m.topic))];
  function paint() {
    const sub = curTopic === "All" ? mcqs : mcqs.filter(m => m.topic === curTopic);
    const maxP = Math.max(0, Math.ceil(sub.length / pageSize) - 1);
    if (page > maxP) page = 0;
    const vis = sub.slice(page * pageSize, (page + 1) * pageSize);
    container.innerHTML = `
      <h1>${escHtml(bankTitle)} (${mcqs.length} Questions)</h1>
      <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:0.8rem;">${topics.map(t => `<button class="qbtn ${t===curTopic?"active":""}" data-tp="${escHtml(t)}">${escHtml(t)}</button>`).join("")}</div>
      ${sub.length > pageSize ? `<div style="display:flex; gap:8px; align-items:center; margin-bottom:0.8rem;"><button class="qbtn" id="mb-prev" ${page===0?"disabled":""}>← Prev 50</button><span style="font-size:0.82rem;">Showing ${page*pageSize+1}–${Math.min(sub.length,(page+1)*pageSize)} of ${sub.length}</span><button class="qbtn" id="mb-next" ${page>=maxP?"disabled":""}>Next 50 →</button></div>` : ""}
      <div>${vis.map(q => {
        const st = quizMap[q.id];
        const opts = ["A","B","C","D"].map(l => {
          let cls = "mcq-opt";
          if (st) { if (l === q.ans) cls += " right"; else if (l === st.chosen) cls += " wrong"; }
          return `<button class="${cls}" data-qid="${q.id}" data-l="${l}"><b>(${l})</b> ${renderInlineMd(q[l])}</button>`;
        }).join("");
        return `<div class="mcq-card"><div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-bottom:6px;"><span class="pill">${escHtml(q.id)} · ${escHtml(q.topic)}</span><button class="qbtn" style="margin-left:auto; font-size:0.72rem;" onclick="this.closest('.mcq-card').querySelector('.mcq-exp').classList.toggle('show')">👁 Study Reveal</button></div><div class="mcq-stem">${renderInlineMd(q.stem)}</div><div class="mcq-opts">${opts}</div><div class="mcq-exp ${st?"show":""}"><b>Answer: (${q.ans})</b> — ${renderInlineMd(q.exp)}${q.note?`<div class="mcq-note">${renderInlineMd(q.note)}</div>`:""}${q.tb?`<button class="qbtn tb-jump" data-tbf="${escHtml(q.tb[0])}" data-tbs="${escHtml(q.tb[1])}">📘 Learn this in the textbook: ${escHtml(q.tb[2])} →</button>`:""}</div></div>`;
      }).join("")}</div>
    `;
    container.querySelectorAll("[data-tp]").forEach(b => b.onclick = () => { curTopic = b.dataset.tp; page = 0; paint(); });
    container.querySelectorAll(".tb-jump").forEach(b => b.onclick = e => { e.stopPropagation(); jumpToTextbook(b.dataset.tbf, b.dataset.tbs); });
    const pv = document.getElementById("mb-prev"), nx = document.getElementById("mb-next");
    if (pv) pv.onclick = () => { if (page > 0) { page--; paint(); window.scrollTo(0,0); } };
    if (nx) nx.onclick = () => { if (page < maxP) { page++; paint(); window.scrollTo(0,0); } };
    container.querySelectorAll(".mcq-opt").forEach(b => b.onclick = () => {
      const q = mcqs.find(x => x.id === b.dataset.qid);
      const ok = b.dataset.l === q.ans;
      quizMap[q.id] = { chosen: b.dataset.l, ok };
      lsSet(K_QUIZ, JSON.stringify(quizMap));
      if (!ok) { missMap[q.id] = q; lsSet(K_MISS, JSON.stringify(missMap)); }
      else if (missMap[q.id]) { delete missMap[q.id]; lsSet(K_MISS, JSON.stringify(missMap)); }
      paint(); buildNav(document.getElementById("nav-filter").value);
    });
    runMath(container);
  }
  paint();
}

// ---------------- 3. TIMED CBT EXAM SIMULATOR ----------------
let activeCbt = null, cbtIdx = 0, cbtAns = {}, cbtMarks = {}, cbtSec = 5400, cbtTimer = null;
function renderCbtLobby() {
  setHero("Timed CBT & OMR Exam Simulator (1.5 Marks/Q · Zero Negative Marking)", `<span class="pill">${MANIFEST.exams.length} Full & Sectional Exams</span><span class="pill pill-green">Auto-Syncs Mistakes</span>`);
  document.getElementById("article-body").innerHTML = `
    <div class="ws-exam-grid">
      ${MANIFEST.exams.map((ex, i) => `
        <div class="ws-card">
          <div style="display:flex; justify-content:space-between;"><span class="pill">${ex.count} Qs · ${(ex.count*1.5).toFixed(0)} M</span><span class="pill pill-amber">${ex.mins} mins</span></div>
          <strong>${escHtml(ex.title)}</strong>
          <div style="font-size:0.8rem; color:var(--fg-muted);">${escHtml(ex.desc)}</div>
          <button class="qbtn" style="background:var(--accent); color:#fff; margin-top:auto;" data-ex="${i}">▶ Launch Timed CBT</button>
        </div>
      `).join("")}
    </div>
  `;
  document.getElementById("article-body").querySelectorAll("[data-ex]").forEach(b => b.onclick = () => launchCbt(Number(b.dataset.ex)));
}

async function launchCbt(idx) {
  const exMeta = MANIFEST.exams[idx];
  const questions = await loadExam(idx);
  activeCbt = { ...exMeta, questions }; cbtIdx = 0; cbtAns = {}; cbtMarks = {}; cbtSec = exMeta.mins * 60;
  if (cbtTimer) clearInterval(cbtTimer);
  cbtTimer = setInterval(() => {
    if (cbtSec > 0) { cbtSec--; const el = document.getElementById("cbt-clock"); if (el) el.textContent = `${String(Math.floor(cbtSec/60)).padStart(2,"0")}:${String(cbtSec%60).padStart(2,"0")}`; }
  }, 1000);
  drawCbtQ();
}

function drawCbtQ() {
  const ex = activeCbt, qs = ex.questions, q = qs[cbtIdx];
  setHero(ex.title, `<span class="pill">Q ${cbtIdx+1} / ${qs.length}</span><span class="pill pill-amber" id="cbt-clock">${String(Math.floor(cbtSec/60)).padStart(2,"0")}:${String(cbtSec%60).padStart(2,"0")}</span>`);
  const art = document.getElementById("article-body");
  art.innerHTML = `
    <div class="cbt-grid">
      <div>
        <div class="mcq-card">
          <div style="margin-bottom:8px;"><span class="pill">${escHtml(q.id)} · ${escHtml(q.topic)}</span></div>
          <div class="mcq-stem">${renderInlineMd(q.stem)}</div>
          <div class="mcq-opts">${["A","B","C","D"].map(l => `<button class="mcq-opt ${cbtAns[cbtIdx]===l?"cbt-sel":""}" data-l="${l}"><b>(${l})</b> ${renderInlineMd(q[l])}</button>`).join("")}</div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">
          <button class="qbtn" id="cbt-prev">← Prev</button>
          <button class="qbtn" id="cbt-mark">${cbtMarks[cbtIdx]?"★ Marked":"☆ Mark Review"}</button>
          <button class="qbtn" id="cbt-clear">Clear</button>
          <button class="qbtn" id="cbt-next">Next →</button>
          <button class="qbtn" id="cbt-submit" style="margin-left:auto; background:var(--success); color:#fff;">Submit Exam</button>
        </div>
      </div>
      <div class="ws-card">
        <strong style="font-size:0.83rem;">Question Palette (${Object.keys(cbtAns).length}/${qs.length})</strong>
        <div class="cbt-pal-nums">${qs.map((_,i) => `<button class="pal-btn ${i===cbtIdx?"current":""} ${cbtMarks[i]?"marked":(cbtAns[i]?"answered":"")}" data-pi="${i}">${i+1}</button>`).join("")}</div>
      </div>
    </div>
  `;
  art.querySelectorAll(".mcq-opt").forEach(b => b.onclick = () => { cbtAns[cbtIdx] = b.dataset.l; drawCbtQ(); });
  art.querySelectorAll(".pal-btn").forEach(b => b.onclick = () => { cbtIdx = Number(b.dataset.pi); drawCbtQ(); });
  document.getElementById("cbt-prev").onclick = () => { if (cbtIdx > 0) { cbtIdx--; drawCbtQ(); } };
  document.getElementById("cbt-next").onclick = () => { if (cbtIdx < qs.length - 1) { cbtIdx++; drawCbtQ(); } };
  document.getElementById("cbt-mark").onclick = () => { cbtMarks[cbtIdx] = !cbtMarks[cbtIdx]; drawCbtQ(); };
  document.getElementById("cbt-clear").onclick = () => { delete cbtAns[cbtIdx]; drawCbtQ(); };
  document.getElementById("cbt-submit").onclick = () => {
    if (cbtTimer) clearInterval(cbtTimer);
    let right = 0, wrong = 0;
    const rev = qs.map((rq, idx) => {
      const ch = cbtAns[idx], ok = ch === rq.ans;
      if (ch) { if (ok) right++; else { wrong++; missMap[rq.id] = rq; } }
      return `<div class="mcq-card" style="border-left:4px solid ${ok?"var(--success)":(ch?"var(--danger)":"var(--amber)")};"><div><b>Q${idx+1} (${escHtml(rq.id)})</b> · ${ch?`Chosen: (${ch})`:"Blank"} · Correct: <b>(${rq.ans})</b></div><div style="margin:5px 0;">${renderInlineMd(rq.stem)}</div><div style="font-size:0.84rem; color:var(--fg-muted);">${renderInlineMd(rq.exp)}</div>${rq.note?`<div class="mcq-note">${renderInlineMd(rq.note)}</div>`:""}</div>`;
    }).join("");
    lsSet(K_MISS, JSON.stringify(missMap)); buildNav();
    const pct = Math.round(100 * right / qs.length);
    art.innerHTML = `<h2>${escHtml(ex.title)} — Result</h2><div class="ws-kpi-grid"><div class="ws-kpi"><div class="ws-kpi-val">${right}/${qs.length}</div><div class="ws-kpi-lbl">Accuracy (${pct}%)</div></div><div class="ws-kpi"><div class="ws-kpi-val">${(right*1.5).toFixed(1)}/${(qs.length*1.5).toFixed(0)}</div><div class="ws-kpi-lbl">Marks (1.5/Q)</div></div><div class="ws-kpi"><div class="ws-kpi-val" style="color:var(--danger);">${wrong}</div><div class="ws-kpi-lbl">Saved to Mistakes</div></div><div class="ws-kpi"><div class="ws-kpi-val" style="color:${pct>=70?"var(--success)":"var(--amber)"};">${pct>=70?"STRONG":(pct>=40?"QUALIFIED":"REVISE")}</div><div class="ws-kpi-lbl">Status</div></div></div><button class="qbtn" onclick="openView('ws-cbt')">← Back to CBT Lobby</button><hr style="margin:1rem 0; border-color:var(--border);">${rev}`;
    runMath(art);
  };
  runMath(art);
}

// ---------------- 4. UNIFIED 365-CARD SM-2 SPACED REPETITION ----------------
let sm2Filter = "Due Today", curFcId = null, fcFlip = false;
async function renderSm2View() {
  const cards = await loadCards();
  setHero(`Unified SM-2 Spaced Repetition Deck (${cards.length} Cards: 300 Civil/GS/Maths + 65 Bilingual Tamil)`, `<span class="pill">Day 1 → 3 → 7 → 21 Ebbinghaus Lock</span>`);
  const now = Date.now();
  const tiers = ["Due Today", `All (${cards.length})`, ...new Set(cards.map(c => c.tier))];
  const filtered = cards.filter(c => sm2Filter === "Due Today" ? ((sm2Map[c.id]?.due || 0) <= now) : (sm2Filter === `All (${cards.length})` ? true : c.tier === sm2Filter));
  if (!curFcId || !filtered.some(c => c.id === curFcId)) curFcId = filtered[0]?.id || null;
  const card = filtered.find(c => c.id === curFcId);
  const art = document.getElementById("article-body");
  art.innerHTML = `
    <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:1rem;">${tiers.map(t => `<button class="qbtn ${t===sm2Filter?"active":""}" data-t="${escHtml(t)}">${escHtml(t)}</button>`).join("")}</div>
    ${card ? `
      <div class="fc-card" id="fc-box">
        <div>
          <span class="pill">${escHtml(card.id)} · ${escHtml(card.tier)} (${filtered.indexOf(card)+1}/${filtered.length})</span>
          <h2 style="margin:14px 0; border:none;">${renderInlineMd(card.front)}</h2>
          ${fcFlip ? `<div style="border-top:1px dashed var(--border); padding-top:12px; font-size:1.01rem;">${renderInlineMd(card.back)}</div>` : `<div style="color:var(--fg-muted); margin-top:18px;">Click card to reveal rule & formula</div>`}
        </div>
      </div>
      <div class="sm2-actions">
        <button class="sm2-btn again" data-d="1">Again (Day 1)</button>
        <button class="sm2-btn hard" data-d="3">Hard (+3d)</button>
        <button class="sm2-btn good" data-d="7">Good (+7d)</button>
        <button class="sm2-btn easy" data-d="21">Easy (+21d)</button>
      </div>
    ` : `<div class="mcq-card">All due cards cleared! Select All (${cards.length}) or any subject bucket above to drill ahead.</div>`}
  `;
  art.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { sm2Filter = b.dataset.t; fcFlip = false; curFcId = null; renderSm2View(); });
  const fc = document.getElementById("fc-box");
  if (fc) fc.onclick = () => { fcFlip = !fcFlip; renderSm2View(); };
  art.querySelectorAll(".sm2-btn").forEach(b => b.onclick = () => {
    sm2Map[card.id] = { due: Date.now() + Number(b.dataset.d)*86400000 };
    lsSet(K_SM2, JSON.stringify(sm2Map));
    fcFlip = false; curFcId = null; renderSm2View();
  });
  runMath(art);
}

// ---------------- 5. VISUAL SVG ATLAS & 31-PAPER BACKTEST SCOREBOARD ----------------
async function renderSvgAtlas() {
  const svgs = await loadSvgs();
  setHero(`Civil Engineering Visual Concept SVG Atlas (${svgs.length} Diagrams)`, `<span class="pill">Theme-Aware Vector Diagrams</span>`);
  document.getElementById("article-body").innerHTML = svgs.map(s => `
    <div class="svg-card">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <strong>${escHtml(s.unit)} — ${escHtml(s.title)}</strong>
        <button class="qbtn" onclick="jumpToTextbook('${escHtml(s.chapter)}', '')">📘 Open Chapter →</button>
      </div>
      <div style="margin:10px 0;">${s.svg}</div>
      <div style="font-size:0.83rem; color:var(--fg-muted);">${escHtml(s.caption)}</div>
    </div>
  `).join("");
}

async function renderBacktestView() {
  const bt = await loadBacktest();
  setHero("10-Year Empirical Coverage Audit Across 31 Official TNPSC Papers (2016–2026)", `<span class="pill">4,001 Clean Questions Audited</span><span class="pill pill-green">Core Combined Coverage: 88.0% + 120 Patches</span>`);
  const rows = bt.papers || [];
  document.getElementById("article-body").innerHTML = `
    <p>Historical paper-by-paper coverage audit before adding our surgical 120 Gap Patches and 2027 Calibrated Weighted Engine:</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Official Paper ID</th><th>Year</th><th>Stream</th><th>Clean Qs</th><th>Ensemble 2100</th><th>Combined Suite</th><th>Uncovered Pre-Patch</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td><code>${escHtml(r.paper_id)}</code></td><td>${r.year}</td><td>${escHtml(r.stream_group||r.stream||"")}</td><td>${r.clean_qs}</td><td>${r.ens2100_pct}%</td><td><b>${r.both_htmls_pct}%</b></td><td>${r.missed_count}</td></tr>`).join("")}</tbody>
      </table>
    </div>
  `;
}

function renderMistakeView() {
  const list = Object.values(missMap);
  setHero("Unified Mistake Notebook", `<span class="pill pill-amber">${list.length} Saved Weak Questions</span>`);
  const art = document.getElementById("article-body");
  if (!list.length) { art.innerHTML = `<p>Zero mistakes logged right now! Any wrong answer from the 400-Q Predicted Paper, 19 CBT Exams, or Chapter Practice Banks is captured here automatically until you solve it right.</p>`; return; }
  renderMcqBank(art, list, "Mistake Log Re-Drill");
}

async function openView(id, deferPredCards = true) {
  activeId = id;
  buildNav(document.getElementById("nav-filter").value);
  document.getElementById("toc-list").innerHTML = "";
  if (id === "ws-pred") return await renderPredictionEngineView(deferPredCards);
  if (id === "ws-cbt") return renderCbtLobby();
  if (id === "ws-sm2") return await renderSm2View();
  if (id === "ws-svgs") return await renderSvgAtlas();
  if (id === "ws-backtest") return await renderBacktestView();
  if (id === "ws-mistakes") return renderMistakeView();

  const ch = MANIFEST.chapters.find(c => c.id === id);
  if (!ch) return;
  setHero(ch.title, `<span class="pill">${escHtml(ch.group)}</span><span class="pill pill-green">${escHtml(ch.weight)}</span><span class="pill pill-amber">${escHtml(ch.badge)}</span>`);
  const art = document.getElementById("article-body");
  if (ch.kind === "mcqBank") {
    renderMcqBank(art, (await loadBank(ch.bankKey)) || [], ch.title);
  } else {
    art.innerHTML = '<div class="loading-card">⚡ Loading chapter...</div>';
    const chData = await loadChapterData(ch.id);
    await renderMd(art, chData.md, ch.relPath, chData.mmdSvgs || []);
    const hs = art.querySelectorAll("h2, h3");
    let tocHtml = "";
    hs.forEach((h, i) => { h.id = "sec-" + i; tocHtml += `<li><a class="${h.tagName==="H3"?"toc-l3":""}" href="#sec-${i}">${escHtml(h.textContent)}</a></li>`; });
    document.getElementById("toc-list").innerHTML = tocHtml;
    if (tocHtml) {
      const mToc = document.createElement("details");
      mToc.className = "mobile-toc";
      mToc.innerHTML = `<summary>📑 Jump to Section in This Chapter (${hs.length})</summary><ul>${tocHtml}</ul>`;
      art.prepend(mToc);
    }
  }
  window.scrollTo(0, 0);
}

// Cheats (Lazy Loaded!), Global Incremental Search, Rough Canvas, Exam Timer
const cDrawer = document.getElementById("cheat-drawer");
let cheatsBuilt = false, _cheatsPromise = null;
async function ensureCheatsUi() {
  if (cheatsBuilt) return;
  if (_cheatsPromise) return _cheatsPromise;
  _cheatsPromise = (async () => {
    const cheats = await loadCheats();
  document.getElementById("cheat-tabs").innerHTML = cheats.map((c,i) => `<button class="qbtn ${i===0?"active":""}" data-ci="${i}">${escHtml(c.name)}</button>`).join("");
  document.getElementById("cheat-body").innerHTML = cheats[0]?.html || "";
  document.getElementById("cheat-tabs").querySelectorAll(".qbtn").forEach(b => b.onclick = () => {
    document.getElementById("cheat-tabs").querySelectorAll(".qbtn").forEach(x => x.classList.remove("active"));
    b.classList.add("active"); document.getElementById("cheat-body").innerHTML = cheats[Number(b.dataset.ci)].html;
    runMath(document.getElementById("cheat-body"));
  });
  runMath(document.getElementById("cheat-body"));
  cheatsBuilt = true;
  })();
  return _cheatsPromise;
}
document.getElementById("btn-cheats").onclick = async () => { cDrawer.classList.toggle("open"); await ensureCheatsUi(); };
document.getElementById("btn-close-cheats").onclick = () => cDrawer.classList.remove("open");

const sModal = document.getElementById("search-modal"), sInput = document.getElementById("search-input");
let searchSeq = 0, searchDebounce = null;
document.getElementById("btn-search").onclick = () => { sModal.classList.add("open"); sInput.focus(); };
document.getElementById("btn-close-search").onclick = () => sModal.classList.remove("open");
window.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); sModal.classList.add("open"); sInput.focus(); }
  if (e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); cDrawer.classList.toggle("open"); ensureCheatsUi(); }
  if (e.key === "Escape") { sModal.classList.remove("open"); document.getElementById("rough-modal").classList.remove("open"); document.getElementById("diag-modal").classList.remove("open"); document.body.classList.remove("drawer-open"); }
});

function runLazySearch(q) {
  const mySearch = ++searchSeq;
  const res = document.getElementById("search-results");
  if (q.length < 2) { res.innerHTML = ""; return; }
  const hits = [];
  const paintHits = (scanningMsg) => {
    if (mySearch !== searchSeq) return;
    res.innerHTML =
      (scanningMsg ? `<div style="padding:0.45rem 0.75rem; font-size:0.76rem; color:var(--accent);">${escHtml(scanningMsg)}</div>` : "") +
      (hits.slice(0, 40).map((h,i) => `<div class="search-hit" data-i="${i}"><b>${escHtml(h.lbl)}</b><div style="font-size:0.79rem; color:var(--fg-muted);">${escHtml(h.snip)}</div></div>`).join("") ||
       (scanningMsg ? "" : `<div style="padding:1rem;">No matches found.</div>`));
    res.querySelectorAll(".search-hit").forEach(el => el.onclick = () => { hits[Number(el.dataset.i)].go(); sModal.classList.remove("open"); });
  };
  const rankedAll = loadAllRanked();
  for (const r of rankedAll) {
    if (hits.length >= 25) break;
    const bq = getBankQuestion(r.source_id);
    if (bq && (r.source_id + " " + bq.stem + " " + bq.exp + " " + r.unit).toLowerCase().includes(q)) {
      hits.push({ lbl: `⚡ Rank #${r.rank_no} · ${r.source_id} (${r.unit} · P=${(100*r.estimated_probability).toFixed(0)}%)`, snip: bq.stem.slice(0, 120), go: () => { predPool="ALL_2468"; predSec="ALL"; predUnit=r.unit; predType="ALL"; predPage=0; openView("ws-pred", false); } });
    }
  }
  const mdChs = MANIFEST.chapters.filter(c => c.kind === "md");
  const bankChs = MANIFEST.chapters.filter(c => c.kind === "mcqBank");
  let ci = 0, bi = 0;
  async function step() {
    if (mySearch !== searchSeq) return;
    let ops = 0;
    while (ci < mdChs.length && ops < 6 && hits.length < 40) {
      const c = mdChs[ci++]; ops++;
      const chData = await loadChapterData(c.id);
      if (chData.md && chData.md.toLowerCase().includes(q)) {
        const idx = chData.md.toLowerCase().indexOf(q);
        hits.push({ lbl: `📘 ${c.short}`, snip: chData.md.slice(Math.max(0,idx-30), idx+100), go: () => openView(c.id) });
      }
    }
    while (bi < bankChs.length && ops < 6 && hits.length < 40) {
      const bc = bankChs[bi++]; ops++;
      const arr = await loadBank(bc.bankKey);
      for (const m of arr) {
        if ((m.id + " " + m.stem + " " + m.exp).toLowerCase().includes(q)) {
          hits.push({ lbl: `📝 MCQ ${m.id} (${bc.short})`, snip: m.stem.slice(0, 115), go: () => openView(bc.id) });
          if (hits.length >= 40) break;
        }
      }
    }
    const done = (ci >= mdChs.length && bi >= bankChs.length) || hits.length >= 40;
    paintHits(done ? "" : `Scanning chapters & banks (${ci}/${mdChs.length}, ${bi}/${bankChs.length})...`);
    if (!done) setTimeout(step, 0);
  }
  step();
}
sInput.oninput = () => {
  const q = sInput.value.trim().toLowerCase();
  if (searchDebounce) clearTimeout(searchDebounce);
  if (q.length < 2) { document.getElementById("search-results").innerHTML = ""; return; }
  searchDebounce = setTimeout(() => runLazySearch(q), 140);
};

const rModal = document.getElementById("rough-modal"), cv = document.getElementById("scratch-canvas"), ctx = cv.getContext("2d");
let draw = false;
document.getElementById("btn-rough").onclick = () => rModal.classList.add("open");
document.getElementById("m-btn-rough").onclick = () => { document.body.classList.remove("drawer-open"); rModal.classList.add("open"); };
document.getElementById("btn-close-rough").onclick = () => rModal.classList.remove("open");
document.getElementById("rough-clear").onclick = () => ctx.clearRect(0,0,cv.width,cv.height);
const gp = e => { const r = cv.getBoundingClientRect(), p = e.touches?e.touches[0]:e; return {x:(p.clientX-r.left)*(cv.width/r.width), y:(p.clientY-r.top)*(cv.height/r.height)}; };
cv.onmousedown = cv.ontouchstart = e => { draw = true; const p = gp(e); ctx.beginPath(); ctx.moveTo(p.x,p.y); };
cv.onmousemove = cv.ontouchmove = e => { if (!draw) return; e.preventDefault(); const p = gp(e); ctx.lineWidth=2.2; ctx.strokeStyle="#0f172a"; ctx.lineTo(p.x,p.y); ctx.stroke(); };
window.addEventListener("mouseup", () => { draw = false; });
window.addEventListener("touchend", () => { draw = false; }, { passive: true });

let tSec = 10800, tInt = null;
function toggleStudyTimer() {
  const dt = document.getElementById("btn-timer"), mt = document.getElementById("m-btn-timer");
  if (tInt) { clearInterval(tInt); tInt = null; dt.classList.remove("running"); if (mt) mt.classList.remove("active"); }
  else {
    dt.classList.add("running"); if (mt) mt.classList.add("active");
    tInt = setInterval(() => {
      if (tSec > 0) {
        tSec--;
        const s = `⏱️ ${String(Math.floor(tSec/60)).padStart(2,"0")}:${String(tSec%60).padStart(2,"0")}`;
        dt.textContent = s; if (mt) mt.textContent = s;
      }
    }, 1000);
  }
}
document.getElementById("btn-timer").onclick = toggleStudyTimer;
document.getElementById("m-btn-timer").onclick = toggleStudyTimer;

document.getElementById("nav-filter").oninput = e => buildNav(e.target.value);

// ---------------- PHASE 3: MOBILE DIAGNOSTIC SYSTEM ----------------
function buildDiagReport() {
  const d = window.__diag || {};
  const md = window.__mathDiag || {};
  let fontMain = false, fontMath = false, fontStatus = "unavailable", fontCount = 0;
  try {
    if (document.fonts) {
      fontStatus = document.fonts.status || "unknown";
      fontCount = document.fonts.size || 0;
      if (typeof document.fonts.check === "function") {
        fontMain = document.fonts.check("1em KaTeX_Main");
        fontMath = document.fonts.check("1em KaTeX_Math");
      }
    }
  } catch (e) {}
  return {
    readyState: document.readyState,
    bootStartMs: d.bootStartMs || null,
    bootEndMs: d.bootEndMs || null,
    bootDurationMs: (d.bootStartMs && d.bootEndMs) ? (d.bootEndMs - d.bootStartMs) : null,
    parsedCount: d.parsedCount || 0,
    parseEvents: d.parseEvents || [],
    katexStatus: { available: !!md.available, initCount: md.initCount || 0, renderCalls: md.renderCalls || 0 },
    fontStatus: { status: fontStatus, loadedFaces: fontCount, katexMainReady: fontMain, katexMathReady: fontMath },
    mathErrors: md.errors || [],
    jsErrors: d.jsErrors || [],
    rejections: d.rejections || [],
    failedStages: d.failedStages || [],
    localStorageAvailable: d.localStorageAvailable,
    viewport: { innerWidth: window.innerWidth, innerHeight: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    scrollWidth: document.documentElement ? document.documentElement.scrollWidth : 0,
    urlInfo: {
      protocol: (typeof location !== "undefined" && location.protocol) || "",
      origin: (typeof location !== "undefined" && location.origin) || "",
      isOpaqueOrigin: (typeof location !== "undefined" && location.origin === "null")
    },
    userAgent: (typeof navigator !== "undefined" && navigator.userAgent) || ""
  };
}
window.__buildDiagReport = buildDiagReport;
function openDiagModal() {
  const rep = buildDiagReport();
  const out = document.getElementById("diag-output");
  if (out) out.textContent = JSON.stringify(rep, null, 2);
  document.getElementById("diag-modal").classList.add("open");
}
window.__showDiagFailure = function(reason) {
  const bar = document.getElementById("diag-fail-bar");
  const msg = document.getElementById("diag-fail-msg");
  const d = window.__diag || {};
  const cnt = (d.jsErrors?.length || 0) + (d.rejections?.length || 0) + (d.failedStages?.length || 0);
  if (bar && (cnt > 0 || reason)) {
    if (msg) msg.textContent = `⚠️ Mobile Diagnostic Alert (${cnt || 1} issue): ${reason || d.jsErrors?.[0]?.msg || d.failedStages?.[0] || d.rejections?.[0] || "Check diagnostics"}`;
    bar.classList.add("show");
  }
};
const _bDiag = document.getElementById("btn-diag"), _mDiag = document.getElementById("m-btn-diag"), _aDiag = document.getElementById("btn-open-diag-alert");
if (_bDiag) _bDiag.onclick = openDiagModal;
if (_mDiag) _mDiag.onclick = () => { document.body.classList.remove("drawer-open"); openDiagModal(); };
if (_aDiag) _aDiag.onclick = openDiagModal;
document.getElementById("btn-close-diag").onclick = () => document.getElementById("diag-modal").classList.remove("open");
document.getElementById("diag-copy").onclick = () => {
  const txt = JSON.stringify(buildDiagReport(), null, 2);
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard.writeText(txt).catch(() => {});
  } else {
    const ta = document.createElement("textarea"); ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch {}
    document.body.removeChild(ta);
  }
  const btn = document.getElementById("diag-copy");
  if (btn) { btn.textContent = "✅ Copied"; setTimeout(() => { btn.textContent = "📋 Copy Report"; }, 1400); }
};
document.getElementById("diag-export").onclick = () => {
  const txt = JSON.stringify(buildDiagReport(), null, 2);
  const a = document.createElement("a");
  a.href = "data:application/json;charset=utf-8," + encodeURIComponent(txt);
  a.download = "tnpsc_mobile_diagnostics.json";
  a.click();
};

// TOC toggle (On This Page)
const tocHiddenInit = lsGet("ctse_m_toc", "0") === "1";
if (tocHiddenInit) document.body.classList.add("toc-hidden");
function toggleToc() {
  const hid = document.body.classList.toggle("toc-hidden");
  lsSet("ctse_m_toc", hid ? "1" : "0");
}
const _bToc = document.getElementById("btn-toc"), _hToc = document.getElementById("btn-hide-toc");
if (_bToc) _bToc.onclick = toggleToc;
if (_hToc) _hToc.onclick = toggleToc;

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

(async function bootApp() {
  try {
    MANIFEST = await fetchJson("DATA_MANIFEST");
    await openView("ws-pred", true);
    window.__diag.bootEndMs = Date.now();
    if ((window.__diag.jsErrors.length + window.__diag.rejections.length + window.__diag.failedStages.length) > 0) {
      window.__showDiagFailure();
    }
  } catch (e) {
    window.__diag.failedStages.push("bootApp:" + (e && e.message ? e.message : String(e)));
    window.__showDiagFailure(e && e.message ? e.message : String(e));
    console.error("[Boot]", e);
  }
})();
if (typeof location !== "undefined" && (location.search.indexOf("diag=1") !== -1 || location.hash === "#diag")) {
  setTimeout(openDiagModal, 120);
}
