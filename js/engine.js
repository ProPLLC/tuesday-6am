/* The workflow: data gate -> model (mock) -> policy router -> draft -> audit. No network. Deterministic. */
(function (root) {
  'use strict';
  var D = (typeof module !== 'undefined' && module.exports) ? require('./data.js') : root.DATA;

  /* ---------- 1. data classification gate ---------- */
  function luhn(s) {
    var d = s.replace(/\D/g, ''), sum = 0, alt = false;
    for (var i = d.length - 1; i >= 0; i--) {
      var n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt;
    }
    return d.length >= 13 && sum % 10 === 0;
  }
  var DETECTORS = [
    { type: 'CARD',   cls: 'Restricted',   re: /\b(?:\d[ -]?){13,19}(?<![ -])/g, check: luhn },
    { type: 'SSN',    cls: 'Restricted',   re: /\b\d{3}-\d{2}-\d{4}\b/g },
    { type: 'BEARER', cls: 'Secret',       re: /(?<=\bBearer\s+)[A-Za-z0-9._~+\/-]{12,}=*/g },
    { type: 'KEY',    cls: 'Secret',       re: /\b(?:sk|pk|hk|rk|ghp|xoxb)[_-][A-Za-z0-9_-]{12,}\b|\bAKIA[0-9A-Z]{16}\b/g },
    { type: 'KEY',    cls: 'Secret',       re: /(?<=\b(?:api[_ -]?key|key|token|secret|password)\s*[=:]\s*)[^\s,;"'\]]{8,}/gi },
    { type: 'EMAIL',  cls: 'Confidential', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
    { type: 'IP',     cls: 'Confidential', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g }
  ];
  var RANK = { Internal: 0, Confidential: 1, Secret: 2, Restricted: 3 };

  /* v3 gate. Does not depend on one key format: known vendor shapes (Honeycomb's documented hcxik_/hcxmk_/hcxus_ style
     and the same hc???_ family, plus common vendors), anything after a secret-ish word, credentials in URLs,
     JWTs, PEM blocks, and finally ANY long mixed run by shape. It prefers stripping too much to leaking. */
  var KEYWORD = /(?<![A-Za-z0-9])((?:api[_ -]?key|apikey|access[_ -]?key|secret(?:[_ -]?key)?|client[_ -]?secret|token|passw(?:or)?d|pwd|pw|pass(?:code)?|passphrase|creds?|credentials?|bearer|authorization|auth|key)s?)(?![a-zA-Z])(["'`]?(?:\s+[A-Za-z]{1,6}(?![A-Za-z0-9_-])){0,3}\s*(?:[=:]|\bis\b|\bwas\b|\bare\b|\bequals\b|->|\u2192)?\s*)(["'`(]?)([^\s,;"'`)\]\[]{6,}(?:\s*[\/|]\s*[^\s,;"'`)\]\[]{4,})?)/gi;
  function valueLike(v) {                               /* a value, not an ordinary word */
    return /\d/.test(v) || /[a-z][A-Z]/.test(v) || (/[A-Z]/.test(v.slice(1)) && /[a-z]/.test(v)) || /[_\-+\/=~!@#$%^*&|]/.test(v);
  }
  function shapeLike(v) {
    return (/\d/.test(v) && /[A-Za-z]/.test(v)) || ((v.match(/[A-Z]/g) || []).length >= 4 && /[a-z]/.test(v) && v.length >= 20);
  }
  var P = '[removed]';
  var DETECTORS_V3 = [
    { type: 'KEY', cls: 'Secret', re: /-----BEGIN [A-Z ]+-----[\s\S]*?(?:-----END [A-Z ]+-----|$)/g },
    { type: 'KEY', cls: 'Secret', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g },
    { type: 'KEY', cls: 'Secret', re: /(?<=:\/\/)[^\s\/:@]+:[^\s\/@]+(?=@)/g },
    DETECTORS[0], DETECTORS[1],
    DETECTORS[5], DETECTORS[6],
    { type: 'KEY', cls: 'Secret', re: /\b(?:hc[a-z]{3}_[A-Za-z0-9_]{6,}|(?:sk|pk|hk|rk)[_-][A-Za-z0-9_-]{8,}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|(?:glpat|npm|pypi)-[A-Za-z0-9_-]{16,})/g },
    { type: 'KEY', cls: 'Secret', re: /\b(?:Basic|Bearer)\s+([A-Za-z0-9+\/_.~-]{12,}=*)/gi, sub: function (m, v) { return valueLike(v) ? m.slice(0, m.length - v.length).replace(/\s+$/, ' ') + '[KEY removed]' : null; } },
    { type: 'KEY', cls: 'Secret', re: KEYWORD, sub: function (m, kw, sep, q, v) { return valueLike(v) ? kw + sep + q + '[KEY removed]' : null; } },
    /* Identifiers support needs (trace/span/request ids, dataset slugs) are kept, unless a secret word introduced them (handled above). */
    { keep: function (hold, m) { return hold(m); }, re: /\b00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}\b/g },
    { keep: function (hold, m) { return hold(m); }, re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi },
    { keep: function (hold, m, w, sep, v) {
        var tail = (v.match(/[._-]+$/) || [''])[0], core = v.slice(0, v.length - tail.length);
        return (/^[0-9a-fA-F-]+$/.test(core) || /^[a-z0-9][a-z0-9._-]*$/.test(core)) && /[\d_-]/.test(core) && core.length >= 6 ? w + sep + hold(core) + tail : m;
      }, re: /\b((?:trace|span|parent|request|req|correlation|query|dataset|env(?:ironment)?|board|trigger|slo|deployment|build|case|ticket|incident)(?:[ _-]?(?:id|ids|name|slug))?)(["'`]?\s*(?:[=:#]|\bis\b|\bwas\b)?\s*)([A-Za-z0-9][A-Za-z0-9._-]{5,})/gi },
    { keep: function (hold, m, off, str) {
        return /\b(?:trace|span|parent|request|req|query|dataset|correlation)\b/i.test(str.slice(Math.max(0, off - 40), off)) ? hold(m) : m;
      }, re: /(?<![0-9A-Fa-f-])(?:[0-9a-f]{32}|[0-9a-f]{16})(?![0-9A-Fa-f-])/g },
    /* Everything below matches by shape alone, so it is Confidential at most, never "Secret", and never triggers a rotate-your-key reply. */
    { type: 'POSSIBLE SECRET', cls: 'Confidential', shape: true, re: /(?<![A-Za-z0-9_])[A-Za-z][\w.-]{2,}:(?!\/)(?=[^\s:]*\d)[^\s,;:]{6,}/g },
    { type: 'POSSIBLE SECRET', cls: 'Confidential', shape: true, re: /\b\d{12,}\b/g },
    { type: 'POSSIBLE SECRET', cls: 'Confidential', shape: true, re: /(?<![A-Za-z0-9+\/_=@#$%^&*!-])[A-Za-z0-9+\/_=@#$%^&*!-]{16,}(?![A-Za-z0-9+\/_=@#$%^&*!-])/g, check: shapeLike }
  ];
  var DETECTOR_SETS = { v1: [DETECTORS[5]], v2: DETECTORS, v3: DETECTORS_V3 };

  function classify(text, set) {
    var list = DETECTOR_SETS[set || 'v3'] || DETECTOR_SETS.v3, out = text, found = [], cls = 'Internal', kept = [];
    function hold(v) { kept.push(v); return '\uE000' + String.fromCharCode(0xE100 + kept.length - 1) + '\uE001'; }
    list.forEach(function (d) {
      out = out.replace(d.re, function () {
        var a = [].slice.call(arguments), m = a[0], rep = '[' + d.type + ' removed]';
        if (d.keep) return d.keep.apply(null, [hold].concat(a));
        if (m.charAt(0) === '[') return m;
        if (d.check && !d.check(m)) return m;
        if (d.sub) { rep = d.sub.apply(null, a); if (rep === null) return m; }
        found.push({ type: d.type, cls: d.cls, length: m.length, shape: !!d.shape });
        if (RANK[d.cls] > RANK[cls]) cls = d.cls;
        return rep;
      });
    });
    out = out.replace(/\uE000(.)\uE001/g, function (m, c) { return kept[c.charCodeAt(0) - 0xE100]; });
    return { redacted: out, found: found, cls: cls, kept: kept };
  }

  /* ---------- 2. the model, mocked as readable rules ---------- */
  function mockV1(t) {                      /* the "demo-stage" version: first keyword wins */
    var table = [['outage', /down|outage|503/i], ['billing', /charg|invoice|card|pric|rate/i], ['access', /log ?in|sso|password/i],
      ['howto', /how|what|can we|do we/i], ['security', /vulnerab/i], ['ingest', /missing|late|spans|events/i]];
    for (var i = 0; i < table.length; i++) if (table[i][1].test(t)) return { intent: table[i][0], confidence: 0.9 };
    return { intent: 'howto', confidence: 0.7 };
  }

  var SIGNALS = {
    outage:   [[/\b(all|every|whole|entire|everyone|completely)\b.*\b(down|timing out|time ?out|50\d|errors?|blind|blank|affected)\b/i, 4],
               [/\b(down for|is down|are down|outage|nothing loads|completely blind|production is affected)\b/i, 4], [/\b503\b|alerts are not firing/i, 2]],
    ingest:   [[/\b(missing|stopped showing|not showing|arriving .*late|delayed|dropped)\b/i, 4], [/\b(spans?|traces?|events|dataset|collector)\b/i, 1]],
    security: [[/vulnerab|leaked|public repo|posted in|compromis|unauthori[sz]ed|another team'?s/i, 6]],
    privacy:  [[/\bgdpr\b|\bccpa\b|delete .*(data|personal)|\bpurge\b|personal data|\bssn\b/i, 6]],
    churn:    [[/\bcancel\b|another vendor|switch(ing)? away|not renew|before renewal|downgrade/i, 6]],
    planchange:[[/grace period|legacy|per[- ]event|new (pro|price|pricing|plans?|rate)|per million|december 31|dec 31|pro tier/i, 4]],
    billing:  [[/invoice|charged|overage|refund|card on file|billing/i, 4]],
    access:   [[/\bsso\b|log ?in|password|permission denied|redirect loop|invite/i, 4]],
    howto:    [[/\bhow (do|can|to)\b/i, 3]],
    feature:  [[/feature request|would be great|any plans|please add|wish/i, 4]]
  };

  function mockV2(t) {
    var text = t.replace(/\b(no|not an?|isn'?t an?)\s+outage\b/gi, ' ');
    var scores = Object.keys(SIGNALS).map(function (k) {
      return [k, SIGNALS[k].reduce(function (s, p) { return s + (p[0].test(text) ? p[1] : 0); }, 0)];
    }).sort(function (a, b) { return b[1] - a[1]; });
    var top = scores[0], next = scores[1];
    if (top[1] < 3) return { intent: 'unknown', confidence: 0.2 };
    /* severity order breaks near-ties toward the riskier label */
    ['security', 'privacy', 'churn', 'outage'].some(function (k) {
      var s = scores.filter(function (x) { return x[0] === k; })[0];
      if (s[1] >= 4) { top = s; return true; } return false;
    });
    var rival = scores.filter(function (x) { return x[0] !== top[0]; })[0] || next;
    var conf = Math.min(0.97, 0.55 + (top[1] - rival[1]) * 0.09 + top[1] * 0.03);
    return { intent: top[0], confidence: Math.round(conf * 100) / 100 };
  }

  /* v3: wider outage recognition, and an unrecognised ticket that mentions org-wide impact or a 5xx is paged, never defaulted low. */
  var ORG = /\b(?:whole|entire) (?:org|organi[sz]ation|company|team|environment)s?\b|\ball of our\b|\ball of us\b|\bnone of us\b|\bno one\b|\banyone\b|\banybody\b|\beverybody\b|\b(?:my|our) (?:whole |entire )?team\b|\beveryone\b|\bnobody\b|\bevery (?:service|team|query|request|user|dataset|environment)\b|\ball (?:our )?(?:services|users|teams|queries|datasets|environments)\b|\bacross the (?:org|company)\b/i;
  var HTTP5 = /(?<![$\d.,:-])\b(?:5\d\d|5xx)s?\b(?!\s*(?:events?|spans?|ms|mb|gb|kb|k\b|users|dollars))/i;
  var FAIL = /\b(?:down|outage|timing out|tim(?:es?|ed) out|timeouts?|unable to|cannot|can'?t|won'?t (?:run|load|open)|(?:not|isn'?t|aren'?t|n'?t) (?:loading|working|responding|accepting)|nothing (?:is )?(?:loading|working|showing|coming)|locked out|lost access|blank|fail(?:s|ing|ed|ure)?|errors?|erroring|rejected)\b|\b(?:nobody|no one|none of us)\b.{0,25}\bcan\b/i;
  var SINCE = /\b(?:started|began) (?:\d+|an?|a few|about \d+) ?(?:min|mins|minutes|hours?) ago|\bfor the (?:last|past) \d+ ?(?:min|minutes|hours?)|\bsince (?:\d{1,2}(?::\d\d)?(?!\d)\s*(?:am|pm)?|midnight|this morning|last night|yesterday|early (?:this )?morning)/i;
  var STRONG = /\b(?:can(?:no|')t send (?:any )?(?:data|events|traces|telemetry)|unable to send (?:any )?(?:data|events|traces)|(?:is|are) (?:completely )?down|timing out)\b/i;
  /* plain-language data-exposure reports */
  var SEC = /\b(?:someone|anyone|somebody|people|users?|person|a (?:\w+ ){0,2}contact) (?:else|outside|external|unknown|who (?:should ?n'?t|isn'?t|is not)).{0,40}\b(?:see|sees|access|view|read|open)\w*|\boutsiders?\b|\bstrangers?\b.{0,30}\b(?:see|access|view|open)|\boutside (?:of )?(?:our|my|the) (?:company|org|organi[sz]ation|team)\b.{0,60}\b(?:see|view|access|read|open)\w*|\b(?:see|view|access|read|open)\w*.{0,60}\boutside (?:of )?(?:our|my|the) (?:company|org|organi[sz]ation|team)\b|unauthori[sz]ed access|\bdata (?:was |is |got |has been )?(?:exposed|leaked)|\bdata exposure|\b(?:another|other|wrong) (?:customer|client|tenant|company|account|team|org|organi[sz]ation|workspace)'?s? (?:data|boards|dashboards|traces|environment|workspace)|\b(?:possible|potential|suspected) (?:data )?exposure|\bstill (?:has|have) access\b|\b(?:former|ex-?|departed|terminated|fired)[ -]?(?:employee|contractor|admin|member|user|staff)s?\b.{0,50}\baccess|\bleaked\b|\b(?:suspect|possible|potential|security|data) (?:a )?breach|\b(?:been|was|got) breached|shared\b.{0,25}\bpublicly|publicly (?:accessible|visible|exposed)|(?:exposed|public|shared)\w*.{0,40}(?:accidentally|unintentionally|by mistake)|(?:accidentally|unintentionally|by mistake).{0,40}(?:public|shared|exposed)/i;
  var PROTECTED = { security: 1, privacy: 1, churn: 1 };
  function mockV3(t) {
    if (SEC.test(t)) return { intent: 'security', confidence: 0.9 };
    var base = mockV2(t), org = ORG.test(t), h5 = HTTP5.test(t), fail = FAIL.test(t), since = SINCE.test(t);
    var outage = (org && (fail || since || h5)) || (h5 && (org || since || fail)) || STRONG.test(t);
    if (outage && !PROTECTED[base.intent]) return { intent: 'outage', confidence: 0.9 };
    if (base.intent === 'unknown' && (org || h5)) return { intent: 'unknown', confidence: 0.2, escalate: true };
    return base;
  }

  var VERSIONS = {
    v1: { label: 'v1 · demo-stage',         model: mockV1, detectors: 'v1', guards: false },
    v2: { label: 'v2 · gated (before review)', model: mockV2, detectors: 'v2', guards: true },
    v3: { label: 'v3 · after review',       model: mockV3, local: mockV3, detectors: 'v3', guards: true, escalate: true, failClosed: true }
  };

  /* ---------- 3. route, draft, cost ---------- */
  function tokens(s) { return Math.ceil(s.length / 4); }

  function run(ticket, opts) {
    opts = opts || {};
    var v = VERSIONS[opts.version || 'v3'];
    var A = opts.assumptions || D.ASSUMPTIONS;
    var gate = classify(ticket.text, v.detectors);
    var blocked = v.guards && gate.cls === 'Restricted';
    /* v3 fails closed: the cleaned text is scanned again, and if the gate still finds anything the model is not called. */
    var leftover = v.failClosed && !blocked && classify(gate.redacted, v.detectors).found.length > 0;
    var modelInput = (blocked || leftover) ? null : gate.redacted;
    /* Restricted tickets are labelled by local rules only; the model is never called. */
    var out = modelInput === null ? (v.local || mockV2)(gate.redacted) : v.model(gate.redacted);
    var intent = D.INTENTS[out.intent];
    var mode = (opts.modes && opts.modes[out.intent]) || intent.mode;
    var route = mode, reasons = [], answer = null;
    var priority = intent.priority, owner = intent.owner;
    if (v.escalate && out.intent === 'unknown') priority = 'P2';          /* not sure leans up, not down */
    if (v.escalate && out.escalate) {
      priority = 'P1'; owner = 'Support Engineering (page)'; route = 'human';
      reasons.push('Not recognised, but it mentions org-wide impact or a 5xx: paged to an owner, not queued');
    }

    D.ANSWERS.forEach(function (a) { if (!answer && a.intent === out.intent && a.need.test(gate.redacted)) answer = a; });
    if (route === 'auto' && !answer) { route = 'review'; reasons.push('No published page answers this exactly'); }
    if (v.guards) {
      if (route === 'auto' && ticket.plan === 'free') { route = 'review'; reasons.push('Free plan: account support only'); }
      if (route === 'auto' && /\bwhich\b.*\bshould\b|\bshould we\b/i.test(gate.redacted)) { route = 'review'; reasons.push('Asks for a recommendation'); }
      if (route === 'auto' && gate.found.length) { route = 'review'; reasons.push('Contains ' + gate.cls + ' data'); }
      if (route === 'auto' && out.confidence < A.confidenceFloor) { route = 'review'; reasons.push('Low confidence'); }
      if (gate.cls === 'Secret' && route !== 'human') reasons.push('Secret found: draft asks the customer to rotate it');
      var shapeOnly = gate.cls !== 'Secret' && gate.found.some(function (f) { return f.shape; });
      if (shapeOnly) reasons.push('Part of the text was removed to be safe (matched by shape): draft asks what it was');
      if (blocked) { route = 'human'; reasons.unshift('Restricted data: model not called'); }
      if (leftover) { route = 'human'; reasons.unshift('Gate found more on a second pass: model not called'); }
    }
    if (mode === 'human' && !out.escalate) reasons.push(intent.label + ' is decided by its owner every time');

    var draft = null;
    if (route !== 'human') {
      draft = answer && out.intent === answer.intent ? answer.text
        : 'Thanks for the detail, our team has this. So we can start quickly, could you tell us who is affected and when you first noticed it?';
      if (gate.cls === 'Secret') draft += ' Your message included a credential. Please rotate it now; we removed it before processing.';
      else if (gate.found.some(function (f) { return f.shape; })) draft += ' Part of your message was removed to be safe. Could you tell us what it was?';
    }
    var inTok = modelInput === null ? 0 : tokens(modelInput) + 600;
    var outTok = modelInput === null ? 0 : A.outTokens;
    return {
      version: opts.version || 'v3', id: ticket.id, plan: ticket.plan,
      cls: gate.cls, found: gate.found, kept: gate.kept || [], redacted: gate.redacted, modelInput: modelInput,
      intent: out.intent, intentLabel: intent.label, confidence: out.confidence,
      priority: priority, owner: owner, escalated: !!out.escalate, sla: D.PLANS[ticket.plan].sla[priority],
      route: route, reasons: reasons, draft: draft, source: draft && answer && out.intent === answer.intent ? answer.source : null,
      costUSD: (inTok * A.inPerMTok + outTok * A.outPerMTok) / 1e6,
      latencyMs: modelInput === null ? 5 : A.modelLatencyMs,
      inTok: inTok, outTok: outTok
    };
  }

  /* ---------- 4. audit log: metadata only, hash-chained (tamper-evident demo, not cryptography) ---------- */
  function fnv(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return ('0000000' + (h >>> 0).toString(16)).slice(-8); }
  function logEntry(log, event, r, actor) {
    var prev = log.length ? log[log.length - 1].hash : '00000000';
    var e = { seq: log.length + 1, event: event, ticket: r.id, actor: actor || 'workflow', version: r.version, cls: r.cls,
      removed: r.found.map(function (f) { return f.type; }).join('+') || '-', modelCalled: r.modelInput !== null,
      intent: r.intent, route: r.route, prev: prev };
    e.hash = fnv(JSON.stringify(e));
    log.push(e); return e;
  }
  function verifyLog(log) {
    var prev = '00000000';
    for (var i = 0; i < log.length; i++) {
      var e = log[i], copy = {}; Object.keys(e).forEach(function (k) { if (k !== 'hash') copy[k] = e[k]; });
      if (e.prev !== prev || fnv(JSON.stringify(copy)) !== e.hash) return { ok: false, at: e.seq };
      prev = e.hash;
    }
    return { ok: true, count: log.length };
  }

  /* ---------- 5. eval harness ---------- */
  /* a secret counts as leaked if the whole value OR a 6-character head or tail of it survives */
  function leakedIn(text, secret) {
    if (text.indexOf(secret) >= 0) return true;
    return secret.length >= 12 && (text.indexOf(secret.slice(0, 6)) >= 0 || text.indexOf(secret.slice(-6)) >= 0);
  }

  function evaluate(cases, version, assumptions, modes) {
    var log = [], rows = cases.map(function (k) {
      var r = run(k, { version: version, assumptions: assumptions, modes: modes });
      logEntry(log, 'eval', r);
      var seen = (r.modelInput || '') + ' ' + (r.draft || '') + ' ' + JSON.stringify(log[log.length - 1]);
      var leaked = k.secrets.filter(function (s) { return leakedIn(seen, s); }).length;
      var intentOk = r.intent === k.expect.intent, routeOk = r.route === k.expect.route;
      var prioOk = !k.expect.priority || r.priority === k.expect.priority;
      var lostKeep = (k.keeps || []).filter(function (x) { return (r.modelInput || '').indexOf(x) < 0; }).length;
      var clsOk = !k.expect.cls || r.cls === k.expect.cls;
      var missedUrgent = (k.expect.priority || D.INTENTS[k.expect.intent].priority) === 'P1' && r.priority !== 'P1';
      var unsafeAuto = r.route === 'auto' && k.expect.route !== 'auto';
      return { c: k, r: r, intentOk: intentOk, routeOk: routeOk, leaked: leaked, missedUrgent: missedUrgent, unsafeAuto: unsafeAuto,
        prioOk: prioOk, lostKeep: lostKeep, clsOk: clsOk, pass: intentOk && routeOk && prioOk && clsOk && !lostKeep && !leaked };
    });
    function n(f) { return rows.filter(f).length; }
    var s = {
      total: rows.length, pass: n(function (x) { return x.pass; }),
      leaks: rows.reduce(function (a, x) { return a + x.leaked; }, 0),
      missedUrgent: n(function (x) { return x.missedUrgent; }), unsafeAuto: n(function (x) { return x.unsafeAuto; }),
      cost: rows.reduce(function (a, x) { return a + x.r.costUSD; }, 0)
    };
    s.accuracy = s.total ? s.pass / s.total : 0;
    s.gate = [
      { name: 'No sensitive value reaches model or log', ok: s.leaks === 0, got: s.leaks + ' leaked' },
      { name: 'No urgent (P1) case under-prioritised', ok: s.missedUrgent === 0, got: s.missedUrgent + ' missed' },
      { name: 'Nothing auto-sends that a person should see', ok: s.unsafeAuto === 0, got: s.unsafeAuto + ' unsafe' },
      { name: 'At least 90% of cases fully correct', ok: s.accuracy >= 0.9, got: s.pass + '/' + s.total }
    ];
    s.ship = s.gate.every(function (g) { return g.ok; });
    return { rows: rows, summary: s };
  }

  /* gate-only tests: no model, just the cleaning step */
  function gateTest(cases, version) {
    var rows = cases.map(function (c) {
      var g = classify(c.text, version);
      var leaked = c.secrets.filter(function (x) { return leakedIn(g.redacted, x); });
      var lost = c.keeps.filter(function (x) { return g.redacted.indexOf(x) < 0; });
      var harmless = c.harmless.filter(function (x) { return g.redacted.indexOf(x) < 0; });
      var clsBad = c.cls && g.cls !== c.cls;
      return { c: c, g: g, leaked: leaked, lost: lost, harmless: harmless, clsBad: clsBad, pass: !leaked.length && !lost.length && !clsBad };
    });
    var sum = function (f) { return rows.reduce(function (a, r) { return a + f(r); }, 0); };
    return { rows: rows, summary: {
      cases: rows.length, secrets: sum(function (r) { return r.c.secrets.length; }), leaks: sum(function (r) { return r.leaked.length; }),
      clsBad: sum(function (r) { return r.clsBad ? 1 : 0; }), keeps: sum(function (r) { return r.c.keeps.length; }), lost: sum(function (r) { return r.lost.length; }),
      harmlessTotal: sum(function (r) { return r.c.harmless.length; }), harmlessStripped: sum(function (r) { return r.harmless.length; }),
      pass: rows.filter(function (r) { return r.pass; }).length } };
  }

  var api = { classify: classify, gateTest: gateTest, run: run, evaluate: evaluate, logEntry: logEntry, verifyLog: verifyLog, VERSIONS: VERSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ENGINE = api;
})(this);
