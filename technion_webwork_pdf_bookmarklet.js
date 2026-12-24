// ============================================================================
// READABLE & COMMENTED SOURCE CODE
// ============================================================================
/**
 * Technion WeBWorK -> Offline Practice PDF Bookmarklet
 * Verified for Google Chrome, Mozilla Firefox, and Apple Safari (macOS, iPadOS, iOS)
 *
 * Features:
 *  - Works from either a Homework Set Overview page or any individual Problem page
 *  - Filters out 6-digit Technion course codes in breadcrumbs by verifying set path prefix
 *  - Reuses your active Moodle LTI / WeBWorK session key automatically
 *  - Fetches all problems in parallel (with showOldAnswers=1) and extracts statements & plots
 *  - Converts <input>, MathQuill fields, <select>, and radio/checkboxes into write-in boxes
 *  - Non-destructively toggles between blank answer boxes and saved student answers
 *  - Bulletproof MathJax v2 & v3 rendering (supports script[type="math/tex"] and \(...\))
 *  - Zero #, %, or \ characters in URI (immune to Safari NSURL & iCloud Sync mangling)
 *  - Fixes Firefox & Safari multi-page print pagination & Hebrew/English BiDi alignment
 */

(function () {
  var existingRoot = document.getElementById('ww-pdf-root');
  if (existingRoot) {
    existingRoot.remove();
    var existingStyle = document.getElementById('ww-pdf-style');
    if (existingStyle) existingStyle.remove();
    Array.from(document.body.children).forEach(function (el) {
      el.classList.remove('ww-pdf-hidden-orig');
    });
    return;
  }

  var BS = String.fromCharCode(92);
  var PC = String.fromCharCode(37);
  var BALLOT_EMPTY = String.fromCharCode(9744) + ' ';
  var BALLOT_CHECKED = String.fromCharCode(9745) + ' ';
  var HEB_CHOOSE = String.fromCharCode(1504, 1488, 32, 1500, 1489, 1495, 1493, 1512);
  var HEB_PICK = String.fromCharCode(1489, 1495, 1512);

  /* 1. Discover problem URLs belonging to the current Homework Set */
  function findProblemLinks() {
    var curParts = window.location.pathname.split('/').filter(Boolean);
    var setPrefixParts = curParts.length >= 3 ? curParts.slice(0, 3) : curParts;
    var setPrefix = '/' + setPrefixParts.join('/') + '/';

    var anchors = Array.from(document.querySelectorAll('a[href]'));
    var seen = new Set();
    var results = [];

    anchors.forEach(function (a) {
      var href = a.getAttribute('href') || '';
      if (!href || href.indexOf('javascript:') === 0) return;
      var url;
      try {
        url = new URL(href, window.location.href);
      } catch (e) {
        return;
      }
      if (url.pathname.indexOf(setPrefix) !== 0) return;
      if (url.pathname.indexOf('hardcopy') !== -1) return;

      var pathParts = url.pathname.split('/').filter(Boolean);
      if (pathParts.length !== setPrefixParts.length + 1) return;

      var lastPart = pathParts[pathParts.length - 1] || '';
      if (!/^[0-9]+$/.test(lastPart)) return;

      var num = parseInt(lastPart, 10);
      if (num < 1 || num > 500) return;

      var cleanKey = url.origin + url.pathname;
      if (!seen.has(cleanKey)) {
        seen.add(cleanKey);
        results.push({ num: num, url: url.href });
      }
    });

    results.sort(function (a, b) {
      return a.num - b.num;
    });
    return results;
  }

  var links = findProblemLinks();
  if (links.length === 0) {
    var currentParts = window.location.pathname.split('/').filter(Boolean);
    var last = currentParts[currentParts.length - 1] || '1';
    if (document.querySelector('.problem-content, .problem-main-form, [id="problem_body"]')) {
      links = [{ num: parseInt(last, 10) || 1, url: window.location.href }];
    } else {
      var wwFrame = document.querySelector('iframe[src*="webwork"], iframe[src*="/webwork2/"]');
      if (wwFrame && wwFrame.src) {
        window.location.href = wwFrame.src;
        return;
      }
      alert('WeBWorK PDF Exporter: Open a WeBWorK Homework Set or Problem page first. On Android Chrome, stay on the WeBWorK tab and run this bookmarklet from the Address Bar (do not open it from the Bookmarks menu).');
      return;
    }
  }

  /* 2. Inject cross-browser screen & print CSS (Safari/Firefox-safe block layout, zero hash, percent, or backslash symbols) */
  var style = document.createElement('style');
  style.id = 'ww-pdf-style';
  style.textContent = [
    '@page { size: A4 portrait; margin: 8mm; }',
    '.ww-pdf-hidden-orig { display: none !important; }',
    '.ww-pdf-root { font-family: system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; color: rgb(20, 24, 31); background: rgb(248, 250, 252); min-height: 100vh; padding: 0 0 48px 0; display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
    '.ww-pdf-toolbar { position: sticky; top: 0; z-index: 99999; background: rgb(15, 23, 42); color: white; padding: 12px 24px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.18); direction: ltr; }',
    '.ww-pdf-toolbar-title { font-weight: 600; font-size: 15px; }',
    '.ww-pdf-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; font-size: 13px; }',
    '.ww-pdf-controls label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; -webkit-user-select: none; user-select: none; color: rgb(226, 232, 240); }',
    '.ww-pdf-btn { border: none; border-radius: 6px; padding: 7px 14px; font-size: 13px; font-weight: 600; cursor: pointer; -webkit-appearance: none; appearance: none; }',
    '.ww-pdf-btn-primary { background: rgb(37, 99, 235); color: white; }',
    '.ww-pdf-btn-secondary { background: rgb(51, 65, 85); color: white; }',
    '.ww-pdf-sheet { max-width: 820px; margin: 24px auto; padding: 0 20px; display: block; }',
    '.ww-pdf-header { border-bottom: 2px solid rgb(30, 41, 59); padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: baseline; direction: ltr; }',
    '.ww-pdf-header h1 { font-size: 20px; margin: 0; color: rgb(15, 23, 42); }',
    '.ww-pdf-header span { font-size: 13px; color: rgb(100, 116, 139); }',
    '.ww-pdf-card { background: white; border: 1px solid rgb(203, 213, 225); border-radius: 8px; padding: 18px 22px; margin-bottom: 18px; -webkit-column-break-inside: avoid; break-inside: avoid; page-break-inside: avoid; display: block; }',
    '.ww-pdf-card-head { font-weight: 700; font-size: 14px; color: rgb(30, 41, 59); border-bottom: 1px solid rgb(226, 232, 240); padding-bottom: 6px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: baseline; direction: ltr; }',
    '.ww-pdf-card-set { font-weight: 400; font-size: 12px; color: rgb(100, 116, 139); }',
    '.ww-pdf-body { font-size: 14px; line-height: 1.55; overflow-x: visible; overflow-wrap: break-word; }',
    '.ww-pdf-body p { margin: 6px 0; }',
    '.ww-pdf-body mjx-container[display="true"], .ww-pdf-body .MathJax_Display { margin: 6px 0 !important; }',
    '.ww-pdf-body img { max-width: min(520px, 100PCT); height: auto; display: block; margin: 10px 0; break-inside: avoid; page-break-inside: avoid; }',
    '.ww-pdf-body table { max-width: 100PCT; border-collapse: collapse; }',
    '.ww-pdf-body tr, .ww-pdf-body .MathJax_Display, .ww-pdf-body mjx-container, .ww-scratchpad { break-inside: avoid; page-break-inside: avoid; }',
    '.ww-ans-box { display: inline-block; box-sizing: border-box; min-width: 88px; max-width: 100PCT; min-height: 24px; padding: 2px 8px; margin: 2px 3px; border: 1.5px solid rgb(71, 85, 105); border-radius: 4px; background: rgb(248, 250, 252); vertical-align: middle; font-family: ui-monospace, monospace; font-size: 13px; line-height: 1.45; text-align: start; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }',
    '.ww-ans-sm { min-width: 52px; min-height: 20px; padding: 1px 6px; margin: 1px 2px; }',
    '.ww-ans-wide { min-width: min(260px, 100PCT); }',
    '.ww-ans-multiline { display: block; width: 100PCT; min-height: 88px; padding: 8px 10px; margin: 6px 0; font-family: inherit; white-space: pre-wrap; }',
    '.ww-ans-select { font-family: inherit; }',
    '.ww-ans-list { display: block; box-sizing: border-box; max-width: 100PCT; margin: 6px 0; padding: 6px 10px; border: 1px solid rgb(203, 213, 225); border-radius: 6px; background: rgb(248, 250, 252); font-family: inherit; font-size: 13px; line-height: 1.45; text-align: start; overflow-wrap: anywhere; break-inside: avoid; page-break-inside: avoid; }',
    '.ww-ans-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 16px; }',
    '.ww-ans-opt { display: block; padding: 1px 0; }',
    '.ww-pdf-body .d-inline { display: inline !important; }',
    '.ww-pdf-body mjx-container:not([display="true"]) mjx-break[newline] { display: none !important; }',
    '.ww-ans-choice { display: inline-block; vertical-align: middle; line-height: 1; }',
    '.ww-ans-blank-prompt { display: none !important; }',
    '.ww-ans-text { display: inline !important; }',
    '.ww-hide-saved .ww-ans-text { display: none !important; }',
    '.ww-hide-saved .ww-ans-blank-prompt { display: inline !important; }',
    '.ww-scratchpad { display: none; box-sizing: border-box; margin-top: 12px; height: 110px; border: 1px dashed rgb(148, 163, 184); border-radius: 6px; padding: 6px 10px; font-size: 11px; color: rgb(148, 163, 184); direction: ltr; }',
    '.ww-show-scratch .ww-scratchpad { display: block; }',
    '.ww-card-tall { -webkit-column-break-inside: auto !important; break-inside: auto !important; page-break-inside: auto !important; }',
    '.ww-one-per-page .ww-pdf-card { display: flex; flex-direction: column; box-sizing: border-box; width: auto; height: auto; min-height: 0; aspect-ratio: 100 / 140; }',
    '.ww-one-per-page .ww-pdf-card.ww-card-tall { display: block !important; aspect-ratio: auto !important; }',
    '.ww-one-per-page .ww-pdf-card-head, .ww-one-per-page .ww-pdf-body { flex: 0 0 auto; }',
    '.ww-one-per-page .ww-scratchpad { display: block; flex: 1 1 auto; height: auto; min-height: 64px; }',
    '.ww-one-per-page .ww-pdf-card.ww-card-tall .ww-scratchpad { height: var(--ww-sp-h, 180px); min-height: 0; }',
    '.MathJax, .MathJax_Display, .MathJax_CHTML, .MathJax_SVG, mjx-container, .ww-tex-wrap { direction: ltr !important; unicode-bidi: isolate; }',
    '@media print {',
    '  html, body { background: white !important; display: block !important; height: auto !important; overflow: visible !important; position: static !important; margin: 0 !important; padding: 0 !important; }',
    '  .ww-pdf-toolbar { display: none !important; }',
    '  .ww-pdf-root { background: white !important; padding: 0 !important; min-height: 0 !important; display: block !important; }',
    '  .ww-pdf-sheet { max-width: none !important; margin: 0 !important; padding: 0 !important; display: block !important; }',
    '  .ww-pdf-card { border: 1px solid rgb(180, 190, 200) !important; box-shadow: none !important; margin-bottom: 14px !important; -webkit-column-break-inside: avoid !important; break-inside: avoid !important; page-break-inside: avoid !important; }',
    '  .ww-pdf-card.ww-card-tall { -webkit-column-break-inside: auto !important; break-inside: auto !important; page-break-inside: auto !important; }',
    '  .ww-one-per-page .ww-pdf-header { display: none !important; }',
    '  .ww-one-per-page .ww-pdf-card { display: flex !important; flex-direction: column !important; box-sizing: border-box !important; width: auto !important; height: auto !important; min-height: 0 !important; aspect-ratio: 100 / 140 !important; margin: 0 !important; page-break-after: always !important; break-after: page !important; }',
    '  .ww-one-per-page .ww-pdf-card.ww-card-tall { display: block !important; aspect-ratio: auto !important; }',
    '  .ww-one-per-page .ww-pdf-card:last-child { page-break-after: auto !important; break-after: auto !important; }',
    '  .ww-one-per-page .ww-scratchpad { display: block !important; flex: 1 1 auto !important; height: auto !important; min-height: 64px !important; }',
    '  .ww-one-per-page .ww-pdf-card.ww-card-tall .ww-scratchpad { height: var(--ww-sp-h, 180px) !important; min-height: 0 !important; }',
    '}'
  ].join(' ').replace(/PCT/g, PC);
  document.head.appendChild(style);

  /* 3. Hide original children without hiding MathJax SVG glyph caches (SVGAnimatedString-safe) */
  var origChildren = Array.from(document.body.children);
  origChildren.forEach(function (el) {
    var sig = (el.id || '') + ' ' + (el.getAttribute('class') || '');
    if (/MathJax|MJX/i.test(sig)) return;
    el.classList.add('ww-pdf-hidden-orig');
  });

  var root = document.createElement('div');
  root.id = 'ww-pdf-root';
  root.className = 'ww-pdf-root ww-hide-saved tex2jax_process';

  var setTitle = (document.title || 'WeBWorK Practice Sheet').replace(/^WeBWorK *:? */i, '');
  root.innerHTML = [
    '<div class="ww-pdf-toolbar">',
    '  <div class="ww-pdf-toolbar-title" id="ww-pdf-status">Fetching ' + links.length + ' problems...</div>',
    '  <div class="ww-pdf-controls">',
    '    <label><input type="checkbox" id="ww-chk-blank"> Show saved answers</label>',
    '    <label><input type="checkbox" id="ww-chk-scratch"> Add scratchpad space</label>',
    '    <label><input type="checkbox" id="ww-chk-onepage"> 1 problem per page</label>',
    '    <button class="ww-pdf-btn ww-pdf-btn-primary" id="ww-btn-print">Print / Save PDF</button>',
    '    <button class="ww-pdf-btn ww-pdf-btn-secondary" id="ww-btn-close">Back to WeBWorK</button>',
    '  </div>',
    '</div>',
    '<div class="ww-pdf-sheet">',
    '  <div class="ww-pdf-header">',
    '    <h1>' + setTitle + '</h1>',
    '    <span>Offline Practice Sheet (' + links.length + ' Problems)</span>',
    '  </div>',
    '  <div id="ww-pdf-list" class="tex2jax_process"></div>',
    '</div>'
  ].join('');
  document.body.appendChild(root);

  var blankChk = document.getElementById('ww-chk-blank');
  var scratchChk = document.getElementById('ww-chk-scratch');
  var onePageChk = document.getElementById('ww-chk-onepage');

  function updateTallCards() {
    if (!document.body.contains(root)) return;
    var onePage = root.classList.contains('ww-one-per-page');
    var hasScratch = onePage || root.classList.contains('ww-show-scratch');
    var minScratchMm = onePage ? 26 : (hasScratch ? 34 : 0);
    var pageMm = 270;
    Array.from(root.querySelectorAll('.ww-pdf-card')).forEach(function (card) {
      var w = card.offsetWidth || 740;
      var head = card.querySelector('.ww-pdf-card-head');
      var body = card.querySelector('.ww-pdf-body');
      var contentPx = (head ? head.offsetHeight : 0) + (body ? body.offsetHeight : 0) + 42;
      var contentMm = (contentPx / w) * 194;
      var isTall = contentMm + minScratchMm > pageMm;
      card.classList.toggle('ww-card-tall', isTall);
      if (isTall && onePage) {
        var usedLastMm = contentMm - Math.floor(contentMm / pageMm) * pageMm;
        var availMm = Math.floor(pageMm - usedLastMm - 8);
        card.style.setProperty('--ww-sp-h', (availMm >= 40 ? availMm : 256) + 'mm');
      } else {
        card.style.removeProperty('--ww-sp-h');
      }
    });
  }

  blankChk.addEventListener('change', function (e) {
    root.classList.toggle('ww-hide-saved', !e.target.checked);
    updateTallCards();
  });
  scratchChk.addEventListener('change', function (e) {
    root.classList.toggle('ww-show-scratch', e.target.checked);
    if (!e.target.checked && onePageChk.checked) {
      onePageChk.checked = false;
      root.classList.remove('ww-one-per-page');
    }
    updateTallCards();
  });
  onePageChk.addEventListener('change', function (e) {
    root.classList.toggle('ww-one-per-page', e.target.checked);
    if (e.target.checked && !scratchChk.checked) {
      scratchChk.checked = true;
      root.classList.add('ww-show-scratch');
    }
    updateTallCards();
  });
  window.addEventListener('beforeprint', updateTallCards);
  document.getElementById('ww-btn-print').addEventListener('click', function () {
    updateTallCards();
    window.print();
  });
  document.getElementById('ww-btn-close').addEventListener('click', function () {
    window.removeEventListener('beforeprint', updateTallCards);
    root.remove();
    style.remove();
    origChildren.forEach(function (el) {
      el.classList.remove('ww-pdf-hidden-orig');
    });
  });

  /* 4. Transform interactive inputs and normalize math markup inside a cloned problem node */
  function cleanProblemDOM(doc, baseUrl) {
    var container =
      doc.querySelector('.problem-content') ||
      doc.getElementById('problem_body') ||
      doc.querySelector('.problem-main-form') ||
      doc.querySelector('[id*="problem"]');

    if (!container) return null;
    var clone = document.importNode(container, true);

    /* Remove buttons, feedback panels, and attempt result tables (keep hidden inputs until answers are read) */
    var junkSelectors = [
      'input[type="submit"]',
      'input[type="button"]',
      'button',
      '.submit-buttons-container',
      '.problem-Batteries',
      '.showMeAnotherBox',
      '.AuthorComment',
      '.pg-editor-link',
      '.MathJax_Preview',
      '.attemptResults',
      '.attemptResultsSummary',
      '[id="attemptResults"]',
      '.resultsSummary',
      '.problem-feedback',
      '.feedback',
      '.answerComments',
      '[id="answerComment"]',
      '.alert',
      '.gwIncorrectAnswer',
      '.gwCorrectAnswer',
      '.ans-message'
    ];
    clone.querySelectorAll(junkSelectors.join(',')).forEach(function (el) {
      el.remove();
    });

    /* Convert <script type="math/tex"> into dual-compatible wrapper spans carrying data-tex */
    clone.querySelectorAll('script[type*="math/tex"]').forEach(function (sc) {
      var tex = (sc.textContent || sc.innerText || '').trim();
      var isDisplay = (sc.getAttribute('type') || '').indexOf('mode=display') !== -1;
      var wrap = document.createElement(isDisplay ? 'div' : 'span');
      wrap.className = 'math-tex tex2jax_process ww-tex-wrap';
      wrap.setAttribute('data-tex', tex);
      wrap.setAttribute('data-display', isDisplay ? '1' : '0');
      wrap.textContent = isDisplay ? BS + '[' + tex + BS + ']' : BS + '(' + tex + BS + ')';
      sc.replaceWith(wrap);
    });

    clone.querySelectorAll('img[src]').forEach(function (img) {
      try {
        img.src = new URL(img.getAttribute('src'), baseUrl).href;
      } catch (e) {}
    });

    /* Helper: resolve saved answer from an input, its attributes, or paired MaThQuIlL hidden input */
    function resolveAnswerVal(el) {
      var val = el.value || el.getAttribute('value') || (el.tagName === 'TEXTAREA' ? el.textContent : '') || '';
      var name = el.getAttribute('name') || el.id || '';
      if (!val && name) {
        var mqHidden = clone.querySelector('input[name="MaThQuIlL_' + name + '"], input[id="MaThQuIlL_' + name + '"]');
        if (mqHidden) {
          val = mqHidden.value || mqHidden.getAttribute('value') || '';
        }
      }
      return val;
    }

    /* Process MathQuill editable fields (if already rendered on the live page) */
    clone.querySelectorAll('.mq-editable-field').forEach(function (mq) {
      var inp = mq.querySelector('input');
      var val = inp ? resolveAnswerVal(inp) : '';
      if (!val) {
        var rootBlock = mq.querySelector('.mq-root-block');
        if (rootBlock) val = (rootBlock.textContent || '').trim();
      }
      var box = document.createElement('span');
      box.className = 'ww-ans-box';
      box.setAttribute('dir', 'ltr');
      var inner = document.createElement('span');
      inner.className = 'ww-ans-text';
      inner.textContent = val;
      box.appendChild(inner);
      mq.replaceWith(box);
    });

    /* Process standard text/number inputs & textareas */
    clone.querySelectorAll('input[type="text"], input[type="number"], input:not([type]), textarea').forEach(function (inp) {
      var isArea = inp.tagName === 'TEXTAREA';
      var box = document.createElement(isArea ? 'div' : 'span');
      var sz = parseInt(inp.getAttribute('size'), 10) || 0;
      box.className = isArea
        ? 'ww-ans-box ww-ans-multiline'
        : (sz > 0 && sz <= 8 ? 'ww-ans-box ww-ans-sm' : (sz >= 28 ? 'ww-ans-box ww-ans-wide' : 'ww-ans-box'));
      box.setAttribute('dir', isArea ? 'auto' : 'ltr');
      if (isArea) {
        var rows = parseInt(inp.getAttribute('rows'), 10) || 0;
        if (rows > 2) box.style.minHeight = Math.min(rows * 24, 240) + 'px';
      }
      var val = resolveAnswerVal(inp);
      var inner = document.createElement('span');
      inner.className = 'ww-ans-text';
      inner.textContent = val;
      box.appendChild(inner);
      inp.replaceWith(box);
    });

    /* Now safe to remove remaining hidden inputs and codeshard elements */
    clone.querySelectorAll('input[type="hidden"], .codeshard').forEach(function (el) {
      el.remove();
    });

    /* Process dropdown select boxes (inline pill for short lists, stacked/2-col ballot list for long/many options) */
    clone.querySelectorAll('select').forEach(function (sel) {
      var selectedText = '';
      var allOpts = [];
      Array.from(sel.querySelectorAll('option')).forEach(function (opt) {
        var txt = (opt.textContent || '').trim();
        if (!txt || /^[?]+$/.test(txt) || txt === HEB_CHOOSE || txt === HEB_PICK || /^(--+|choose|select)$/i.test(txt)) return;
        allOpts.push(txt);
        if (opt.selected || opt.hasAttribute('selected')) {
          selectedText = txt;
        }
      });
      var joined = allOpts.join(' / ') || 'Select';
      var maxOptLen = allOpts.reduce(function (m, t) { return Math.max(m, t.length); }, 0);
      var isLongSelect = (allOpts.length > 4 && joined.length > 45) || maxOptLen > 22 || joined.length > 60;
      if (isLongSelect) {
        var list = document.createElement('div');
        list.className = (allOpts.length >= 5 && maxOptLen <= 36) ? 'ww-ans-list ww-ans-grid' : 'ww-ans-list';
        list.setAttribute('dir', 'auto');
        allOpts.forEach(function (txt) {
          var row = document.createElement('div');
          row.className = 'ww-ans-opt';
          row.setAttribute('dir', 'auto');
          var blankItem = document.createElement('span');
          blankItem.className = 'ww-ans-blank-prompt';
          blankItem.textContent = BALLOT_EMPTY + txt;
          var savedItem = document.createElement('span');
          savedItem.className = 'ww-ans-text';
          savedItem.textContent = (txt === selectedText ? BALLOT_CHECKED : BALLOT_EMPTY) + txt;
          row.appendChild(blankItem);
          row.appendChild(savedItem);
          list.appendChild(row);
        });
        sel.replaceWith(list);
      } else {
        var box = document.createElement('span');
        box.className = 'ww-ans-box ww-ans-select';
        box.setAttribute('dir', 'auto');
        var blankPrompt = document.createElement('span');
        blankPrompt.className = 'ww-ans-blank-prompt';
        blankPrompt.textContent = '[ ' + joined + ' ]';
        box.appendChild(blankPrompt);
        var savedText = document.createElement('span');
        savedText.className = 'ww-ans-text';
        savedText.textContent = selectedText || blankPrompt.textContent;
        box.appendChild(savedText);
        sel.replaceWith(box);
      }
    });

    /* Process radio buttons and checkboxes */
    clone.querySelectorAll('input[type="radio"], input[type="checkbox"]').forEach(function (rc) {
      var isChecked = rc.checked || rc.hasAttribute('checked');
      var wrap = document.createElement('span');
      wrap.className = 'ww-ans-choice';
      wrap.style.fontSize = '16px';

      var blankSym = document.createElement('span');
      blankSym.className = 'ww-ans-blank-prompt';
      blankSym.textContent = BALLOT_EMPTY;

      var savedSym = document.createElement('span');
      savedSym.className = 'ww-ans-text';
      savedSym.textContent = isChecked ? BALLOT_CHECKED : BALLOT_EMPTY;

      wrap.appendChild(blankSym);
      wrap.appendChild(savedSym);
      rc.replaceWith(wrap);
    });

    clone.querySelectorAll('p, div, td, li').forEach(function (p) {
      if (!p.getAttribute('dir')) p.setAttribute('dir', 'auto');
    });

    return clone;
  }

  /* 5. Load MathJax (if started from Set Overview) and typeset all formulas (MathJax v2 & v3) */
  function isMathJaxReady() {
    if (!window.MathJax) return false;
    if (window.MathJax.typesetPromise) return true;
    if (window.MathJax.Hub && window.MathJax.Hub.Queue) return true;
    return false;
  }

  function restoreScriptTags(targetEl) {
    targetEl.querySelectorAll('.ww-tex-wrap[data-tex]').forEach(function (w) {
      var s = document.createElement('script');
      s.type = w.getAttribute('data-display') === '1' ? 'math/tex; mode=display' : 'math/tex';
      s.text = w.getAttribute('data-tex') || '';
      w.replaceWith(s);
    });
  }

  function runTypeset(targetEl, onDone) {
    if (!window.MathJax) {
      onDone();
      return;
    }
    /* MathJax v3 branch */
    if (window.MathJax.typesetPromise) {
      var startPromise =
        window.MathJax.startup && window.MathJax.startup.promise
          ? window.MathJax.startup.promise
          : Promise.resolve();
      startPromise
        .then(function () {
          if (window.MathJax.texReset) window.MathJax.texReset();
          if (window.MathJax.typesetClear) window.MathJax.typesetClear([targetEl]);
          return window.MathJax.typesetPromise([targetEl]);
        })
        .then(function () {
          if (!targetEl.querySelector('mjx-container') && targetEl.querySelector('.ww-tex-wrap[data-tex]')) {
            restoreScriptTags(targetEl);
            return window.MathJax.typesetPromise([targetEl]);
          }
        })
        .then(onDone)
        .catch(onDone);
      return;
    }
    /* MathJax v2 branch: restore native <script type="math/tex"> so TeX input jax processes them directly */
    if (window.MathJax.Hub && window.MathJax.Hub.Queue) {
      restoreScriptTags(targetEl);
      window.MathJax.Hub.Queue(['Typeset', window.MathJax.Hub, targetEl]);
      window.MathJax.Hub.Queue(onDone);
      return;
    }
    onDone();
  }

  function ensureMathJaxAndTypeset(sampleDoc, targetEl, onDone) {
    if (isMathJaxReady()) {
      runTypeset(targetEl, onDone);
      return;
    }

    if (sampleDoc) {
      sampleDoc.querySelectorAll('script[type="text/x-mathjax-config"]').forEach(function (cfg) {
        var sc = document.createElement('script');
        sc.type = 'text/x-mathjax-config';
        sc.text = cfg.textContent || '';
        document.head.appendChild(sc);
      });

      var allScripts = Array.from(sampleDoc.querySelectorAll('script[src]'));
      var configScript = allScripts.find(function (s) {
        return /mathjax-config/i.test(s.getAttribute('src') || '');
      });
      var engineScript = allScripts.find(function (s) {
        var src = s.getAttribute('src') || '';
        return !/mathjax-config/i.test(src) && /MathJax[.]js|tex-chtml|tex-mml|tex-svg/i.test(src);
      });

      function loadEngine() {
        var es = document.createElement('script');
        if (engineScript) {
          es.src = new URL(engineScript.getAttribute('src'), window.location.href).href;
        } else {
          es.src = '/webwork2_files/mathjax/MathJax.js?config=TeX-MML-AM_HTMLorMML-full';
        }
        document.head.appendChild(es);
      }

      if (configScript) {
        var cs = document.createElement('script');
        cs.src = new URL(configScript.getAttribute('src'), window.location.href).href;
        cs.onload = loadEngine;
        cs.onerror = loadEngine;
        document.head.appendChild(cs);
      } else {
        loadEngine();
      }
    }

    var attempts = 0;
    var timer = setInterval(function () {
      attempts++;
      if (isMathJaxReady()) {
        clearInterval(timer);
        runTypeset(targetEl, onDone);
      } else if (attempts > 80) {
        clearInterval(timer);
        onDone();
      }
    }, 100);
  }

  /* 6. Fetch all problems in parallel (requesting old answers) and render cards */
  var listEl = document.getElementById('ww-pdf-list');
  var statusEl = document.getElementById('ww-pdf-status');
  var firstParsedDoc = null;

  Promise.all(
    links.map(function (item) {
      var fetchUrl = item.url;
      try {
        var u = new URL(item.url, window.location.href);
        u.searchParams.set('showOldAnswers', '1');
        fetchUrl = u.href;
      } catch (e) {}
      return fetch(fetchUrl, { credentials: 'include' })
        .then(function (res) { return res.text(); })
        .then(function (html) {
          var parser = new DOMParser();
          var doc = parser.parseFromString(html, 'text/html');
          if (!firstParsedDoc) firstParsedDoc = doc;
          return { num: item.num, url: item.url, doc: doc };
        })
        .catch(function () {
          return { num: item.num, url: item.url, doc: null };
        });
    })
  ).then(function (items) {
    items.forEach(function (item) {
      var card = document.createElement('div');
      card.className = 'ww-pdf-card';

      var head = document.createElement('div');
      head.className = 'ww-pdf-card-head';
      head.innerHTML = '<span>Problem ' + item.num + '</span><span class="ww-pdf-card-set">' + setTitle + '</span>';
      card.appendChild(head);

      var body = document.createElement('div');
      body.className = 'ww-pdf-body';

      var cleaned = item.doc ? cleanProblemDOM(item.doc, item.url) : null;
      if (cleaned) {
        body.appendChild(cleaned);
      } else {
        body.textContent = 'Could not extract problem content for Problem ' + item.num + '.';
      }
      card.appendChild(body);

      var scratch = document.createElement('div');
      scratch.className = 'ww-scratchpad';
      scratch.textContent = 'Notes / Work:';
      card.appendChild(scratch);

      listEl.appendChild(card);
    });

    statusEl.textContent = 'Rendering LaTeX formulas...';
    ensureMathJaxAndTypeset(firstParsedDoc, listEl, function () {
      updateTallCards();
      statusEl.textContent = 'Ready (' + items.length + ' problems loaded)';
    });
  });
})();
