/**
 * Verifies TNPSC_Cloudflare_Pages/ zero-data-loss JSON integrity + real Chromium HTTP static-server test.
 */
const assert = require("assert");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const PAGES_DIR = __dirname;
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

function verifyJsonIntegrity() {
  const dataDir = path.join(PAGES_DIR, "data");
  const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, "DATA_MANIFEST.json"), "utf8"));
  assert.strictEqual(manifest.chapters.length, 56, "Expected 56 chapters in DATA_MANIFEST.json");
  const mdChs = manifest.chapters.filter((c) => c.kind !== "mcqBank");
  const bankChs = manifest.chapters.filter((c) => c.kind === "mcqBank");
  assert.strictEqual(mdChs.length, 41, "Expected 41 MD chapters");
  assert.strictEqual(bankChs.length, 15, "Expected 15 bank chapters");

  let mmdTotal = 0;
  for (const c of mdChs) {
    const ch = JSON.parse(fs.readFileSync(path.join(dataDir, `DATA_CH_${c.id}.json`), "utf8"));
    assert(ch.md && ch.md.length > 100, `Empty chapter ${c.id}`);
    mmdTotal += (ch.mmdSvgs || []).length;
  }
  assert.strictEqual(mmdTotal, 124, `Expected 124 Mermaid SVGs, got ${mmdTotal}`);

  let bankTotal = 0;
  for (const bc of bankChs) {
    const arr = JSON.parse(fs.readFileSync(path.join(dataDir, `DATA_BANK_${bc.bankKey}.json`), "utf8"));
    bankTotal += arr.length;
  }
  assert.strictEqual(bankTotal, 2468, `Expected 2,468 bank MCQs, got ${bankTotal}`);

  assert.strictEqual(manifest.exams.length, 19, "Expected 19 exams");
  for (let i = 0; i < 19; i++) {
    const qs = JSON.parse(fs.readFileSync(path.join(dataDir, `DATA_EXAM_${i}.json`), "utf8"));
    assert(qs.length > 0, `Empty exam ${i}`);
  }
  const cal = JSON.parse(fs.readFileSync(path.join(dataDir, "DATA_CAL_PRED400.json"), "utf8"));
  assert.strictEqual(cal.length, 400, "Expected 400 predicted Qs");

  let rankedTotal = 0;
  for (let i = 0; i < manifest.counts.rankedChunks; i++) {
    const part = JSON.parse(fs.readFileSync(path.join(dataDir, `DATA_RANKED_${i}.json`), "utf8"));
    rankedTotal += part.length;
  }
  assert.strictEqual(rankedTotal, 2468, `Expected 2,468 ranked Qs, got ${rankedTotal}`);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dataDir, "DATA_CARDS.json"), "utf8")).length, 365);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dataDir, "DATA_SVGS.json"), "utf8")).length, 15);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dataDir, "DATA_BACKTEST.json"), "utf8")).papers.length, 31);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dataDir, "DATA_CHEATS.json"), "utf8")).length, 13);
  console.log("DATA INTEGRITY VERIFIED (0% loss): 56 chapters | 15 banks (2,468 Qs) | 19 exams | 365 cards | 124 Mermaid SVGs | 15 SVGs | 31 backtests | 13 cheats | 400 predicted | 2,468 ranked");
}

function startStaticServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const fp = path.join(PAGES_DIR, rel);
      if (!fp.startsWith(PAGES_DIR) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(fp).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = rej;
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else {
        this.events.push(msg);
      }
    };
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  close() { try { this.ws.close(); } catch {} }
}

