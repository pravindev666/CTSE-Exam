# -*- coding: utf-8 -*-
"""
Converts the verified canonical single-file HTML:
  TNPSC_Complete_Master_Workstation/TNPSC_Complete_CTSE_Master_Suite.html
into a modular, zero-data-loss static web app ready for Cloudflare Pages (pages.dev):
  TNPSC_Cloudflare_Pages/
    index.html
    _headers
    css/app.css
    js/app.js
    data/*.json   (all 88 datasets extracted verbatim)
    vendor/       (katex + 20 woff2 fonts + marked + purify; 5.49 MB mermaid.min.js omitted)
"""
import json
import os
import re
import shutil

ROOT = r"c:\Users\hp\Desktop\Combined Technical Services Examination (Non - Interview Posts) - II"
SRC_HTML = os.path.join(ROOT, "TNPSC_Complete_Master_Workstation", "TNPSC_Complete_CTSE_Master_Suite.html")
SRC_VENDOR = os.path.join(ROOT, "TNPSC_Complete_Master_Workstation", "vendor")
OUT_DIR = os.path.join(ROOT, "TNPSC_Cloudflare_Pages")


def main():
    assert os.path.exists(SRC_HTML), f"Missing canonical HTML: {SRC_HTML}"
    raw = open(SRC_HTML, encoding="utf-8").read()

    for sub in ("css", "js", "data", "vendor"):
        os.makedirs(os.path.join(OUT_DIR, sub), exist_ok=True)

    # 1. Copy required vendor assets (KaTeX CSS+JS+20 WOFF2 fonts, Marked, DOMPurify)
    dst_katex = os.path.join(OUT_DIR, "vendor", "katex")
    if os.path.exists(dst_katex):
        shutil.rmtree(dst_katex)
    os.makedirs(os.path.join(dst_katex, "contrib"), exist_ok=True)
    os.makedirs(os.path.join(dst_katex, "fonts"), exist_ok=True)
    shutil.copy2(os.path.join(SRC_VENDOR, "katex", "katex.min.css"), os.path.join(dst_katex, "katex.min.css"))
    shutil.copy2(os.path.join(SRC_VENDOR, "katex", "katex.min.js"), os.path.join(dst_katex, "katex.min.js"))
    shutil.copy2(
        os.path.join(SRC_VENDOR, "katex", "contrib", "auto-render.min.js"),
        os.path.join(dst_katex, "contrib", "auto-render.min.js"),
    )
    for fn in os.listdir(os.path.join(SRC_VENDOR, "katex", "fonts")):
        if fn.endswith(".woff2"):
            shutil.copy2(os.path.join(SRC_VENDOR, "katex", "fonts", fn), os.path.join(dst_katex, "fonts", fn))
    shutil.copy2(os.path.join(SRC_VENDOR, "marked.min.js"), os.path.join(OUT_DIR, "vendor", "marked.min.js"))
    shutil.copy2(os.path.join(SRC_VENDOR, "purify.min.js"), os.path.join(OUT_DIR, "vendor", "purify.min.js"))

    # 2. Extract App CSS (the second <style> block, after katex-inline-css)
    styles = re.findall(r"<style[^>]*>([\s\S]*?)</style>", raw)
    assert len(styles) == 2, f"Expected 2 <style> blocks, got {len(styles)}"
    app_css = styles[1].strip() + "\n"
    open(os.path.join(OUT_DIR, "css", "app.css"), "w", encoding="utf-8").write(app_css)

    # 3. Extract all 88 DATA_* JSON blocks verbatim into data/<id>.json
    json_blocks = re.findall(r'<script id="([^"]+)" type="application/json">([\s\S]*?)</script>', raw)
    data_count = 0
    for bid, payload in json_blocks:
        if bid == "LIB_KATEX_JSON":
            continue
        assert bid.startswith("DATA_"), f"Unexpected JSON block id: {bid}"
        # Unescape HTML-safe sequences back to clean JSON
        clean_json_str = payload.replace("<\\/script", "</script").replace("<\\!--", "<!--")
        obj = json.loads(clean_json_str)
        out_fp = os.path.join(OUT_DIR, "data", f"{bid}.json")
        with open(out_fp, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        data_count += 1
    assert data_count == 88, f"Expected 88 DATA_* blocks, extracted {data_count}"

    # 4. Extract HTML shell (<body> up to __INERT_DATA_BLOCKS__)
    body_m = re.search(r"<body>([\s\S]*?)<script id=\"DATA_MANIFEST\"", raw)
    assert body_m, "Could not extract HTML body shell!"
    body_html = body_m.group(1).strip()
    # Update loading fallback text for web/Pages
    body_html = body_html.replace(
        "⚡ Loading TNPSC CTSE-II Master Workstation (Offline Single-File)...",
        "⚡ Loading TNPSC CTSE-II Master Workstation..."
    )

    # 5. Extract head diag script + main app script and adapt to async fetch('./data/*.json')
    scripts = re.findall(r"<script>([\s\S]*?)</script>", raw)
    assert len(scripts) == 3, f"Expected 3 inline <script> blocks, got {len(scripts)}"
    head_diag_js = scripts[0].strip()
    app_js = scripts[2].strip()

    # Replace inert DOM JSON loader with Promise-deduplicated fetchJson()
    old_loader_block = """// ---------------- LAZY ON-DEMAND INERT JSON LOADER & CACHE (PHASE 1) ----------------
function parseInertBlock(id, releaseText = true) {
  const el = document.getElementById(id);
  if (!el) {
    if (window.__diag) window.__diag.failedStages.push("missing_block:" + id);
    throw new Error("Missing embedded data block: " + id);
  }
  const t0 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  const txt = el.textContent;
  const parsed = JSON.parse(txt);
  if (releaseText) el.textContent = "";
  const t1 = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  if (window.__diag) window.__diag.recordParse(id, txt.length, Math.round((t1 - t0) * 10) / 10, releaseText);
  return parsed;
}
let MANIFEST;
try {
  MANIFEST = parseInertBlock("DATA_MANIFEST", true);
} catch (e) {
  if (window.__diag) window.__diag.failedStages.push("manifest_parse:" + (e && e.message ? e.message : String(e)));
  throw e;
}"""

    new_loader_block = """// ---------------- ASYNC FETCH + CACHE LOADER (CLOUDFLARE PAGES) ----------------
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
let MANIFEST = null;"""

    assert old_loader_block in app_js, "Loader block anchor not found in app JS!"
    app_js = app_js.replace(old_loader_block, new_loader_block, 1)

    old_cache_fns = """function loadChapterData(cid) {
  if (!_cache.chapters[cid]) _cache.chapters[cid] = parseInertBlock("DATA_CH_" + cid, true);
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
function loadBank(bankKey) {
  if (!_cache.banks[bankKey]) {
    const arr = parseInertBlock("DATA_BANK_" + bankKey, true);
    _cache.banks[bankKey] = arr;
    for (const q of arr) _cache.bankQById[q.id] = q;
  }
  return _cache.banks[bankKey];
}
function getBankQuestion(qid) {
  if (_cache.bankQById[qid]) return _cache.bankQById[qid];
  const bk = MANIFEST.idToBank[qid];
  if (bk) { loadBank(bk); return _cache.bankQById[qid] || null; }
  return null;
}
function loadExam(idx) {
  if (!_cache.exams[idx]) _cache.exams[idx] = parseInertBlock("DATA_EXAM_" + idx, true);
  return _cache.exams[idx];
}
function loadRankedChunk(ci) {
  if (!_cache.rankedChunks[ci]) _cache.rankedChunks[ci] = parseInertBlock("DATA_RANKED_" + ci, true);
  return _cache.rankedChunks[ci];
}
function loadAllRanked() {
  if (!_cache.rankedAll) {
    const merged = [];
    for (let i = 0; i < MANIFEST.counts.rankedChunks; i++) {
      const part = loadRankedChunk(i);
      for (const item of part) merged.push(item);
    }
    _cache.rankedAll = merged;
  }
  return _cache.rankedAll;
}
function loadPred400() {
  if (!_cache.pred400) _cache.pred400 = parseInertBlock("DATA_CAL_PRED400", true);
  return _cache.pred400;
}
function loadCards() {
  if (!_cache.cards) _cache.cards = parseInertBlock("DATA_CARDS", true);
  return _cache.cards;
}
function loadSvgs() {
  if (!_cache.svgs) _cache.svgs = parseInertBlock("DATA_SVGS", true);
  return _cache.svgs;
}
function loadBacktest() {
  if (!_cache.backtest31) _cache.backtest31 = parseInertBlock("DATA_BACKTEST", true);
  return _cache.backtest31;
}
function loadCheats() {
  if (!_cache.cheats) _cache.cheats = parseInertBlock("DATA_CHEATS", true);
  return _cache.cheats;
}"""

    new_cache_fns = """async function loadChapterData(cid) {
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
}"""

    assert old_cache_fns in app_js, "Cache functions anchor not found in app JS!"
    app_js = app_js.replace(old_cache_fns, new_cache_fns, 1)

    # Simplify ensureKatex() since KaTeX JS is loaded cleanly via <script defer src="vendor/katex/...">
    old_katex = """function ensureKatex() {
  if (typeof window.renderMathInElement === "function" && typeof window.katex !== "undefined") {
    window.__mathDiag.available = true;
    return true;
  }
  const holder = document.getElementById("LIB_KATEX_JSON");
  if (!holder || !holder.textContent) {
    const msg = "Embedded KaTeX payload missing (LIB_KATEX_JSON)";
    window.__mathDiag.errors.push({ context: "ensureKatex", error: msg });
    console.error("[KaTeX]", msg);
    return false;
  }
  try {
    const code = JSON.parse(holder.textContent);
    holder.textContent = "";
    const s = document.createElement("script");
    s.textContent = code;
    document.head.appendChild(s);
    window.__mathDiag.initCount += 1;
    window.__mathDiag.available = (typeof window.renderMathInElement === "function" && typeof window.katex !== "undefined");
    if (!window.__mathDiag.available) throw new Error("KaTeX auto-render failed to register globals");
    return true;
  } catch (e) {
    const msg = "KaTeX init failed: " + (e && e.message ? e.message : String(e));
    window.__mathDiag.errors.push({ context: "ensureKatex", error: msg });
    console.error("[KaTeX]", msg);
    return false;
  }
}"""

    new_katex = """function ensureKatex() {
  if (typeof window.renderMathInElement === "function" && typeof window.katex !== "undefined") {
    if (!window.__mathDiag.available) window.__mathDiag.initCount += 1;
    window.__mathDiag.available = true;
    return true;
  }
  const msg = "KaTeX globals not loaded";
  window.__mathDiag.errors.push({ context: "ensureKatex", error: msg });
  return false;
}"""
    assert old_katex in app_js, "ensureKatex anchor not found!"
    app_js = app_js.replace(old_katex, new_katex, 1)

    # Make renderMd async (awaits loadSvgs when needed)
    app_js = app_js.replace("function renderMd(el, mdText, relPath, mmdSvgs) {", "async function renderMd(el, mdText, relPath, mmdSvgs) {", 1)
    app_js = app_js.replace("const svgs = loadSvgs().filter(", "const svgs = (await loadSvgs()).filter(", 1)

    # Make drawPredCardsNow async & pre-fetch needed banks in parallel
    app_js = app_js.replace("function drawPredCardsNow(mySeq) {", "async function drawPredCardsNow(mySeq) {", 1)
    app_js = app_js.replace("items = loadRankedChunk(0);", "items = await loadRankedChunk(0);", 1)
    app_js = app_js.replace("items = loadAllRanked().slice();", "items = (await loadAllRanked()).slice();", 1)
    app_js = app_js.replace(
        "  const slice = items.slice(predPage * pageSize, (predPage + 1) * pageSize);",
        """  const slice = items.slice(predPage * pageSize, (predPage + 1) * pageSize);
  const neededBanks = new Set();
  for (const r of slice) {
    if (!_cache.bankQById[r.source_id]) {
      const bk = MANIFEST.idToBank[r.source_id];
      if (bk) neededBanks.add(bk);
    }
  }
  if (neededBanks.size) await Promise.all([...neededBanks].map(bk => loadBank(bk)));
  if (mySeq !== renderSeq || activeId !== "ws-pred") return;""",
        1,
    )
    app_js = app_js.replace("const bq = getBankQuestion(r.source_id) || {};", "const bq = _cache.bankQById[r.source_id] || {};", 1)
    app_js = app_js.replace(
        """  cardsHost.querySelectorAll("[data-sid]").forEach(b => b.onclick = () => {
    const qid = b.dataset.sid;
    const bq = getBankQuestion(qid);""",
        """  cardsHost.querySelectorAll("[data-sid]").forEach(b => b.onclick = async () => {
    const qid = b.dataset.sid;
    const bq = await getBankQuestion(qid);""",
        1,
    )

    # Make launchCbt, renderPredictionEngineView, renderSm2View, renderSvgAtlas, renderBacktestView, openView, ensureCheatsUi, runLazySearch async
    app_js = app_js.replace("function renderPredictionEngineView(deferCards = true) {", "async function renderPredictionEngineView(deferCards = true) {", 1)
    app_js = app_js.replace("  } else {\n    drawPredCardsNow(mySeq);\n  }", "  } else {\n    await drawPredCardsNow(mySeq);\n  }", 1)
    app_js = app_js.replace("if (id === \"ws-pred\") return renderPredictionEngineView(deferPredCards);", "if (id === \"ws-pred\") return await renderPredictionEngineView(deferPredCards);", 1)
    app_js = app_js.replace("function launchCbt(idx) {", "async function launchCbt(idx) {", 1)
    app_js = app_js.replace("const questions = loadExam(idx);", "const questions = await loadExam(idx);", 1)
    app_js = app_js.replace("function renderSm2View() {", "async function renderSm2View() {", 1)
    app_js = app_js.replace("const cards = loadCards();", "const cards = await loadCards();", 1)
    app_js = app_js.replace("function renderSvgAtlas() {", "async function renderSvgAtlas() {", 1)
    app_js = app_js.replace("const svgs = loadSvgs();", "const svgs = await loadSvgs();", 1)
    app_js = app_js.replace("function renderBacktestView() {", "async function renderBacktestView() {", 1)
    app_js = app_js.replace("const bt = loadBacktest();", "const bt = await loadBacktest();", 1)

    app_js = app_js.replace("function openView(id, deferPredCards = true) {", "async function openView(id, deferPredCards = true) {", 1)
    app_js = app_js.replace("if (id === \"ws-cbt\") return renderCbtLobby();", "if (id === \"ws-cbt\") return renderCbtLobby();", 1)
    app_js = app_js.replace("if (id === \"ws-sm2\") return renderSm2View();", "if (id === \"ws-sm2\") return await renderSm2View();", 1)
    app_js = app_js.replace("if (id === \"ws-svgs\") return renderSvgAtlas();", "if (id === \"ws-svgs\") return await renderSvgAtlas();", 1)
    app_js = app_js.replace("if (id === \"ws-backtest\") return renderBacktestView();", "if (id === \"ws-backtest\") return await renderBacktestView();", 1)
    app_js = app_js.replace("renderMcqBank(art, loadBank(ch.bankKey) || [], ch.title);", "renderMcqBank(art, (await loadBank(ch.bankKey)) || [], ch.title);", 1)
    app_js = app_js.replace(
        """    const chData = loadChapterData(ch.id);
    renderMd(art, chData.md, ch.relPath, chData.mmdSvgs || []);""",
        """    art.innerHTML = '<div class="loading-card">⚡ Loading chapter...</div>';
    const chData = await loadChapterData(ch.id);
    await renderMd(art, chData.md, ch.relPath, chData.mmdSvgs || []);""",
        1,
    )

    app_js = app_js.replace(
        "let cheatsBuilt = false;\nfunction ensureCheatsUi() {\n  if (cheatsBuilt) return;\n  cheatsBuilt = true;\n  const cheats = loadCheats();",
        "let cheatsBuilt = false, _cheatsPromise = null;\nasync function ensureCheatsUi() {\n  if (cheatsBuilt) return;\n  if (_cheatsPromise) return _cheatsPromise;\n  _cheatsPromise = (async () => {\n    const cheats = await loadCheats();",
        1,
    )
    app_js = app_js.replace(
        "  });\n  runMath(document.getElementById(\"cheat-body\"));\n}",
        "  });\n  runMath(document.getElementById(\"cheat-body\"));\n  cheatsBuilt = true;\n  })();\n  return _cheatsPromise;\n}",
        1,
    )
    app_js = app_js.replace(
        "document.getElementById(\"btn-cheats\").onclick = () => { ensureCheatsUi(); cDrawer.classList.toggle(\"open\"); };",
        "document.getElementById(\"btn-cheats\").onclick = async () => { cDrawer.classList.toggle(\"open\"); await ensureCheatsUi(); };",
        1,
    )

    app_js = app_js.replace(
        "function jumpToTextbook(relFile, sectionHeading) {\n  const cid = getChapterByRelMap()[relFile];\n  if (!cid) return;\n  openView(cid);",
        "async function jumpToTextbook(relFile, sectionHeading) {\n  const cid = getChapterByRelMap()[relFile];\n  if (!cid) return;\n  await openView(cid);",
        1,
    )
    app_js = app_js.replace(
        "  if (e.shiftKey && e.key.toLowerCase() === \"f\") { e.preventDefault(); ensureCheatsUi(); cDrawer.classList.toggle(\"open\"); }",
        "  if (e.shiftKey && e.key.toLowerCase() === \"f\") { e.preventDefault(); cDrawer.classList.toggle(\"open\"); ensureCheatsUi(); }",
        1,
    )
    app_js = app_js.replace("  function step() {", "  async function step() {", 1)
    app_js = app_js.replace("const chData = loadChapterData(c.id);", "const chData = await loadChapterData(c.id);", 1)
    app_js = app_js.replace("const arr = loadBank(bc.bankKey);", "const arr = await loadBank(bc.bankKey);", 1)

    # Replace synchronous boot call at end with async boot()
    old_boot_tail = """try {
  openView("ws-pred", true);
  window.__diag.bootEndMs = Date.now();
  if ((window.__diag.jsErrors.length + window.__diag.rejections.length + window.__diag.failedStages.length) > 0) {
    window.__showDiagFailure();
  }
} catch (e) {
  window.__diag.failedStages.push("initial_openView:" + (e && e.message ? e.message : String(e)));
  window.__showDiagFailure(e && e.message ? e.message : String(e));
  throw e;
}"""

    new_boot_tail = """(async function bootApp() {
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
})();"""
    assert old_boot_tail in app_js, "Boot tail anchor not found!"
    app_js = app_js.replace(old_boot_tail, new_boot_tail, 1)

    open(os.path.join(OUT_DIR, "js", "app.js"), "w", encoding="utf-8").write(app_js + "\n")

    # 6. Write lean index.html
    index_html = f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>TNPSC CTSE-II Complete Unified Master Workstation (Code 398 + Code 503)</title>
<script>
{head_diag_js}
</script>
<link rel="stylesheet" href="vendor/katex/katex.min.css">
<link rel="stylesheet" href="css/app.css">
<script defer src="vendor/katex/katex.min.js"></script>
<script defer src="vendor/katex/contrib/auto-render.min.js"></script>
<script defer src="vendor/marked.min.js"></script>
<script defer src="vendor/purify.min.js"></script>
<script defer src="js/app.js"></script>
</head>
<body>
{body_html}
</body>
</html>
"""
    open(os.path.join(OUT_DIR, "index.html"), "w", encoding="utf-8").write(index_html)

    # 7. Write Cloudflare Pages _headers
    headers_txt = """/index.html
  Cache-Control: no-cache

/data/*
  Cache-Control: public, max-age=31536000, immutable

/vendor/*
  Cache-Control: public, max-age=31536000, immutable

/css/*
  Cache-Control: public, max-age=31536000, immutable

/js/*
  Cache-Control: public, max-age=31536000, immutable

/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
"""
    open(os.path.join(OUT_DIR, "_headers"), "w", encoding="utf-8").write(headers_txt)

    total_bytes = sum(
        os.path.getsize(os.path.join(dp, fn))
        for dp, _, fns in os.walk(OUT_DIR)
        for fn in fns
        if fn not in ("build_pages.py", "verify_pages.js")
    )
    max_file = max(
        (os.path.getsize(os.path.join(dp, fn)), os.path.relpath(os.path.join(dp, fn), OUT_DIR))
        for dp, _, fns in os.walk(OUT_DIR)
        for fn in fns
        if fn not in ("build_pages.py", "verify_pages.js")
    )
    print(f"BUILT CLOUDFLARE PAGES SITE: {OUT_DIR}")
    print(f"  index.html : {len(index_html)/1024:.1f} KB | css/app.css: {len(app_css)/1024:.1f} KB | js/app.js: {len(app_js)/1024:.1f} KB")
    print(f"  data/*.json: {data_count} files | Total deploy size: {total_bytes/1048576:.2f} MB")
    print(f"  Largest file: {max_file[1]} ({max_file[0]/1024:.1f} KB — Cloudflare Pages limit is 25,600 KB)")


if __name__ == "__main__":
    main()
