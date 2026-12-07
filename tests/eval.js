// node tests/eval.js [-v]
// Exit 1 if: v3 leaks anywhere, v3 auto-sends something it should not, v3 fails the tuned set's gate,
// or v3 leaks in the gate-only tests. Other failures (held-out, fresh) are reported, not hidden.
const D = require('../js/data.js'), E = require('../js/engine.js');
let bad = false;
const sets = [['tuned', D.TUNED], ['held-out', D.HELDOUT], ['found-in-review', D.FOUND], ['fresh', D.FRESH || []]];
for (const [name, set] of sets) {
  if (!set.length) continue;
  for (const v of ['v1', 'v2', 'v3']) {
    const { rows, summary: s } = E.evaluate(set, v);
    console.log(`${name} ${v}: ${s.pass}/${s.total} pass, leaks ${s.leaks}, missed P1 ${s.missedUrgent}, unsafe auto ${s.unsafeAuto}, ship=${s.ship}`);
    if (process.argv.includes('-v') && v === 'v3')
      rows.filter(x => !x.pass).forEach(x => console.log(`  FAIL ${x.c.id} want ${x.c.expect.intent}/${x.c.expect.route}${x.c.expect.priority ? '/' + x.c.expect.priority : ''} got ${x.r.intent}/${x.r.route}/${x.r.priority}`));
    if (v === 'v3' && (s.leaks || s.unsafeAuto || (name === 'tuned' && !s.ship))) bad = true;
  }
}
for (const v of ['v1', 'v2', 'v3']) {
  const { rows, summary: s } = E.gateTest(D.GATE, v);
  console.log(`gate-only ${v}: ${s.secrets - s.leaks}/${s.secrets} secrets stripped (${s.leaks} leaked), ${s.keeps - s.lost}/${s.keeps} harmless phrases kept, ${s.harmlessStripped}/${s.harmlessTotal} known harmless strings stripped, ${s.clsBad} wrongly classed`);
  if (process.argv.includes('-v') && v === 'v3') rows.filter(r => !r.pass).forEach(r => console.log(`  GATE ${r.c.id} leaked=${JSON.stringify(r.leaked)} lost=${JSON.stringify(r.lost)} -> ${r.g.redacted}`));
  if (v === 'v3' && (s.leaks || s.lost || s.clsBad)) bad = true;
}
const log = [], r = E.run(D.TUNED[0]); E.logEntry(log, 'a', r); E.logEntry(log, 'b', r);
const ok = E.verifyLog(log).ok; log[0].route = 'auto'; const caught = !E.verifyLog(log).ok;
console.log(`audit chain verifies=${ok} tamper caught=${caught}`);
if (!ok || !caught) bad = true;
process.exit(bad ? 1 : 0);