async function runChromiumTest() {
  assert(fs.existsSync(CHROME), `Chrome not found at ${CHROME}`);
  const srv = await startStaticServer();
  const port = srv.address().port;
  const baseUrl = `http://127.0.0.1:${port}/index.html`;
  const userDataDir = fs.mkdtempSync(path.join(require("os").tmpdir(), "tnpsc_pages_prof_"));
  const proc = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=0", `--user-data-dir=${userDataDir}`, "about:blank"
  ], { stdio: ["ignore", "pipe", "pipe"] });

  let wsUrl = "";
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("Chrome startup timeout")), 15000);
    proc.stderr.on("data", (chunk) => {
      const m = chunk.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { wsUrl = m[1]; clearTimeout(t); resolve(); }
    });
  });

  const cdp = new CdpClient(wsUrl);
  try {
    await cdp.ready;
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);
    await cdp.send("Network.enable", {}, sessionId);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);

    const pageExceptions = [], consoleErrors = [];
    cdp.ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === "Runtime.exceptionThrown") pageExceptions.push(m.params.exceptionDetails.text);
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") consoleErrors.push(m.params.args.map((a) => a.value || a.description).join(" "));
    });

    const t0 = Date.now();
    await cdp.send("Page.navigate", { url: baseUrl }, sessionId);

    let boot = null;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const res = await cdp.send("Runtime.evaluate", {
        expression: `(() => ({
          readyState: document.readyState,
          cards: document.querySelectorAll('#pred-cards .mcq-card').length,
          prog: document.getElementById('prog-text')?.textContent
        }))()`,
        returnByValue: true
      }, sessionId);
      boot = res.result && res.result.value;
      if (boot && boot.readyState === "complete" && boot.cards === 40) break;
    }
    const wallMs = Date.now() - t0;
    assert(boot && boot.cards === 40, `Boot failed: ${JSON.stringify(boot)}`);

    const failedReqs = cdp.events.filter((e) => e.method === "Network.loadingFailed" && e.sessionId === sessionId).map((e) => e.params);
    assert.strictEqual(failedReqs.length, 0, `Failed HTTP requests: ${JSON.stringify(failedReqs)}`);
    console.log("CLOUDFLARE PAGES HTTP BOOT (390x844):", { wallMs, cards: boot.cards, prog: boot.prog, failedReqs: 0 });

    for (const [vw, vh, isMob] of [[320, 568, true], [375, 667, true], [390, 844, true], [768, 1024, true], [1024, 1366, false]]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: vw, height: vh, deviceScaleFactor: isMob ? 2 : 1, mobile: isMob }, sessionId);
      await cdp.send("Runtime.evaluate", { expression: `openView('ch-12')`, awaitPromise: true, returnByValue: true }, sessionId);
      const m = await cdp.send("Runtime.evaluate", {
        expression: `(() => ({
          innerW: window.innerWidth,
          scrollW: document.documentElement.scrollWidth,
          katexCount: document.querySelectorAll('#article-body .katex').length,
          mmdSvgCount: document.querySelectorAll('#article-body .mermaid-figure svg').length,
          mathErrs: window.__mathDiag.errors.length
        }))()`,
        returnByValue: true
      }, sessionId);
      const v = m.result.value;
      console.log(`  Viewport ${vw}x${vh}:`, v);
      assert(v.innerW === vw && v.scrollW <= vw && v.katexCount > 15 && v.mmdSvgCount >= 5 && v.mathErrs === 0);
    }

    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    const sweep = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const out = { banksOk: 0, mdOk: 0 };
        await document.fonts.ready;
        out.katexFontLoaded = document.fonts.check('1em KaTeX_Main') && document.fonts.check('1em KaTeX_Math');
        for (const p of ['TOP_400', 'HIGH_P', 'OVERDUE', 'ALL_2468']) {
          predPool = p; predPage = 0; await openView('ws-pred', false);
          if (document.querySelectorAll('#pred-cards .mcq-card').length === 0) throw new Error('Empty pred pool ' + p);
        }
        for (const bc of MANIFEST.chapters.filter(c => c.kind === 'mcqBank')) {
          await openView(bc.id);
          if (document.querySelectorAll('#article-body .mcq-card').length === 0) throw new Error('Empty bank ' + bc.id);
          out.banksOk++;
        }
        for (const cid of ['ch-00', 'ch-03', 'ch-12', 'ch-19', 'ch-24', 'ch-52']) {
          await openView(cid);
          if (document.getElementById('article-body').innerHTML.length < 200) throw new Error('Empty chapter ' + cid);
          out.mdOk++;
        }
        await openView('ws-cbt');
        await launchCbt(0);
        document.querySelector('#article-body .mcq-opt')?.click();
        document.getElementById('cbt-submit')?.click();
        if (!document.getElementById('article-body').innerText.includes('Accuracy')) throw new Error('CBT submit failed');
        await openView('ws-sm2');
        document.getElementById('fc-box')?.click();
        document.querySelector('.sm2-btn.good')?.click();
        await openView('ws-svgs');
        if (document.querySelectorAll('#article-body .concept-svg').length !== 15) throw new Error('Missing SVGs');
        await openView('ws-backtest');
        if (document.querySelectorAll('#article-body tbody tr').length !== 31) throw new Error('Missing backtest rows');
        document.getElementById('btn-cheats').click();
        await ensureCheatsUi();
        if (document.querySelectorAll('#cheat-tabs .qbtn').length !== 13) throw new Error('Missing cheat tabs');
        document.getElementById('btn-close-cheats').click();
        // Verify TOC toggle & table word-break protection
        await openView('ch-12');
        const tdStyle = document.querySelector('#article-body td') ? getComputedStyle(document.querySelector('#article-body td')).overflowWrap : 'normal';
        if (tdStyle !== 'normal') throw new Error('Table td overflowWrap is not normal: ' + tdStyle);
        document.getElementById('btn-toc')?.click();
        if (!document.body.classList.contains('toc-hidden')) throw new Error('TOC toggle did not hide right-toc');
        document.getElementById('btn-toc')?.click();
        // Verify mobile & tablet sandwich menu + topic switch (event delegation)
        document.getElementById('btn-menu')?.click();
        if (!document.body.classList.contains('drawer-open')) throw new Error('Sandwich btn-menu did not open mobile drawer');
        document.querySelector('.nav-item[data-id="ch-19"]')?.click();
        await new Promise(r => setTimeout(r, 300));
        if (document.body.classList.contains('drawer-open')) throw new Error('Drawer did not close after topic click');
        if (!document.querySelector('#chapter-hero h1')?.textContent.includes('Polity') && !document.querySelector('#chapter-hero h1')?.textContent.includes('Unit')) {
          throw new Error('Topic did not switch via nav-item click');
        }
        out.diag = window.__buildDiagReport();
        return out;
      })()`,
      awaitPromise: true,
      returnByValue: true
    }, sessionId);
    const sw = sweep.result && sweep.result.value;
    if (sweep.exceptionDetails || !sw || !sw.diag) throw new Error("Sweep threw: " + JSON.stringify(sweep));
    console.log("CLOUDFLARE PAGES FULL WORKSPACE SWEEP:", {
      banksOk: sw.banksOk, mdOk: sw.mdOk, katexFontLoaded: sw.katexFontLoaded,
      parsedCount: sw.diag.parsedCount, jsErrors: sw.diag.jsErrors.length,
      failedStages: sw.diag.failedStages.length, mathErrors: sw.diag.mathErrors.length
    });
    assert(sw.banksOk === 15 && sw.mdOk === 6 && sw.katexFontLoaded);
    assert(sw.diag.jsErrors.length === 0 && sw.diag.failedStages.length === 0 && sw.diag.mathErrors.length === 0);
    assert(pageExceptions.length === 0 && consoleErrors.length === 0, `Errors: ex=${pageExceptions} con=${consoleErrors}`);
    console.log("ALL CLOUDFLARE PAGES TESTS PASSED!");
  } finally {
    cdp.close();
    proc.kill();
    srv.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

verifyJsonIntegrity();
runChromiumTest().catch((e) => { console.error(e); process.exit(1); });
