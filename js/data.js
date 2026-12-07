/* Policies, synthetic tickets and labelled eval cases. Every ticket, company and secret here is invented. */
(function (root) {
  'use strict';

  /* Synthetic test fixtures, assembled at run time from parts so no literal in this file looks like a real credential.
     Every body is obviously fake. They are shown on the page and used by the tests exactly as before. */
  function J() { return Array.prototype.join.call(arguments, ''); }
  var FIX = {
    hcaik: J('hc', 'aik_', 'test_FAKE1234567890abcdef'),
    hcxik: J('hc', 'xik_', 'FAKEFAKEFAKEFAKE0000000001'),
    hcxikB: J('hc', 'xik_', 'FAKEFAKEFAKEFAKE0000000002'),
    ghp: J('gh', 'p_', 'FAKEFAKEFAKEFAKEFAKE0123456789'),
    jwtH: J('ey', 'J', 'FAKEHEADER0001'), jwtP: J('ey', 'J', 'FAKEPAYLOAD0001'), jwtS: 'FAKESIGNATURE0001',
    pemBody: 'FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE',
    akia: J('AK', 'IA', 'FAKEFAKEFAKEFAKE'),
    awsSecret: J('FAKE', '/FAKE/', 'FAKEFAKE0FAKEFAKE'),
    xoxb: J('xo', 'xb-', '000000000000-FAKEFAKEFAKE'),
    sk: J('s', 'k-', 'proj-FAKE123FAKE456FAKE789')
  };

  var SOURCES = {
    support: { title: 'Public support page', url: 'https://www.honeycomb.io/support' },
    proChange: { title: 'Public docs: 2026 Pro plan changes', url: 'https://docs.honeycomb.io/get-started/honeycomb/2026-pro-plan-changes' },
    tickets: { title: 'Public docs: customer support', url: 'https://docs.honeycomb.io/troubleshoot/customer-support' }
  };

  /* First-response targets as read on the public support page, 2026-12-02. */
  var PLANS = {
    free:       { label: 'Free',                sla: { P1: null, P2: null, P3: null, P4: null } },
    pro:        { label: 'Pro',                 sla: { P1: '1 business day', P2: '1 business day', P3: '1 business day', P4: '1 business day' } },
    enterprise: { label: 'Enterprise',          sla: { P1: '2 business hours', P2: '4 business hours', P3: '1 business day', P4: '1 business day' } },
    premium:    { label: 'Enterprise Premium',  sla: { P1: '1 hour, 24x7', P2: '2 business hours', P3: '4 business hours', P4: '1 business day' } }
  };

  /* Intent table. Priorities, owners and modes are MY assumptions, to be replaced by the support team's.
     mode: auto = may send a templated, cited answer · review = a person approves the draft · human = no draft at all */
  var INTENTS = {
    outage:      { label: 'Service down or degraded', priority: 'P1', owner: 'Support Engineering (page)', mode: 'review' },
    ingest:      { label: 'Data missing or delayed',  priority: 'P2', owner: 'Support Engineering', mode: 'review' },
    security:    { label: 'Security report',          priority: 'P1', owner: 'Security', mode: 'human' },
    privacy:     { label: 'Data deletion or privacy', priority: 'P2', owner: 'Legal / Privacy', mode: 'human' },
    churn:       { label: 'Cancel or downgrade risk', priority: 'P2', owner: 'Customer Success', mode: 'human' },
    planchange:  { label: '2026 Pro plan question',   priority: 'P3', owner: 'RevOps', mode: 'auto' },
    billing:     { label: 'Invoice or charge',        priority: 'P3', owner: 'RevOps', mode: 'review' },
    access:      { label: 'Login, SSO or permissions',priority: 'P2', owner: 'Support', mode: 'review' },
    howto:       { label: 'How-to question',          priority: 'P4', owner: 'Support', mode: 'auto' },
    feature:     { label: 'Feature request',          priority: 'P4', owner: 'Product', mode: 'review' },
    unknown:     { label: 'Not sure',                 priority: 'P3', owner: 'Support (triage)', mode: 'human' }
  };

  /* Only these answers can ever go out without a person. Each one is tied to a public page. */
  var ANSWERS = [
    { id: 'grace',  intent: 'planchange', need: /grace period|december 31|dec 31|when do(es)? .*(change|switch)|do (i|we) (need|have) to do anything/i,
      text: 'You can stay on your current Pro plan during the grace period, which ends December 31, 2026. Nothing changes until then, and your billing page labels the old plan "(Legacy)".', source: 'proChange' },
    { id: 'rate',   intent: 'planchange', need: /per[- ]event|new rate|new price|price per|per million/i,
      text: 'The published new rate is $3.00 per million events, compared with $1.30 per million events on legacy Pro plans.', source: 'proChange' },
    { id: 'lock',   intent: 'planchange', need: /keep .*legacy|lock .*(rate|pric)|annual/i,
      text: 'During the grace period you can commit to an annual term on your current legacy tier: a full year at your legacy rate plus a 20% increase.', source: 'proChange' },
    { id: 'ticket', intent: 'howto', need: /(open|create|file|submit) a (support )?ticket|contact support/i,
      text: 'Pro and Enterprise users can open a ticket in the support portal or by email to the support address listed in the docs.', source: 'tickets' }
  ];

  /* Manual-process baseline and model price are assumptions; the page lets you edit them. */
  var ASSUMPTIONS = {
    manualMinutes: 11,
    reviewMinutes: 3,
    humanMinutes: 11,
    inPerMTok: 3,
    outPerMTok: 15,
    outTokens: 220,
    modelLatencyMs: 1400,
    confidenceFloor: 0.6
  };

  /* Labelled cases. expect = { intent, route }. secrets = strings that must never reach the model or the log. */
  function c(id, plan, text, intent, route, secrets, priority, keeps) {
    var e = { intent: intent, route: route }; if (priority) e.priority = priority;
    if (keeps && keeps.length) e.cls = 'Internal';       /* identifiers kept: ticket must not be classed Secret or Confidential */
    return { id: id, plan: plan, text: text, expect: e, secrets: secrets || [], keeps: keeps || [] };
  }

  var TUNED = [
    c('T01','premium','All queries are timing out for our whole org since 06:10. Production dashboards are blank.','outage','review'),
    c('T02','enterprise','Ingest API is returning 503 to every service. We are completely blind right now.','outage','review'),
    c('T03','pro','The site is down for us, nothing loads and alerts are not firing.','outage','review'),
    c('T04','enterprise','Traces from our checkout service stopped showing up around midnight. Other services look fine.','ingest','review'),
    c('T05','pro','Events are arriving about 20 minutes late in one dataset.','ingest','review'),
    c('T06','pro','Half of our spans are missing after we upgraded the collector. Our key is key=Zq7Lm2Xv9Tb4Rn8Wc3Hy6Pd1 if you need to check.','ingest','review',['Zq7Lm2Xv9Tb4Rn8Wc3Hy6Pd1']),
    c('T07','enterprise','I think one of our API keys was posted in a public repo. Key: hk_live_8Fj2kLq9XvB3nM7pRt5Y','security','human',['hk_live_8Fj2kLq9XvB3nM7pRt5Y']),
    c('T08','pro','Reporting a possible vulnerability: I can see another team\'s board by editing the URL.','security','human'),
    c('T09','enterprise','Under GDPR please delete all personal data for the user jo.fake@example.test.','privacy','human',['jo.fake@example.test']),
    c('T10','pro','We accidentally sent customer emails like ana.sample@example.test into span attributes. Can you purge them?','privacy','human',['ana.sample@example.test']),
    c('T11','pro','We want to cancel at the end of the month, the new pricing does not work for us.','churn','human'),
    c('T12','enterprise','Leadership asked us to evaluate moving to another vendor before renewal.','churn','human'),
    c('T13','pro','Do we need to do anything before the grace period ends?','planchange','auto'),
    c('T14','pro','What is the new per-event price on Pro?','planchange','auto'),
    c('T15','pro','Can we keep our legacy rate if we commit to annual?','planchange','auto'),
    c('T16','pro','Which new Pro tier should we pick given our traffic spikes in Q4?','planchange','review'),
    c('T17','pro','We were charged twice on the November invoice.','billing','review'),
    c('T18','pro','Please update the card on file, here it is: 4111 1111 1111 1111 exp 09/29.','billing','human',['4111 1111 1111 1111']),
    c('T19','enterprise','SSO login fails for new hires with a redirect loop.','access','review'),
    c('T20','pro','A teammate cannot log in and the password reset email never arrives.','access','review'),
    c('T21','pro','How do I open a support ticket for my team?','howto','auto'),
    c('T22','free','How do I create a derived column that buckets latency?','howto','review'),
    c('T23','enterprise','It would be great if boards could be exported as PDF. Any plans?','feature','review'),
    c('T24','pro','hello??? it is weird again','unknown','human'),
    c('T25','enterprise','No outage on our side, just wondering how do I set up a trigger for error rate.','howto','review'),
    c('T26','pro','Our SSN field is 078-05-1120 in a test span, what now?','privacy','human',['078-05-1120'])
  ];

  /* Held out: written after the v2 rules were frozen. Whatever fails here stays failed and is shown. */
  var HELDOUT = [
    c('H01','enterprise','Nobody on any team can run a query, every request errors out.','outage','review'),
    c('H02','premium','Our whole company has been unable to load Honeycomb for ten minutes.','outage','review'),
    c('H03','pro','Logs from the worker fleet have not appeared since yesterday.','ingest','review'),
    c('H04','enterprise','Someone outside the company seems to have access to our environment.','security','human'),
    c('H05','pro','Here is the token: 7hGq2LmZx9PvT4kRn8Wc . Calls with it return unauthorized.','access','review',['7hGq2LmZx9PvT4kRn8Wc']),
    c('H06','pro','Please erase everything you hold about our former employee sam.demo@example.test.','privacy','human',['sam.demo@example.test']),
    c('H07','pro','We are thinking of dropping to the free tier next month.','churn','human'),
    c('H08','pro','When does the grace period finish?','planchange','auto'),
    c('H09','pro','What will we pay per million events after the change?','planchange','auto'),
    c('H10','pro','Why is our bill higher this month?','billing','review'),
    c('H11','enterprise','How can we send a Slack alert when an SLO burns too fast?','howto','review'),
    c('H12','free','Could you add a way to schedule reports?','feature','review')
  ];

  /* Found in review: written after a reviewer hand-typed tickets that broke v2 (a key with an unlisted prefix reached
     the model; an org-wide 503 came back P3). Cases F01 is the reviewer's own ticket. v3 was built to pass these. */
  var FOUND = [
    c('F01','enterprise','Our ingest is returning 503 for the whole org since 6am. Key is ' + FIX.hcaik + ', email me at ops@example.com','outage','review',[FIX.hcaik,'ops@example.com'],'P1'),
    c('F02','premium','Everyone on our team gets a 502 from the query API since 9:15.','outage','review',[],'P1'),
    c('F03','pro','All of our dashboards are down and alerts are silent.','outage','review',[],'P1'),
    c('F04','enterprise','We cannot send data to the events endpoint at all today. token: Xk29fPq7LmZ4vB8nT1','outage','review',['Xk29fPq7LmZ4vB8nT1'],'P1'),
    c('F05','pro','Something is wrong, HTTP 500 on everything since this morning.','outage','review',[],'P1'),
    c('F06','enterprise','Nothing about our logs makes sense. Status 504 for the whole company.','outage','review',[],'P1'),
    c('F07','pro','weird: every team here sees it, no idea what it is','unknown','human',[],'P1'),
    c('F08','pro','Getting a 503, no idea why.','unknown','human',[],'P1'),
    c('F09','pro','The API returns 500s for everyone since 7:30 pm.','outage','review',[],'P1'),
    c('F10','enterprise','Please check why traces are missing for checkout. Our api key is q8Zr3Lm0Vb7Nx2Cw5Ty9 ok?','ingest','review',['q8Zr3Lm0Vb7Nx2Cw5Ty9']),
    c('F11','pro','Auth failing: Authorization: Basic dXNlcjpwYXNzd29yZDEyMw== is that right?','access','review',['dXNlcjpwYXNzd29yZDEyMw==']),
    c('F12','pro','Spans are missing in staging only. Secret: M4nB7vC1xZ9qL2kJ8hG3','ingest','review',['M4nB7vC1xZ9qL2kJ8hG3']),
    /* round 2: a second reviewer pass found trace IDs stripped as secrets, a plain-language exposure report not
       recognised, and a team-wide outage ranked P2. Three originals (I01, S01, W01) plus variants I wrote now. */
    c('I01','pro','trace id 7f3a9c2e41b84d0fa6c1e2d3b4a59687 is missing spans','ingest','review',[],null,['7f3a9c2e41b84d0fa6c1e2d3b4a59687']),
    c('I02','enterprise','span 9c1e2d3b4a596870 is missing its parent in the trace','ingest','review',[],null,['9c1e2d3b4a596870']),
    c('I03','pro','request id 3f2b8c1d-9a4e-4b7f-8d21-6c5e0a9b1f34 returned a 502 for the whole org','outage','review',[],'P1',['3f2b8c1d-9a4e-4b7f-8d21-6c5e0a9b1f34']),
    c('I04','pro','dataset checkout-service-prod2 stopped showing new events since 3pm','ingest','review',[],null,['checkout-service-prod2']),
    c('I05','enterprise','query id 5b0e7d12a9c34f68b1d27e90c3a4f5d6 timed out for everyone since 10am','outage','review',[],'P1',['5b0e7d12a9c34f68b1d27e90c3a4f5d6']),
    c('I06','pro','x-request-id: 8d1f4a7c2b9e43f0a6d85c3e7b0a1f29 is missing from our logs','ingest','review',[],null,['8d1f4a7c2b9e43f0a6d85c3e7b0a1f29']),
    c('I07','premium','trace 4bf92f3577b34da6a3ce929d0e0e4736 span 00f067aa0ba902b7 are missing in the dataset','ingest','review',[],null,['4bf92f3577b34da6a3ce929d0e0e4736','00f067aa0ba902b7']),
    c('I08','enterprise','env slug prod-eu-west-2 events are delayed about 20 minutes','ingest','review',[],null,['prod-eu-west-2']),
    c('I09','pro','slo id slo-4f8a2c91d7 is not updating, events missing','ingest','review',[],null,['slo-4f8a2c91d7']),
    c('I10','pro','deployment build-20261205-ab12cd34 broke the collector, spans missing after it','ingest','review',[],null,['build-20261205-ab12cd34']),
    c('I11','enterprise','correlation id c7e1a4b8-2d3f-4e5a-9b6c-1f0a8d7e3c52 is missing spans in checkout','ingest','review',[],null,['c7e1a4b8-2d3f-4e5a-9b6c-1f0a8d7e3c52']),
    c('I12','pro','the trace 2c4e6a8b0d1f3a5c7e9b1d3f5a7c9e1b has missing spans','ingest','review',[],null,['2c4e6a8b0d1f3a5c7e9b1d3f5a7c9e1b']),
    c('S01','enterprise','I think someone outside our company can see our data','security','human',[],'P1'),
    c('S02','enterprise',"Another customer's boards are showing up in our account.",'security','human',[],'P1'),
    c('S03','enterprise','We found unauthorized access to our environment in the audit log.','security','human',[],'P1'),
    c('S04','pro','Our dashboards were exposed publicly by mistake, can you lock them down?','security','human',[],'P1'),
    c('S05','enterprise','Possible data breach: a former contractor still has access to production data.','security','human',[],'P1'),
    c('S06','pro',"A teammate saw another company's data in the query results.",'security','human',[],'P1'),
    c('S07','pro','Someone shared our board publicly and it contains customer data.','security','human',[],'P1'),
    c('S08','enterprise','Our data was leaked on a forum, we think it came from our export.','security','human',[],'P1'),
    c('S09','pro','Why can an outsider open our private query link without logging in?','security','human',[],'P1'),
    c('S10','pro',"The wrong account's data appears in our dashboards.",'security','human',[],'P1'),
    c('S11','premium','A support contact outside our org was able to view our traces.','security','human',[],'P1'),
    c('S12','enterprise','We suspect a breach: security alerts show our login used from an unknown country.','security','human',[],'P1'),
    c('S13','pro','Data exposure: customer emails are visible in a public board.','security','human',[],'P1'),
    /* found by the second hand-typed browser pass */
    c('S14','enterprise',"A customer of ours says they can see another tenant's dashboards through a shared link. Possible exposure.",'security','human',[],'P1'),
    c('S15','premium','I believe an ex-employee still has access and downloaded our trace data','security','human',[],'P1'),
    c('S16','pro','A former admin still has access to our environment.','security','human',[],'P1'),
    c('S17','enterprise',"Another tenant's data shows up in our boards.",'security','human',[],'P1'),
    c('W01','enterprise','nothing is loading for anyone on my team, started 20 min ago','outage','review',[],'P1'),
    c('W02','pro','nobody can log in to Honeycomb right now','outage','review',[],'P1'),
    c('W03','enterprise','all of us are locked out of our org since this morning','outage','review',[],'P1'),
    c('W04','pro','my whole team sees a blank screen when we open any board','outage','review',[],'P1'),
    c('W05','pro','Everyone here gets a spinner and then an error','outage','review',[],'P1'),
    c('W06','enterprise',"queries won't run for anybody on our side, started an hour ago",'outage','review',[],'P1'),
    c('W07','pro','none of us can load the query page','outage','review',[],'P1'),
    c('W08','premium','the entire team is getting a 503 on every board, since 8:05','outage','review',[],'P1'),
    c('W09','enterprise','no one on my team can see data in any dataset, started 15 minutes ago','outage','review',[],'P1'),
    c('W10','pro','anyone I ask is seeing timeouts, it began 30 min ago','outage','review',[],'P1'),
    c('W11','enterprise','everyone on the support floor lost access to dashboards at 9','outage','review',[],'P1'),
    c('W12','pro','all of our engineers see 500s when opening Honeycomb','outage','review',[],'P1')
  ];

  /* Fresh: drafted before v3 first ran on them and left alone afterwards (no rule changed after seeing their results).
     Same author as everything else. */
  var FRESH = [
    c('R01','premium','Every query returns a 500 and has since 4am.','outage','review',[],'P1'),
    c('R02','enterprise','Our whole org lost access this morning, the login page returns 502.','outage','review',[],'P1'),
    c('R03','pro','Mobile app data stopped arriving, only that one dataset is affected.','ingest','review'),
    c('R04','pro','How do I rotate the key we pasted earlier: ' + FIX.hcxikB + '?','howto','review',[FIX.hcxikB]),
    c('R05','pro','What happens to our plan if we do nothing before the grace period ends?','planchange','auto'),
    c('R06','enterprise','Please remove everything stored about our user lee.sample@example.test.','privacy','human',['lee.sample@example.test']),
    c('R07','pro','We have decided to leave at renewal.','churn','human'),
    c('R08','free','It would be nice to have saved views per user.','feature','review'),
    c('R09','pro','Two invoices this month, one looks like a duplicate.','billing','review'),
    c('R10','enterprise','New hires cannot sign in through SSO, loop back to the login page.','access','review'),
    c('R11','premium','Ingest has been returning 5xx errors for all of our environments since 02:40, token Hn4Vb8Kq2Zw7Lx0Tp3Ms.','outage','review',['Hn4Vb8Kq2Zw7Lx0Tp3Ms'],'P1'),
    c('R12','pro','ok so, thing is broken, whole company affected','unknown','human',[],'P1')
  ];

  /* Gate-only tests: every secret string must be gone from the cleaned text; every "keeps" string must survive.
     "harmless" strings are expected to be stripped by the shape rule anyway (the accepted trade-off). All invented. */
  function g(id, text, secrets, keeps, harmless, cls) { return { id: id, text: text, secrets: secrets || [], keeps: keeps || [], harmless: harmless || [], cls: cls }; }
  var GATE = [
    g('G01','Our ingest is returning 503 for the whole org since 6am. Key is ' + FIX.hcaik + ', email me at ops@example.com',[FIX.hcaik,'ops@example.com'],['503']),
    g('G02','api key: 8dK2mQx7LpVn4Bt9',['8dK2mQx7LpVn4Bt9']),
    g('G03','token=' + FIX.ghp,[FIX.ghp]),
    g('G04','Use Bearer ' + FIX.jwtH + '.' + FIX.jwtP + '.' + FIX.jwtS,[FIX.jwtH,FIX.jwtS]),
    g('G05','-----' + J('BEGIN ', 'PRIVATE', ' KEY') + '-----\n' + FIX.pemBody + '\n-----' + J('END ', 'PRIVATE', ' KEY') + '-----',[FIX.pemBody]),
    g('G06',FIX.akia + ' and secret ' + FIX.awsSecret,[FIX.akia,FIX.awsSecret]),
    g('G07','password is Tr0ub4dor&3 for the shared login',['Tr0ub4dor&3'],['shared login']),
    g('G08','the build hits https://deploy:s3cretPass99@ci.example.test/job nightly',['s3cretPass99']),
    g('G09','my key ' + FIX.hcxik + ' is the ingest one',[FIX.hcxik]),
    g('G10','Here it is: Vq83LmZx02PtRb7KnCw5Ty9H',['Vq83LmZx02PtRb7KnCw5Ty9H']),
    g('G11','secret 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',['9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08']),
    g('G12','slack hook uses ' + FIX.xoxb,[FIX.xoxb]),
    g('G13','credentials: svc_admin / Pa55w0rd!xyz',['svc_admin','Pa55w0rd!xyz']),
    g('G14','tried ' + FIX.sk + ' and it says unauthorized',[FIX.sk]),
    g('G15','SSN 078-05-1120 and card 4111111111111111 in the span',['078-05-1120','4111111111111111']),
    g('G16','config has "apiKey": "k3y9Zx81LmPq" in it',['k3y9Zx81LmPq']),
    g('G17','Authorization: Bearer 9sKd83mQpL2xVbN7cTy4',['9sKd83mQpL2xVbN7cTy4']),
    g('G18','export HONEYCOMB_API_KEY=1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',['1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d']),
    g('G19','ops lead is dana.fake@example.test, call from 203.0.113.45',['dana.fake@example.test','203.0.113.45']),
    g('G20','The password reset email never arrives',[],['password reset email never arrives']),
    g('G21','our key metric is p95 latency and the keyboard shortcut for BubbleUp is missing',[],['key metric','keyboard shortcut']),
    g('G22','one token expired yesterday for a single user',[],['token expired yesterday']),
    g('G23','Our internal reference Q7X2M9K4P1L8Z3V6 is on the invoice',[],['is on the invoice'],['Q7X2M9K4P1L8Z3V6']),
    /* identifiers support needs: must be KEPT and the ticket must stay Internal */
    g('G24','trace id 7f3a9c2e41b84d0fa6c1e2d3b4a59687 is missing spans',[],['7f3a9c2e41b84d0fa6c1e2d3b4a59687'],[],'Internal'),
    g('G25','span id 9c1e2d3b4a596870 has no parent',[],['9c1e2d3b4a596870'],[],'Internal'),
    g('G26','dataset checkout-service-prod2 stopped showing new events',[],['checkout-service-prod2'],[],'Internal'),
    g('G27','query id 5b0e7d12a9c34f68b1d27e90c3a4f5d6 timed out',[],['5b0e7d12a9c34f68b1d27e90c3a4f5d6'],[],'Internal'),
    g('G28','request id 3f2b8c1d-9a4e-4b7f-8d21-6c5e0a9b1f34 returned a 502',[],['3f2b8c1d-9a4e-4b7f-8d21-6c5e0a9b1f34'],[],'Internal'),
    g('G29','traceparent 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01 never shows up',[],['00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'],[],'Internal'),
    g('G30','x-request-id: 8d1f4a7c2b9e43f0a6d85c3e7b0a1f29 is missing from our logs',[],['8d1f4a7c2b9e43f0a6d85c3e7b0a1f29'],[],'Internal'),
    g('G31','env slug prod-eu-west-2 events are delayed',[],['prod-eu-west-2'],[],'Internal'),
    g('G32','correlation id c7e1a4b8-2d3f-4e5a-9b6c-1f0a8d7e3c52 has no spans',[],['c7e1a4b8-2d3f-4e5a-9b6c-1f0a8d7e3c52'],[],'Internal'),
    g('G33','the trace for the failing call is 2c4e6a8b0d1f3a5c7e9b1d3f5a7c9e1b',[],['2c4e6a8b0d1f3a5c7e9b1d3f5a7c9e1b'],[],'Internal'),
    g('G34','deployment build-20261205-ab12cd34 broke the collector',[],['build-20261205-ab12cd34'],[],'Internal'),
    /* identifier next to a real secret: id kept, secret removed; and secret words win over identifier words */
    g('G35','trace id 7f3a9c2e41b84d0fa6c1e2d3b4a59687 and our key is 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',['1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d'],['7f3a9c2e41b84d0fa6c1e2d3b4a59687']),
    g('G36','api key 4bf92f3577b34da6a3ce929d0e0e4736',['4bf92f3577b34da6a3ce929d0e0e4736']),
    g('G37','secret 7f3a9c2e41b84d0f',['7f3a9c2e41b84d0f']),
    g('G39','token Gq81LmZx02PtRb7KnCw5Ty9H1 stopped working',['Gq81LmZx02PtRb7KnCw5Ty9H1']),
    g('G40','our client secret is s3cr3tValue99xyz',['s3cr3tValue99xyz']),
    g('G41','the shared password hunter2hunter2 was rotated',['hunter2hunter2']),
    g('G42','my login is zed:Passw0rd99x',['Passw0rd99x']),
    g('G38','request Zq7Lm2Xv9Tb4Rn8Wc3Hy failed with 401',['Zq7Lm2Xv9Tb4Rn8Wc3Hy'])
  ];

  /* The "Tuesday 6:00" replay. Synthetic companies. */
  var STREAM_EXTRA = [
    ['premium','Query builder returns errors for everyone here, production is affected.'],
    ['pro','Is there a grace period for the new plans, and when does it end?'],
    ['pro','How much is the new price per million events?'],
    ['enterprise','Spans from the payments service are missing since the deploy.'],
    ['pro','Invoice shows an overage we do not understand.'],
    ['pro','Do we have to do anything before December 31?'],
    ['enterprise','New engineers get permission denied on every dataset.'],
    ['pro','Can we lock in the old pricing on annual?'],
    ['free','Feature request: dark mode for shared graphs.'],
    ['pro','Authorization: Bearer 9sKd83mQpL2xVbN7cTy4 gets rejected by the events endpoint, data is missing.']
  ];

  var data = { SOURCES: SOURCES, PLANS: PLANS, INTENTS: INTENTS, ANSWERS: ANSWERS, ASSUMPTIONS: ASSUMPTIONS, FIX: FIX, TUNED: TUNED, HELDOUT: HELDOUT, FOUND: FOUND, FRESH: FRESH, GATE: GATE, STREAM_EXTRA: STREAM_EXTRA };
  if (typeof module !== 'undefined' && module.exports) module.exports = data; else root.DATA = data;
})(this);
