# Tuesday 6 AM (Honeycomb AI operations prototype)

A support-intake triage workflow, built to show what "runs on Tuesday morning without someone watching it" needs:
a data gate, a model that only labels, policy code that decides, evals with a release gate, human review,
monitoring, an audit trail and a generated playbook. Unofficial; all tickets, companies and secrets are invented.

Built for: Staff AI Operations Lead, https://job-boards.greenhouse.io/honeycomb/jobs/5449331008 (read 2026-12-02).

Why support intake: Honeycomb publishes first-response targets per plan, and a Pro pricing change with a grace
period ending 2026-12-31, so there is a real policy to encode and a likely wave of similar questions.
The wave is my inference, not something Honeycomb says.

## Open it
Static files, no build, no dependencies, no keys. The page's Content-Security-Policy sets `connect-src 'none'`.

```bash
cd honeycomb-ai-ops && python3 -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` from disk was not tested. To send a link it needs a static host
(nothing has been published).

One-minute path: watch the hero, scroll one ticket through the pipeline, flip Evals from v2 to v3 on Found in review,
press Replay then Inject a surprise. The page has `noindex` set.

## Against the posting
| Posting asks for | Where it is |
|---|---|
| Workflows shipped end to end, success defined first | Pipeline, Try it, Monitoring (cycle time, quality, cost, risk) |
| Evaluation harness | Evals: four labelled sets (26 + 12 + 53 + 12) across three versions, plus 42 gate-only tests, with a release gate |
| Review where the stakes call for it | Every route has a named owner role; security, privacy, churn and card data are decided by the owner every time |
| Ongoing monitoring | Replay, unrecognised-share alarm, pause switch |
| Shared patterns: model access, eval, logging, cost control | One gate, label, guardrails, log path in `js/engine.js`; cost per ticket |
| Templates, playbooks, golden paths, enablement | Golden path page (download .md or print) |
| Data classification and audit trails | Four classes at the gate; hash-chained log with no values |
| Saying when it didn't work | Failures left on the page, on every set |

The fixed rules are shown as written-down guardrails with a named owner who can change them (the Lane table on the page re-runs the evals when changed). The auto-send lane is earned by passing the gate and is meant to widen.

## Results at commit time (`node tests/eval.js -v`)
Each cell is passes out of n. Every set was labelled by one author (me), so none is independent.

| Set | n | v1 demo-stage | v2 before review | v3 after review |
|---|---|---|---|---|
| Tuned (rules were written against it) | 26 | 9 (4 leaks) | 26 | 26 |
| Held out (written after v2 froze) | 12 | 1 (1 leak) | 4 | 6, fails the gate |
| Found in review (written from reviewers' tickets) | 53 | 11 (5 leaks) | 18 (3 leaks, 33 urgent missed) | 52, 0 leaks |
| Fresh (drafted before v3 first ran; no rule changed for its results) | 12 | 2 | 5 (2 leaks) | 7, fails the gate |
| Gate-only: planted secrets removed | 33 | 3 | 13 | 33, 0 leaked |

Gate-only v3 also left all 19 ordinary phrases alone and kept all 12 identifier cases (trace and span IDs, UUIDs, dataset slugs); its shape rule removed the one known-harmless reference number on purpose.

What the numbers do not say:
- v3 was changed in two review rounds. Its outage rules came from a reviewer's list after I had seen the held-out failures, so held-out is no longer a clean test for v3. Found-in-review was written to be passed, so 52/53 is expected. Fresh is the least contaminated set and v3 gets 7/12 on it.
- Open failures, all visible on the page: F11 (a Basic-auth ticket, falls to "Not sure"); held-out H03, H06, H07, H10, H12 and fresh R03, R06, R07, R08 fall to "Not sure" and go to an owner with nothing sent; H05 (a token ticket the rules call security, P1, owner only); R12 (an org-wide ticket the rules call an outage, which v2 already did, so that one is arguably my labelling).
- A reviewer's hand-typed tickets found three real defects in v2 and v3: a key with an unlisted prefix reached the model, trace IDs were stripped as secrets, and plain-language exposure reports were not recognised. A second hand-typed pass of 15 tickets found two more exposure phrasings, now added as S14 to S17.
- Over-paging: an unrecognised ticket that mentions a 5xx or org-wide impact is paged P1 to an owner. One request with a 500 pages too. That is the chosen direction (never default low), not a measured rate.

## Real vs mock
Real: redaction detectors, routing and send rules, eval harness, release gate, hash chain, alarm logic. All run in the tab.

Mock or assumed:
- The model is keyword rules. No LLM is called. Latency and token cost are formulas (4 characters per token, $3 / $15
  per million, 1400 ms), not measurements.
- Minutes per ticket (11 by hand, 3 to review) are assumptions, editable on the page.
- Severity levels, intents, owners and which intents may auto-send are my guesses.
- Names and free-text personal details are not detected. Secret detection works by known formats, words like key or token, and finally shape; shape-only matches over-strip harmless strings and are never labelled Secret. Honeycomb's documented key shapes (hcxik_, hcxmk_, hcxus_) are covered, and I did not verify every key format they issue. The hash chain is FNV, a demonstration, not cryptography.
- No retrieval, ticketing, CRM, warehouse or OpenTelemetry integration.
- Reviewer actions and the log last until the page is closed.
- Every fake credential in the tests is assembled at run time from parts (see `FIX` in `js/data.js`), so no file holds a literal that looks like a real key. The audit log uses an unkeyed FNV hash; production would use an HMAC with a key the app cannot read, or an append-only store.
- The result panel and review cards are built with DOM nodes and `textContent`; other static panels still use `innerHTML` on escaped, page-controlled strings.

From public pages (read 2026-12-02): response targets by plan (honeycomb.io/support), Pro plan change facts
(docs.honeycomb.io 2026-pro-plan-changes), ticket channels (docs.honeycomb.io customer-support). Recheck before sending.
