'use strict';
/*
 * Lab report reader for TRT Tracker.
 * Pulls lab results out of a photo, screenshot or PDF of a lab report, entirely on this device:
 *   - PDFs: the text is extracted with pdf.js (exact). Scanned PDFs fall back to OCR.
 *   - Images: the text is read with Tesseract.js (OCR).
 * The reader libraries are downloaded from jsDelivr the first time they are needed.
 * The report itself is never uploaded anywhere.
 */
(function (root) {
  const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
  const TESSERACT_SRI = 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM';
  const PDFJS_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs';
  const PDFJS_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs';
  const MAX_SIDE = 2400; // px, longest side of an image handed to OCR
  const MAX_PAGES = 6;
  const MAX_BYTES = 30 * 1024 * 1024;

  /* ---------------------------------------------------------------------
     Which report lines belong to which marker.
     Checked in this order; the first marker whose pattern matches a line wins.
     --------------------------------------------------------------------- */
  const PATTERNS = [
    ['freeT', /free\s*testosterone|testosterone[,\s]*\(?\s*free|\bfree\s*t\b/, /%|percent|bioavail/],
    ['totalT', /\btestosterone\b/, /free|bioavail|%|percent|albumin/],
    ['e2', /\bestradiol\b/, /%|free\s*estradiol/],
    ['shbg', /\bshbg\b|sex\s*horm(?:one)?\.?[-\s]*binding/],
    ['hct', /\bhematocrit\b|\bhct\b/],
    ['hgb', /\bhemoglobin\b|\bhgb\b/, /a1c|glycated|glycosylated|corpuscular|\bmch/],
    ['psa', /\bpsa\b|prostate[-\s]*specific/, /free|%|ratio|velocity/],
    ['lh', /\blh\b|luteinizing/],
    ['fsh', /\bfsh\b|follicle[-\s]*stimulating/],
    ['prolactin', /\bprolactin\b/],
    ['hdl', /\bhdl\b/, /non[-\s]?hdl|ratio|\/\s*hdl|hdl\s*\//],
    ['ldl', /\bldl\b/, /ratio|particle|\/\s*hdl|ldl\s*\/|small|size|pattern/],
    ['trig', /\btriglycerides?\b/],
    ['alt', /\balt\b|\bsgpt\b|alanine\s*amino/],
    ['ast', /\bast\b|\bsgot\b|aspartate\s*amino/],
  ];

  // Unit conversions into the app's default units (only used when the marker still has that unit).
  const CONVERSIONS = {
    totalT: { unit: 'ng/dL', rules: [[/nmol\s*\/\s*l/, 28.84, 'nmol/L']] },
    freeT: { unit: 'pg/mL', rules: [[/pmol\s*\/\s*l/, 1 / 3.467, 'pmol/L'], [/nmol\s*\/\s*l/, 288.4, 'nmol/L'], [/ng\s*\/\s*dl/, 10, 'ng/dL']] },
    e2: { unit: 'pg/mL', rules: [[/pmol\s*\/\s*l/, 1 / 3.671, 'pmol/L']] },
    hgb: { unit: 'g/dL', rules: [[/(^|[^m])g\s*\/\s*l\b/, 0.1, 'g/L']] },
    hdl: { unit: 'mg/dL', rules: [[/mmol\s*\/\s*l/, 38.67, 'mmol/L']] },
    ldl: { unit: 'mg/dL', rules: [[/mmol\s*\/\s*l/, 38.67, 'mmol/L']] },
    trig: { unit: 'mg/dL', rules: [[/mmol\s*\/\s*l/, 88.57, 'mmol/L']] },
  };

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // A number that stands on its own: not glued to letters (so "E2", "B12" or "25-Hydroxy" are skipped),
  // optionally followed by an H/L flag. Accepts "1,050" and "4.5".
  const NUM_RE = /(?<![A-Za-z0-9.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)(?=$|[^A-Za-z0-9-]|-(?![A-Za-z])|[HL](?![A-Za-z]))/g;
  // The result has to sit close to the test name, so a long line like
  // "Tests ordered: Testosterone, Free and Total; ... Panel (14)" isn't read as a result.
  const MAX_GAP = 48;
  const SKIP_LINE = /tests?\s*ordered|^order(?:ed|s)?\b|^ordering\b|^reason\b|^comment|^note\b/i;

  /** Fix common OCR mix-ups inside number-like tokens: O->0, l/I/|->1. */
  function fixOcrDigits(s) {
    return s.replace(/[0-9OolI|][0-9OolI|.,]*/g, (tok) => (/\d/.test(tok) && /[0-9][OolI|]|[OolI|][0-9]/.test(tok) ? tok.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1') : tok));
  }

  /** The first plausible result value in a piece of text, or null. */
  function pickValue(text) {
    const s = fixOcrDigits(text)
      .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, ' ') // dates
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?/gi, ' ') // times
      .replace(/\d+(?:[.,]\d+)?\s*[-–—]\s*\d+(?:[.,]\d+)?/g, ' '); // reference ranges like 264-916
    NUM_RE.lastIndex = 0;
    let m;
    while ((m = NUM_RE.exec(s))) {
      const tok = m[1];
      if (/^0\d$/.test(tok)) continue; // lab/footnote codes like "01"
      let v;
      if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(tok)) v = Number(tok.replace(/,/g, ''));
      else v = Number(tok.replace(',', '.'));
      if (Number.isFinite(v)) return { value: v, index: m.index };
    }
    return null;
  }

  const round1 = (v) => Math.round(v * 10) / 10;

  function convert(id, marker, value, context) {
    if (id === 'hct' && marker.unit === '%' && value > 0 && value < 1) return { value: round1(value * 100), from: 'fraction' };
    const c = CONVERSIONS[id];
    if (!c || marker.unit !== c.unit) return { value, from: null };
    const lower = context.toLowerCase();
    for (const [re, factor, from] of c.rules) {
      if (re.test(lower)) return { value: round1(value * factor), from };
    }
    return { value, from: null };
  }

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const pad = (n) => String(n).padStart(2, '0');

  function findDrawDate(text) {
    const label = '(?:date\\s*(?:and\\s*time\\s*)?collected|collection\\s*date(?:/time)?|collected(?:\\s*on)?|specimen\\s*collected|date\\s*drawn|drawn(?:\\s*on)?|date\\s*of\\s*service|collection)';
    const numeric = new RegExp(`${label}\\D{0,25}?(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{2,4})`, 'i');
    const named = new RegExp(`${label}\\W{0,25}?([a-z]{3,9})\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'i');
    let y, mo, d;
    let m = text.match(numeric);
    if (m) {
      mo = Number(m[1]); d = Number(m[2]); y = Number(m[3]);
      if (y < 100) y += 2000;
    } else if ((m = text.match(named))) {
      mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
      d = Number(m[2]); y = Number(m[3]);
    }
    if (!y || mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000) return null;
    const dt = new Date(y, mo - 1, d);
    if (dt.getMonth() !== mo - 1 || dt > new Date()) return null;
    return `${y}-${pad(mo)}-${pad(d)}`;
  }

  function findLabName(text) {
    if (/quest\s*diagnostics/i.test(text)) return 'Quest Diagnostics';
    if (/labcorp|laboratory\s*corporation\s*of\s*america/i.test(text)) return 'LabCorp';
    return '';
  }

  /**
   * Find lab results in report text.
   * markers: the app's marker list [{id, name, unit}]. Returns
   * { results: [{id, value, line, convertedFrom}], date, lab }.
   */
  function parseLabText(text, markers) {
    const byId = new Map(markers.map((m) => [m.id, m]));
    const patterns = PATTERNS.filter(([id]) => byId.has(id)).map(([id, re, not]) => ({ id, re, not }));
    // Markers the person added themselves match on their name.
    for (const m of markers) {
      if (!PATTERNS.some(([id]) => id === m.id) && m.name.trim().length >= 2) {
        patterns.push({ id: m.id, re: new RegExp(`(?<![a-z0-9])${escapeRe(m.name.trim().toLowerCase())}(?![a-z0-9])`) });
      }
    }

    const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const lineMarker = (lower) => {
      for (const p of patterns) {
        const hit = p.re.exec(lower);
        if (hit && !(p.not && p.not.test(lower))) return { p, end: hit.index + hit[0].length };
      }
      return null;
    };

    const results = [];
    const seen = new Set();
    lines.forEach((line, i) => {
      if (SKIP_LINE.test(line)) return;
      const lower = line.toLowerCase();
      const found = lineMarker(lower);
      if (!found || seen.has(found.p.id)) return;
      const rest = line.slice(found.end);
      let picked = pickValue(rest);
      if (picked && picked.index > MAX_GAP) picked = null;
      let context = rest;
      let source = line;
      // Some reports put the value on the next line (phone portals, OCR of tables).
      if (!picked) {
        for (let j = i + 1; j <= i + 2 && j < lines.length; j++) {
          const next = lines[j];
          if (lineMarker(next.toLowerCase())) break;
          if (!/^[<>≤≥]?\s*=?\s*[0-9OolI]/.test(next)) continue;
          picked = pickValue(next);
          if (picked) { context = `${rest} ${next}`; source = `${line} / ${next}`; break; }
        }
      }
      if (!picked) return;
      const marker = byId.get(found.p.id);
      const { value, from } = convert(found.p.id, marker, picked.value, context);
      seen.add(found.p.id);
      results.push({ id: found.p.id, value, line: source, convertedFrom: from });
    });

    return { results, date: findDrawDate(text), lab: findLabName(text) };
  }

  /* ---------------------------------------------------------------------
     Getting text out of files
     --------------------------------------------------------------------- */
  const scriptPromises = {};
  function loadScript(src, integrity) {
    if (!scriptPromises[src]) {
      scriptPromises[src] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
        s.onload = resolve;
        s.onerror = () => { delete scriptPromises[src]; reject(new Error('Could not download the reader. Check your internet connection and try again.')); };
        document.head.appendChild(s);
      });
    }
    return scriptPromises[src];
  }

  let pdfjsPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = import(PDFJS_URL)
        .then((lib) => { lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL; return lib; })
        .catch((err) => { pdfjsPromise = null; throw new Error(`Could not download the PDF reader. Check your internet connection and try again. (${err.message})`); });
    }
    return pdfjsPromise;
  }

  async function decodeImage(file) {
    if ('createImageBitmap' in root) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } catch {
      throw new Error("Couldn't open that image. Try a JPG or PNG, or a screenshot of the report.");
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  /** Draws an image onto a canvas sized for OCR, in grayscale. */
  function toOcrCanvas(source, w, h) {
    const long = Math.max(w, h);
    let scale = Math.min(1, MAX_SIDE / long);
    if (long < 1400) scale = Math.min(2, 1800 / long); // small screenshots read better a bit larger
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.filter = 'grayscale(1) contrast(1.15)';
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function ocr(canvases, onProgress) {
    onProgress({ message: 'Downloading the reader (first time only)…', progress: null });
    await loadScript(TESSERACT_URL, TESSERACT_SRI);
    let page = 0;
    const total = canvases.length;
    const worker = await root.Tesseract.createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          onProgress({ message: total > 1 ? `Reading page ${page} of ${total}…` : 'Reading the report…', progress: m.progress });
        } else if (/load|initializ/.test(m.status)) {
          onProgress({ message: 'Getting the reader ready (first time can take a minute)…', progress: null });
        }
      },
    });
    try {
      // Treat the page as one block so table rows stay on one line (name, value, range).
      await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      const parts = [];
      for (const c of canvases) {
        page++;
        const { data } = await worker.recognize(c);
        parts.push(data.text || '');
      }
      return parts.join('\n');
    } finally {
      worker.terminate();
    }
  }

  /** Rebuilds the lines of a PDF page from its positioned text pieces. */
  function pdfPageLines(items) {
    const pieces = items
      .filter((it) => it.str && it.str.trim())
      .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.transform[3]) || it.height || 10 }))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const p of pieces) {
      const line = lines.find((l) => Math.abs(l.y - p.y) <= Math.max(2, Math.min(l.h, p.h) * 0.45));
      if (line) line.pieces.push(p);
      else lines.push({ y: p.y, h: p.h, pieces: [p] });
    }
    return lines
      .sort((a, b) => b.y - a.y)
      .map((l) => {
        const ps = l.pieces.sort((a, b) => a.x - b.x);
        let out = '';
        let end = null;
        for (const p of ps) {
          if (end != null && p.x - end > 0.8) out += ' ';
          out += p.str;
          end = p.x + p.w;
        }
        return out;
      });
  }

  async function readPdf(file, onProgress) {
    onProgress({ message: 'Opening the PDF…', progress: null });
    const pdfjs = await loadPdfjs();
    let pdf;
    try {
      pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    } catch (err) {
      throw new Error(/password/i.test(err.message) ? 'That PDF is password-protected. Open it, take a screenshot, and use the screenshot instead.' : "Couldn't open that PDF.");
    }
    const pages = Math.min(pdf.numPages, MAX_PAGES);
    const texts = [];
    for (let n = 1; n <= pages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      texts.push(pdfPageLines(content.items).join('\n'));
    }
    let text = texts.join('\n');
    if (text.replace(/\s/g, '').length >= 40) return { text, method: 'pdf' };

    // No text layer: it's a scan. Render the pages and OCR them.
    const canvases = [];
    for (let n = 1; n <= pages; n++) {
      onProgress({ message: `Preparing page ${n} of ${pages}…`, progress: null });
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, MAX_SIDE / Math.max(base.width, base.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      canvases.push(toOcrCanvas(canvas, canvas.width, canvas.height));
    }
    text = await ocr(canvases, onProgress);
    return { text, method: 'ocr' };
  }

  async function readImage(file, onProgress) {
    onProgress({ message: 'Opening the image…', progress: null });
    const img = await decodeImage(file);
    const w = img.width || img.naturalWidth;
    const h = img.height || img.naturalHeight;
    const canvas = toOcrCanvas(img, w, h);
    if (img.close) img.close();
    const text = await ocr([canvas], onProgress);
    return { text, method: 'ocr' };
  }

  /**
   * Reads a lab report file. onProgress({message, progress 0..1 | null}).
   * Resolves to { text, method, results, date, lab }.
   */
  async function readLabReport(file, markers, onProgress = () => {}) {
    if (!file) throw new Error('No file chosen.');
    if (file.size > MAX_BYTES) throw new Error('That file is too big (over 30 MB).');
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    const isImage = (file.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(file.name || '');
    if (!isPdf && !isImage) throw new Error('Choose a photo, a screenshot or a PDF of your lab report.');
    const { text, method } = isPdf ? await readPdf(file, onProgress) : await readImage(file, onProgress);
    return { text, method, ...parseLabText(text, markers) };
  }

  root.LabReader = { readLabReport, parseLabText, pickValue, findDrawDate };
})(typeof window !== 'undefined' ? window : globalThis);
