(function () {
  'use strict';
  var D = window.DATA, E = window.ENGINE;
  var $ = function (id) { return document.getElementById(id); };
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var ROUTE = { auto: 'sends itself', review: 'owner approves', human: 'owner only' };
  var A = Object.assign({}, D.ASSUMPTIONS), MODES = {};
  function opt() { return { assumptions: A, modes: MODES }; }
  var ALL_SETS = [['TUNED', 'Tuned'], ['HELDOUT', 'Held out'], ['FOUND', 'Found in review'], ['FRESH', 'Fresh']];
  var log = [], paused = false;
  function record(event, r, actor) { E.logEntry(log, event, r, actor); renderAudit(); }
  function redHTML(s) { return esc(s).replace(/\[([A-Z ]+) removed\]/g, function (m, t) { return '<span class="gone">' + (t === 'POSSIBLE SECRET' ? 'possible secret' : t) + ' removed</span>'; }); }
  /* DOM builders for the two panels that show viewer-typed text: nothing typed goes through innerHTML. */
  function T(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function redFrag(str) {
    var f = document.createDocumentFragment(), re = /\[([A-Z ]+) removed\]/g, last = 0, m;
    while ((m = re.exec(str))) {
      if (m.index > last) f.appendChild(document.createTextNode(str.slice(last, m.index)));
      f.appendChild(T('span', 'gone', (m[1] === 'POSSIBLE SECRET' ? 'possible secret' : m[1]) + ' removed')); last = re.lastIndex;
    }
    if (last < str.length) f.appendChild(document.createTextNode(str.slice(last)));
    return f;
  }
  function chipsEl(r) {
    var d = T('div', 'chips');
    function add(t, c) { d.appendChild(T('span', 'chip' + (c ? ' ' + c : ''), t)); }
    add(r.intentLabel); add(r.priority + ' → ' + r.owner); add(ROUTE[r.route], r.route); add(r.cls, r.cls === 'Internal' ? '' : 'bad');
    add('first response: ' + (r.sla || 'no target on this plan')); return d;
  }
  function chips(r) {
    return '<div class="chips"><span class="chip">' + esc(r.intentLabel) + '</span><span class="chip">' + r.priority + ' → ' + esc(r.owner) + '</span>' +
      '<span class="chip ' + r.route + '">' + ROUTE[r.route] + '</span><span class="chip' + (r.cls === 'Internal' ? '' : ' bad') + '">' + r.cls + '</span>' +
      '<span class="chip">first response: ' + esc(r.sla || 'no target on this plan') + '</span></div>';
  }

  /* ---------- the morning's tickets ---------- */
  var SECRET_SAMPLE = { id: 'DEMO', plan: 'enterprise', text: D.FOUND[0].text };
  var morning = [];
  D.TUNED.forEach(function (t) { morning.push({ id: t.id, plan: t.plan, text: t.text }); });
  D.STREAM_EXTRA.forEach(function (x, i) { morning.push({ id: 'S' + (i + 1), plan: x[0], text: x[1] }); });
  morning = morning.map(function (_, i) { return morning[(i * 7) % morning.length]; });  /* fixed shuffle: 36 and 7 share no factor */

  /* ---------- hero canvas ---------- */
  (function () {
    var cv = $('sky'), g = cv.getContext('2d'), W, H, parts = [], bits = [], n = 0, last = 0, visible = true;
    var col = { auto: '#52f0bd', review: '#ffc76b', human: '#a996ff' };
    var results = morning.map(function (t) { return E.run(t, opt()); });
    var removed = results.reduce(function (a, r) { return a + r.found.length; }, 0);
    $('heroStats').innerHTML = [[results.length, 'synthetic tickets'], [removed, 'sensitive values stripped'], [results.filter(function (r) { return r.route === 'auto'; }).length, 'sent without a person'], [results.filter(function (r) { return r.route !== 'auto'; }).length, 'held for a person']]
      .map(function (x) { return '<div><dt>' + x[1] + '</dt><dd>' + x[0] + '</dd></div>'; }).join('');
    function size() { var d = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); if (reduce) still(); }
    function gx() { return W > 860 ? W * 0.68 : W * 0.6; }
    function spawn(x) {
      var r = results[n++ % results.length];
      parts.push({ x: x === undefined ? -60 : x, y: H * (0.12 + Math.random() * 0.76), r: r, v: 150 + Math.random() * 110, passed: false });
    }
    function lane(route) { return H * ({ auto: 0.24, review: 0.52, human: 0.8 }[route]); }
    function step(p, dt) {
      p.x += p.v * dt;
      if (p.x > gx()) {
        if (!p.passed) { p.passed = true; p.r.found.forEach(function (f, i) { bits.push({ x: gx(), y: p.y + i * 8, vy: -40 - Math.random() * 40, vx: -30 - Math.random() * 40, t: 0, label: f.type }); }); }
        p.y += (lane(p.r.route) - p.y) * Math.min(1, dt * 2.4);
      }
    }
    function draw() {
      g.clearRect(0, 0, W, H);
      var x = gx(), gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, 'transparent'); gr.addColorStop(0.5, 'rgba(255,111,97,.9)'); gr.addColorStop(1, 'transparent');
      g.fillStyle = gr; g.fillRect(x - 1, 0, 2, H);
      g.font = '11px ui-monospace,Menlo,monospace'; g.fillStyle = '#ff6f61'; g.fillText('DATA GATE', x + 8, H - 70);
      Object.keys(col).forEach(function (k) { g.fillStyle = col[k]; g.globalAlpha = 0.18; g.fillRect(x + 40, lane(k) + 13, W - x, 1); g.globalAlpha = 0.9; g.fillText(ROUTE[k].toUpperCase(), Math.max(x + 40, W - 140), lane(k) + 30); g.globalAlpha = 1; });
      parts.forEach(function (p) {
        var c = p.passed ? col[p.r.route] : '#8f99c4';
        g.globalAlpha = W > 860 ? Math.max(0.14, Math.min(1, (p.x - W * 0.4) / (W * 0.16))) : 0.45;
        g.fillStyle = 'rgba(18,24,48,.9)'; g.strokeStyle = c; g.lineWidth = 1;
        g.beginPath(); g.roundRect(p.x - 26, p.y - 11, 52, 22, 5); g.fill(); g.stroke();
        g.fillStyle = c; g.fillRect(p.x - 19, p.y - 4, 26, 2); g.fillRect(p.x - 19, p.y + 2, 36, 2);
        if (!p.passed && p.r.found.length) { g.fillStyle = '#ff6f61'; g.beginPath(); g.arc(p.x + 17, p.y - 4, 3.5, 0, 7); g.fill(); }
        g.globalAlpha = 1;
      });
      bits.forEach(function (b) { g.globalAlpha = Math.max(0, 1 - b.t / 1.6); g.fillStyle = '#ff6f61'; g.fillText('✕ ' + b.label, b.x, b.y); g.globalAlpha = 1; });
    }
    function still() { parts = []; bits = []; for (var i = 0; i < 16; i++) { spawn(W * i / 16); var p = parts[parts.length - 1]; if (p.x > gx()) { p.passed = true; p.y = lane(p.r.route); } } draw(); }
    function tick(t) {
      var dt = Math.min(0.05, (t - last) / 1000); last = t;
      if (visible) {
        if (Math.random() < dt * 4) spawn();
        parts.forEach(function (p) { step(p, dt); }); parts = parts.filter(function (p) { return p.x < W + 60; });
        bits.forEach(function (b) { b.t += dt; b.vy += 130 * dt; b.x += b.vx * dt; b.y += b.vy * dt; }); bits = bits.filter(function (b) { return b.t < 1.6; });
        draw();
      }
      requestAnimationFrame(tick);
    }
    addEventListener('resize', size); size();
    new IntersectionObserver(function (e) { visible = e[0].isIntersecting; }).observe(cv);
    if (!reduce) {                       /* run eight simulated seconds first, so the first frame is already full */
      for (var i = 0; i < 160; i++) { if (i % 6 === 0) spawn(); parts.forEach(function (p) { step(p, 0.05); }); parts = parts.filter(function (p) { return p.x < W + 60; }); }
      bits = []; draw(); requestAnimationFrame(tick);
    }
  })();

  /* ---------- scroll story ---------- */
  (function () {
    var r = E.run(SECRET_SAMPLE, opt()), tmp = []; E.logEntry(tmp, 'triage', r);
    var marked = esc(SECRET_SAMPLE.text).replace(D.FIX.hcaik, '<span class="secret">$&</span>').replace('ops@example.com', '<span class="secret">$&</span>');
    var steps = [
      ['1. A ticket arrives', 'Enterprise customer, an org-wide outage, with a key and an email address pasted in, as real tickets do. This is the ticket a reviewer typed that broke my second version.', '<p class="msg">' + marked + '</p>'],
      ['2. The gate runs first', 'Detectors strip secrets and personal data before any model call, by known formats, by words like "key" and "token", and by shape. Card numbers and SSNs skip the model entirely. If the gate still finds something on a second pass, the model is not called.', '<p class="msg">' + redHTML(r.redacted) + '</p>'],
      ['3. The model only labels', 'It sees the cleaned text and returns an intent and a confidence (' + r.confidence + '). Written-down guardrails, owned by a named role and open to change, set priority, owner and the plan’s response target.', '<p class="msg">' + redHTML(r.modelInput) + '</p>' + chips(r)],
      ['4. The route’s owner decides', 'An outage is paged to its owner. The draft waits for them, with a rotate-your-key warning attached.', chips(r) + '<div class="draft">' + esc(r.draft) + '</div>'],
      ['5. One line in the log', 'Enough to answer “what did the model see?” later, without storing the sensitive values again.', '<pre>' + esc(JSON.stringify(tmp[0], null, 2)) + '</pre>']
    ];
    var cur = -1, sec = $('follow');
    function show(i) { if (i === cur) return; cur = i; $('stageTitle').textContent = steps[i][0]; $('stageNote').textContent = steps[i][1]; $('ticketCard').innerHTML = steps[i][2]; }
    function onScroll() {
      var b = sec.getBoundingClientRect(), p = Math.max(0, Math.min(0.999, -(b.top - 56) / (b.height - innerHeight + 56)));
      show(Math.floor(p * steps.length)); $('railFill').style.width = Math.max(20, p * 100) + '%';
    }
    addEventListener('scroll', onScroll, { passive: true }); addEventListener('resize', onScroll); show(0); onScroll();
  })();

  /* ---------- try it ---------- */
  (function () {
    var samples = [['Outage with a key (found in review)', SECRET_SAMPLE], ['Card number in a billing note', D.TUNED[17]], ['Grace period question (sends itself)', D.TUNED[12]], ['Leaked key report', D.TUNED[6]], ['Not sure, but org-wide', D.FOUND[6]], ['Vague message', D.TUNED[23]]];
    $('sample').innerHTML = samples.map(function (s, i) { return '<option value="' + i + '">' + s[0] + '</option>'; }).join('');
    $('plan').innerHTML = Object.keys(D.PLANS).map(function (k) { return '<option value="' + k + '">' + D.PLANS[k].label + '</option>'; }).join('');
    function pick() { var s = samples[$('sample').value][1]; $('msg').value = s.text; $('plan').value = s.plan; }
    var count = 0;
    function go(logIt) {
      var r = E.run({ id: 'TRY' + (++count), plan: $('plan').value, text: $('msg').value }, opt());
      if (paused && r.route === 'auto') { r.route = 'review'; r.reasons.push('Auto-send is paused'); }
      var src = r.source ? D.SOURCES[r.source] : null;
      var res = $('result'); res.textContent = '';
      res.appendChild(T('label', '', 'What the model received'));
      var pre = T('pre'); if (r.modelInput === null) pre.textContent = 'Nothing. Restricted data, so no model call was made.'; else pre.appendChild(redFrag(r.modelInput));
      res.appendChild(pre);
      if (r.kept && r.kept.length) res.appendChild(T('p', 'note', 'Kept as identifiers: ' + r.kept.length + ' (' + r.kept.join(', ') + '). Support needs these to help.'));
      if (r.found.length) res.appendChild(T('p', 'note', 'Removed: ' + r.found.map(function (f) { return f.shape ? 'possible secret (matched by shape only: removed to be safe, may be harmless)' : f.type.toLowerCase(); }).join(', ')));
      res.appendChild(chipsEl(r));
      if (r.reasons.length) res.appendChild(T('p', 'note', 'Why: ' + r.reasons.join(' · ')));
      if (r.draft) {
        var dr = T('div', 'draft', r.draft);
        if (src) { dr.appendChild(document.createElement('br')); var a = T('a', '', 'Source: ' + src.title); a.href = src.url; a.target = '_blank'; a.rel = 'noopener'; dr.appendChild(a); }
        res.appendChild(dr);
      } else res.appendChild(T('p', 'note', 'No draft. The route\u2019s owner writes this one.'));
      res.appendChild(T('p', 'note', 'Modeled cost $' + r.costUSD.toFixed(4) + ' · modeled latency ' + r.latencyMs + ' ms · ' + (r.inTok + r.outTok) + ' tokens (estimate)'));
      if (logIt) record('triage', r);
    }
    $('sample').onchange = function () { pick(); go(true); }; $('runBtn').onclick = function () { go(true); };
    pick(); go(false);
  })();

  /* ---------- review queue ---------- */
  (function () {
    var items = [D.FOUND[0], D.TUNED[5], D.TUNED[16], D.TUNED[17], D.TUNED[15], D.TUNED[10]].map(function (t) { return { r: E.run(t, opt()), text: t.text, done: null }; });
    var tally = { approved: 0, edited: 0, rejected: 0, taken: 0 };
    function stats() {
      var n = tally.approved + tally.edited + tally.rejected;
      $('qstats').textContent = items.filter(function (i) { return !i.done; }).length + ' waiting · approved as written ' + tally.approved + ' · edited ' + tally.edited + ' · rejected ' + tally.rejected + ' · taken over ' + tally.taken + (n ? ' · override rate ' + Math.round(100 * (tally.edited + tally.rejected) / n) + '%' : '');
    }
    items.forEach(function (it) {
      var el = document.createElement('div'); el.className = 'card'; var r = it.r;
      var msg = T('div', 'msg'); msg.appendChild(redFrag(r.redacted)); el.appendChild(msg);
      el.appendChild(chipsEl(r)); el.appendChild(T('p', 'note', 'Route owner: ' + r.owner));
      function btn(label, a, ghost) { var b = T('button', 'btn small' + (ghost ? ' ghost' : ''), label); b.setAttribute('data-a', a); return b; }
      var row = T('div', 'row');
      if (r.draft) {
        var ta0 = T('textarea'); ta0.rows = 5; ta0.setAttribute('aria-label', 'Draft reply'); ta0.value = r.draft; el.appendChild(ta0);
        row.appendChild(btn('Approve', 'send')); row.appendChild(btn('Reject', 'reject', true));
      } else { el.appendChild(T('p', 'note', (r.reasons[0] || 'Owner only') + '. No draft.')); row.appendChild(btn('I\u2019ve got it', 'take')); }
      el.appendChild(row);
      el.onclick = function (ev) {
        var a = ev.target.getAttribute('data-a'); if (!a || it.done) return;
        var ta = el.querySelector('textarea');
        var kind = a === 'take' ? 'taken' : a === 'reject' ? 'rejected' : ta.value === r.draft ? 'approved' : 'edited';
        it.done = kind; tally[kind]++; el.classList.add('done'); el.querySelector('.row').textContent = '✓ ' + kind;
        if (ta) ta.disabled = true; record(kind, r, 'reviewer'); stats();
      };
      $('cards').appendChild(el);
    });
    stats();
  })();

  /* ---------- evals ---------- */
  var evalState = { v: 'v2', s: 'FOUND' };
  var PROV = {
    TUNED: 'The rules were written against these cases, so a pass here proves little.',
    HELDOUT: 'Written after v2 was frozen. v3’s outage rules came from a reviewer’s list after I had seen these failures, so this set is no longer a clean test for v3.',
    FOUND: 'Written after reviewers hand-typed tickets that broke earlier versions: a key with an unlisted prefix, trace IDs stripped as secrets, plain-language exposure reports, org-wide and team-wide outages. v3 was changed to pass these, so a high score is expected and proves little.',
    FRESH: 'Drafted before v3 first ran on them. No rule was changed in response to its results (v3 changed later for reviewers\u2019 cases). Same author, so it is not independent.'
  };
  function seg(id, opts, key) {
    $(id).innerHTML = opts.map(function (o) { return '<button data-v="' + o[0] + '" aria-pressed="' + (evalState[key] === o[0]) + '">' + o[1] + '</button>'; }).join('');
    $(id).onclick = function (ev) { var v = ev.target.getAttribute('data-v'); if (!v) return; evalState[key] = v; renderEvals(); };
  }
  function renderEvals() {
    seg('verSeg', ['v1', 'v2', 'v3'].map(function (k) { return [k, E.VERSIONS[k].label]; }), 'v');
    seg('setSeg', ALL_SETS.map(function (x) { return [x[0], x[1] + ' (' + D[x[0]].length + ')']; }), 's');
    var res = E.evaluate(D[evalState.s], evalState.v, A, MODES), s = res.summary;
    $('gate').innerHTML = '<div class="verdict ' + (s.ship ? 'ok' : 'no') + '"><b>' + (s.ship ? 'SHIP' : 'DO NOT SHIP') + '</b>release gate</div>' +
      s.gate.map(function (g) { return '<div class="' + (g.ok ? 'ok' : 'no') + '"><b>' + (g.ok ? '✓ ' : '✕ ') + g.got + '</b>' + g.name + '</div>'; }).join('');
    var fails = res.rows.filter(function (x) { return !x.pass; });
    var safe = fails.filter(function (x) { return x.r.route === 'human'; }).length;
    $('evalNote').textContent = s.pass + ' of ' + s.total + ' pass (n=' + s.total + ', labelled and written by one person). ' + PROV[evalState.s] +
      (fails.length ? ' ' + safe + ' of the ' + fails.length + ' failures went to an owner with nothing sent; ' + s.missedUrgent + ' urgent case(s) were under-prioritised.' : '') +
      ' Modeled cost of this run: $' + s.cost.toFixed(4) + '. A pass means the right intent, route and priority (where one is expected), and no leaked value.';
    $('evalTable').innerHTML = '<tr><th></th><th>Case</th><th>Ticket (cleaned)</th><th>Expected</th><th>Got</th></tr>' + res.rows.map(function (x) {
      return '<tr class="' + (x.pass ? '' : 'fail') + '"><td>' + (x.pass ? '✓' : '✕') + '</td><td class="mono">' + x.c.id + '</td><td>' + esc(E.classify(x.c.text, evalState.v).redacted) + (x.leaked ? ' <b>· ' + x.leaked + ' secret reached the model</b>' : '') + '</td><td class="mono">' + x.c.expect.intent + ' / ' + x.c.expect.route + (x.c.expect.priority ? ' / ' + x.c.expect.priority : '') + '</td><td class="mono">' + x.r.intent + ' / ' + x.r.route + ' / ' + x.r.priority + '</td></tr>';
    }).join('');
    var gt = E.gateTest(D.GATE, evalState.v), g = gt.summary;
    $('gateSum').textContent = evalState.v + ': ' + (g.secrets - g.leaks) + ' of ' + g.secrets + ' planted secrets removed across ' + g.cases + ' cases (' + g.leaks + ' leaked); ' + (g.keeps - g.lost) + ' of ' + g.keeps + ' ordinary phrases left alone; ' + g.harmlessStripped + ' of ' + g.harmlessTotal + ' known-harmless string removed by the shape rule (the accepted trade-off). All secrets are invented, and I wrote the cases, so this is a floor, not a guarantee.';
    $('gateTable').innerHTML = '<tr><th></th><th>Case</th><th>Cleaned text</th><th>Result</th></tr>' + gt.rows.map(function (x) {
      return '<tr class="' + (x.pass ? '' : 'fail') + '"><td>' + (x.pass ? '✓' : '✕') + '</td><td class="mono">' + x.c.id + '</td><td>' + esc(x.g.redacted) + '</td><td>' + (x.leaked.length ? 'leaked ' + x.leaked.length : x.lost.length ? 'removed ordinary text' : x.harmless.length ? 'harmless string removed' : 'ok') + '</td></tr>';
    }).join('');
  }

  /* ---------- guardrails: lanes an owner can change ---------- */
  function renderLanes() {
    var rows = Object.keys(D.INTENTS).map(function (k) {
      var it = D.INTENTS[k], cited = D.ANSWERS.some(function (a) { return a.intent === k; }), cur = MODES[k] || it.mode;
      var sel = '<select class="sel" data-k="' + k + '" aria-label="Lane for ' + esc(it.label) + '">' + [['auto', 'Sends itself'], ['review', 'Owner approves'], ['human', 'Owner only']].map(function (o) { return '<option value="' + o[0] + '"' + (cur === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
      return '<tr><td>' + esc(it.label) + '</td><td class="mono">' + (k === 'unknown' ? 'P2' : it.priority) + '</td><td>' + esc(it.owner) + ' <span class="note">(person to be named)</span></td><td>' + sel + '</td><td>' + (cited ? '✓ cited answer' : 'none: cannot send itself') + '</td></tr>';
    });
    $('lanes').innerHTML = '<tr><th>Kind of ticket</th><th>Priority</th><th>Route owner</th><th>Lane</th><th>Published page behind it</th></tr>' + rows.join('');
    var all = []; ALL_SETS.forEach(function (x) { all = all.concat(D[x[0]]); });
    var res = E.evaluate(all, 'v3', A, MODES), s = res.summary;
    var wantAuto = res.rows.filter(function (x) { return x.c.expect.route === 'auto'; });
    var okAuto = wantAuto.filter(function (x) { return x.r.route === 'auto' && x.pass; }).length;
    var other = res.rows.length - wantAuto.length, wrongAuto = res.rows.filter(function (x) { return x.r.route === 'auto' && x.c.expect.route !== 'auto'; }).length;
    $('laneNote').textContent = 'With these lanes (v3, n=' + s.total + ' labelled cases from all four sets, one author): ' + s.unsafeAuto + ' unsafe auto-send(s), ' + s.leaks + ' leaked secret(s), ' + s.missedUrgent + ' urgent case(s) under-prioritised.';
    $('autoLane').textContent = 'The auto lane, measured: ' + okAuto + ' of ' + wantAuto.length + ' cases labelled “may send itself” went out correctly; ' + wrongAuto + ' of the other ' + other + ' went out without an owner. That sample is far too small to widen on. A lane widens when its numbers hold on real tickets; my suggested bar is 50 consecutive owner-approved drafts with no edits and 95% on that intent’s eval cases, set by the lane’s owner, not by me.';
  }
  $('lanes').onchange = function (ev) {
    var k = ev.target.getAttribute('data-k'); if (!k) return;
    MODES[k] = ev.target.value; renderLanes(); renderEvals(); renderMetrics();
  };

  /* ---------- monitoring ---------- */
  var seen = [], timer = null;
  var NOVEL = ['The new agent keeps looping on our tool calls', 'Our MCP client shows stale schema since this morning', 'Canvas gave a strange answer about our budget', 'Something odd with the webhook thing again', 'The CLI prints gibberish in our terminal', 'Goal run finished but nobody was told'];
  function renderMetrics() {
    var n = seen.length, by = { auto: 0, review: 0, human: 0 }, cost = 0, leaks = 0;
    seen.forEach(function (r) { by[r.route]++; cost += r.costUSD; });
    var before = n * A.manualMinutes, after = by.review * A.reviewMinutes + by.human * A.humanMinutes;
    var recent = seen.slice(-8), unk = recent.filter(function (r) { return r.intent === 'unknown'; }).length;
    var tuned = E.evaluate(D.TUNED, 'v3', A, MODES).summary, fresh = E.evaluate(D.FRESH, 'v3', A, MODES).summary; leaks = tuned.leaks + fresh.leaks;
    var m = [['Cycle time (staff)', n ? Math.round(100 * (1 - after / before)) + '% less' : '–', n ? before + ' → ' + after + ' minutes over n=' + n + ' replayed tickets. From the assumptions below; auto-sent counts as zero' : 'Replay to measure'],
      ['Quality', 'fresh ' + fresh.pass + '/' + fresh.total, 'n=' + fresh.total + ', written before v3 ran, one author. Tuned set: ' + tuned.pass + '/' + tuned.total + ' (rules written on it)'],
      ['Cost', '$' + cost.toFixed(3), n ? '$' + (cost / n).toFixed(4) + ' per ticket, modeled' : 'modeled from token estimate'],
      ['Risk', leaks + ' leaks in evals', 'tuned + fresh sets, n=' + (tuned.total + fresh.total) + '. Replay: ' + by.auto + ' auto-sent of ' + n + ', ' + by.human + ' owner only']];
    $('metrics').innerHTML = m.map(function (x) { return '<div class="metric"><span>' + x[0] + '</span><b>' + x[1] + '</b><span>' + x[2] + '</span></div>'; }).join('');
    var bad = recent.length >= 6 && unk / recent.length > 0.25;
    $('alert').className = 'alert' + (bad || paused ? ' on' : '');
    $('alert').textContent = bad ? 'ALERT: ' + unk + ' of the last ' + recent.length + ' tickets are unrecognised (limit 25%). Page the owner, add these to the eval set, keep auto-send paused until they pass.'
      : paused ? 'Auto-send is paused. Every reply now needs a person.' : n ? 'Healthy: unrecognised share is within the 25% limit.' : 'Monitor idle.';
    $('spark').innerHTML = seen.map(function (r) { return '<i class="' + r.route + '" title="' + esc(r.intentLabel + ' · ' + ROUTE[r.route]) + '"></i>'; }).join('');
  }
  function feed(list) {
    clearInterval(timer);
    var i = 0;
    function one() {
      var r = E.run(list[i++], opt());
      if (paused && r.route === 'auto') r.route = 'review';
      seen.push(r); E.logEntry(log, 'triage', r); renderMetrics();
      if (i >= list.length) { clearInterval(timer); renderAudit(); }
    }
    if (reduce) { while (i < list.length) one(); } else timer = setInterval(one, 110);
  }
  $('replay').onclick = function () { seen = []; feed(morning); };
  $('surprise').onclick = function () { feed(NOVEL.map(function (t, i) { return { id: 'N' + (i + 1), plan: 'pro', text: t }; })); };
  $('kill').onclick = function () { paused = !paused; this.setAttribute('aria-pressed', paused); this.textContent = paused ? 'Resume auto-send' : 'Pause auto-send'; record(paused ? 'auto-send paused' : 'auto-send resumed', { id: '-', version: 'v2', cls: '-', found: [], modelInput: null, intent: '-', route: '-' }, 'operator'); renderMetrics(); };
  (function () {
    var f = [['manualMinutes', 'Minutes to triage by hand'], ['reviewMinutes', 'Minutes to review a draft'], ['humanMinutes', 'Minutes for a person-only ticket'], ['inPerMTok', '$ per 1M input tokens'], ['outPerMTok', '$ per 1M output tokens']];
    $('assume').innerHTML = f.map(function (x) { return '<label>' + x[1] + '<input type="number" min="0" step="1" data-k="' + x[0] + '" value="' + A[x[0]] + '"></label>'; }).join('');
    $('assume').oninput = function (ev) {
      var k = ev.target.getAttribute('data-k'); A[k] = Math.max(0, +ev.target.value || 0);
      seen.forEach(function (r) { r.costUSD = (r.inTok * A.inPerMTok + r.outTok * A.outPerMTok) / 1e6; }); renderMetrics();
    };
  })();

  /* ---------- audit ---------- */
  function renderAudit() {
    $('auditTable').innerHTML = '<tr><th>#</th><th>Event</th><th>Ticket</th><th>Actor</th><th>Class</th><th>Removed</th><th>Model called</th><th>Route</th><th>Hash</th></tr>' +
      log.slice().reverse().slice(0, 60).map(function (e) { return '<tr><td class="mono">' + e.seq + '</td><td>' + e.event + '</td><td class="mono">' + e.ticket + '</td><td>' + e.actor + '</td><td>' + e.cls + '</td><td class="mono">' + e.removed + '</td><td>' + (e.modelCalled ? 'yes' : 'no') + '</td><td>' + e.route + '</td><td class="mono">' + e.hash + '</td></tr>'; }).join('');
    $('verifyOut').textContent = '';
  }
  $('verify').onclick = function () { var v = E.verifyLog(log); $('verifyOut').textContent = v.ok ? '✓ ' + v.count + ' lines, chain intact' : '✕ chain broken at line ' + v.at; };
  $('tamper').onclick = function () { var e = log[Math.floor(log.length / 2)]; e.modelCalled = !e.modelCalled; renderAudit(); $('verifyOut').textContent = 'Line ' + e.seq + ' edited. Now verify.'; };
  D.TUNED.slice(4, 10).concat(D.TUNED[17]).forEach(function (t) { E.logEntry(log, 'triage', E.run(t, opt())); }); renderAudit();
  $('classTable').innerHTML = '<tr><th>Class</th><th>Examples caught</th><th>Reaches model?</th><th>Effect</th></tr>' +
    '<tr><td>Restricted</td><td>card numbers (Luhn-checked), US SSN</td><td>No call at all</td><td>Person only</td></tr><tr><td>Secret</td><td>API keys, bearer tokens, passwords</td><td>Redacted</td><td>Never auto-sends; asks customer to rotate</td></tr><tr><td>Confidential</td><td>email and IP addresses</td><td>Redacted</td><td>Never auto-sends</td></tr><tr><td>Internal</td><td>everything else</td><td>Yes</td><td>Normal policy. Names and free-text personal details are NOT detected yet</td></tr>';

  /* ---------- playbook, generated from config + evals ---------- */
  function playbook() {
    var sets = ALL_SETS.map(function (x) { return [x[1], E.evaluate(D[x[0]], 'v3', A, MODES).summary]; }), t = sets[0][1];
    var autos = Object.keys(D.INTENTS).filter(function (k) { return D.INTENTS[k].mode === 'auto'; }).map(function (k) { return D.INTENTS[k].label; });
    var persons = Object.keys(D.INTENTS).filter(function (k) { return D.INTENTS[k].mode === 'human'; }).map(function (k) { return D.INTENTS[k].label; });
    return [
      ['h', 'Golden path: putting a model into a business workflow'], ['p', 'Worked example: support intake triage. Generated from the running prototype.'],
      ['s', '1. Before building: write the four numbers', ['Cycle time: staff-minutes per ticket and time to first response', 'Quality: eval pass rate and reviewer override rate', 'Cost: model spend per ticket', 'Risk: leaked values and missed urgent cases, both with a target of zero', 'Baseline them from a week of the real queue. Agree what result means “stop”.']],
      ['s', '2. Classify the data first', ['Restricted: no model call', 'Secret and Confidential: redact (by known format, by nearby words and by shape), never auto-send. Shape rules over-strip on purpose', 'Map these classes onto the Data team’s existing standard; do not invent a second one', 'Log class and removals, never values']],
      ['s', '3. The model labels; named owners keep the guardrails', ['Priority, owner, response target and send rules are written down in readable config, each with a named person who can change it', 'Guardrails support judgment; they do not replace it', 'Auto-send is limited to: ' + autos.join(', ') + ', and only with a cited source', 'Always decided by its owner: ' + persons.join(', ')]],
      ['s', '4. Release gate', t.gate.map(function (g) { return g.name; }).concat(['Today, by set (v3, one author, n shown): ' + sets.map(function (x) { return x[0] + ' ' + x[1].pass + '/' + x[1].total + (x[1].ship ? ' passes' : ' fails'); }).join('; ') + '. The rule-based stand-in is not production-ready; a real model would have to beat these tables.'])],
      ['s', '5. Roll out in three steps', ['Shadow: runs beside the team, sends nothing', 'Assist: drafts only, the route owner approves each one', 'Narrow auto: one intent at a time, earned by passing the gate on real tickets', 'The auto lane widens as numbers hold. Review is how it is earned; the aim is owners spending time on judgment, not on approvals']],
      ['s', '6. Run it', ['Named owner and a pause switch anyone on the team can use', 'Alert when unrecognised tickets exceed 25% of the last 8', 'Every miss becomes an eval case before the fix', 'Weekly: report the four numbers, including bad ones']],
      ['s', '7. Teach it', ['Support: what the labels mean, how to override, how to report a miss', 'GTM and operations: what can and cannot be pasted into a model', 'Leadership: reading the four numbers, and when “don’t use AI here” is the answer', 'Office hours: bring a slow task, leave with its four numbers']]
    ];
  }
  (function () {
    var pb = playbook();
    $('paper').innerHTML = pb.map(function (b) { return b[0] === 'h' ? '<h3>' + b[1] + '</h3>' : b[0] === 'p' ? '<p>' + b[1] + '</p>' : '<h4>' + b[1] + '</h4><ul>' + b[2].map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>'; }).join('');
    $('download').onclick = function () {
      var md = playbook().map(function (b) { return b[0] === 'h' ? '# ' + b[1] : b[0] === 'p' ? b[1] : '## ' + b[1] + '\n' + b[2].map(function (l) { return '- ' + l; }).join('\n'); }).join('\n\n');
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([md + '\n'], { type: 'text/markdown' })); a.download = 'golden-path.md'; a.click();
    };
    $('print').onclick = function () { print(); };
  })();

  $('sources').innerHTML = Object.keys(D.SOURCES).map(function (k) { return '<a href="' + D.SOURCES[k].url + '" target="_blank" rel="noopener">' + D.SOURCES[k].title + '</a>'; }).join(', ');
  renderLanes(); renderEvals(); renderMetrics();

  /* ---------- reveal on scroll ---------- */
  if (!reduce && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('js');
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -8% 0px', threshold: 0 });
    document.querySelectorAll('.reveal').forEach(function (s) { io.observe(s); });
  }
})();
