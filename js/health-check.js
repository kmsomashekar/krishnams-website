/*
 * Security Health Check
 * Runs entirely in the visitor's browser. It makes no network requests and
 * uses no cookies or browser storage. Scoring uses fixed rules, not AI.
 */
(function () {
  'use strict';

  // Contact details used on the result page.
  const CONTACT_EMAIL = 'krishna.ms@gmail.com';

  const AREAS = [
    { id: 'people', name: 'Leadership and people' },
    { id: 'access', name: 'Accounts and access' },
    { id: 'systems', name: 'Devices, systems and backups' },
    { id: 'ai', name: 'AI tools and suppliers' },
    { id: 'privacy', name: 'Personal data' },
    { id: 'incident', name: 'When something goes wrong' }
  ];

  const ANSWERS = [
    { id: 'yes', label: 'Yes', credit: 1 },
    { id: 'partly', label: 'Partly', credit: 0.5 },
    { id: 'no', label: 'No', credit: 0 },
    { id: 'unsure', label: 'Not sure', credit: 0 }
  ];

  /*
   * weight: 3 = a gap here often leads directly to serious loss, 2 = important, 1 = supporting.
   * order:  breaks ties between gaps that cost the same points (1 comes first).
   * month:  the earliest month of the 90-day plan in which the action is realistic.
   *         At most four questions may use month 3, so the top five risks always fit the plan.
   */
  const QUESTIONS = [
    {
      id: 'owner', area: 'people', weight: 2, order: 8, month: 1,
      q: 'Is one named person responsible for information security?',
      help: 'It can be part of someone’s job. Answer “Yes” only if they have time for it and leadership knows who it is.',
      risk: 'Nobody clearly owns security',
      why: 'When security is everyone’s job, decisions wait and gaps stay open because each person assumes someone else has them covered.',
      action: 'Name one person who owns security, give them set hours for it each week, and tell the whole company.',
      nist: 'GV.RR-02', iso: 'A.5.2'
    },
    {
      id: 'risks', area: 'people', weight: 2, order: 18, month: 2,
      q: 'Has your leadership team agreed its biggest security risks in writing in the last 12 months?',
      help: 'A single page counts, as long as leadership discussed it and each risk has an owner.',
      risk: 'Leadership hasn’t agreed what matters most',
      why: 'Without an agreed list, money tends to go to the latest product or the loudest worry instead of the risks that could stop the business.',
      action: 'Hold a 90-minute leadership session to list your top risks. Give each one an owner, a decision and a date.',
      nist: 'ID.RA-05', iso: 'Clause 6.1.2'
    },
    {
      id: 'training', area: 'people', weight: 2, order: 13, month: 2,
      q: 'Do all staff get security training at least once a year, including how to spot scam messages?',
      help: 'Include contractors and leadership. A one-off session at joining counts as “Partly”.',
      risk: 'Staff may not recognise a scam',
      why: 'Many attacks start with a convincing message. Staff who have never practised are more likely to click, and less likely to report it quickly.',
      action: 'Run a short session on scam messages for everyone, then a practice phishing test. Praise people who report it, and don’t blame those who click.',
      nist: 'PR.AT-01', iso: 'A.6.3'
    },
    {
      id: 'payments', area: 'people', weight: 3, order: 3, month: 1,
      q: 'Are new bank details and urgent payment requests always confirmed by a second route before you pay?',
      help: 'For example, calling the person on a number you already have, not the one in the message.',
      risk: 'A fake payment request could succeed',
      why: 'Criminals pose as suppliers or senior leaders, and AI now makes fake emails and voices more convincing. Money sent this way is hard to recover.',
      action: 'Make it a rule: confirm any new bank details or urgent payment by calling a known number, and require a second person to approve it.',
      nist: 'PR.AT-01', iso: 'A.5.3'
    },
    {
      id: 'mfa', area: 'access', weight: 3, order: 1, month: 1,
      q: 'Do email, cloud and administrator accounts all need a second step to sign in?',
      help: 'This is multi-factor authentication: a code, an app prompt or a security key as well as the password. Answer “Partly” if some people are exempt.',
      risk: 'One stolen password could open your business',
      why: 'Passwords are regularly stolen or guessed. Without a second step, someone with a password can read email, reset other accounts and pose as your staff.',
      action: 'Turn on multi-factor authentication for every email, cloud and administrator account. Start with administrators and finance, and allow no exemptions for senior people.',
      nist: 'PR.AA-03', iso: 'A.8.5'
    },
    {
      id: 'leavers', area: 'access', weight: 2, order: 9, month: 1,
      q: 'When someone leaves, is all their access removed by the end of their last day?',
      help: 'Think of email, cloud apps, shared passwords, building access and company data on personal phones.',
      risk: 'Former staff may still have access',
      why: 'Forgotten accounts let former staff, or anyone who steals their password, reach your data without being noticed.',
      action: 'Compare your active accounts with your current staff list and close any that don’t match. Then add a leaver checklist for HR and IT to sign together.',
      nist: 'PR.AA-05', iso: 'A.5.18'
    },
    {
      id: 'admin', area: 'access', weight: 2, order: 10, month: 2,
      q: 'Are administrator rights limited to the few people who need them?',
      help: 'Answer “Yes” only if they also use a separate account for administrator work and an ordinary one for email.',
      risk: 'Too many people hold the master keys',
      why: 'If an administrator’s account is taken over, the attacker can switch off protection, copy data and lock everyone out.',
      action: 'List everyone with administrator rights, remove those who don’t need them, and give the rest a separate account for that work.',
      nist: 'PR.AA-05', iso: 'A.8.2'
    },
    {
      id: 'inventory', area: 'systems', weight: 2, order: 17, month: 2,
      q: 'Do you have an up-to-date list of your laptops, servers and cloud services?',
      help: 'Include the apps that teams signed up for themselves.',
      risk: 'You can’t protect what you don’t know about',
      why: 'Forgotten systems and apps don’t get updates, backups or access checks, which makes them an easy way in.',
      action: 'Build one list of devices, systems and cloud services, with an owner for each. Card statements and expense claims will help you find the hidden ones.',
      nist: 'ID.AM-01, ID.AM-02', iso: 'A.5.9'
    },
    {
      id: 'updates', area: 'systems', weight: 3, order: 4, month: 2,
      q: 'Are security updates installed within a set time on all computers, phones and servers?',
      help: 'A common target is two weeks for critical updates. Answer “Partly” if you rely on staff to click “update”.',
      risk: 'Known weaknesses are left open',
      why: 'Once an update is published, attackers can work out the weakness it fixes and look for companies that haven’t installed it.',
      action: 'Turn on automatic updates wherever you can, set a two-week limit for critical ones, and replace anything the maker no longer supports.',
      nist: 'PR.PS-02', iso: 'A.8.8'
    },
    {
      id: 'laptops', area: 'systems', weight: 3, order: 5, month: 2,
      q: 'Does every work laptop have disk encryption and centrally managed protection against malware?',
      help: 'Centrally managed means someone can see which laptops are protected and is told when a threat is found.',
      risk: 'A lost or infected laptop could expose your data',
      why: 'Without encryption, whoever finds a lost laptop may be able to read its files. Without managed protection, one infected laptop can spread to others unseen.',
      action: 'Turn on disk encryption for every laptop, install one managed protection product, and check each week that no laptop is missing.',
      nist: 'PR.DS-01, DE.CM-09', iso: 'A.8.1, A.8.7'
    },
    {
      id: 'backups', area: 'systems', weight: 3, order: 2, month: 1,
      q: 'Is important data backed up automatically, with one copy that an attacker on your network couldn’t change or delete?',
      help: 'Include data in cloud apps. A synced folder is not a backup, because deletions and damage sync too.',
      risk: 'Ransomware could leave you with nothing to restore',
      why: 'Attackers often go for backups first, because a company that can’t restore its data is more likely to pay.',
      action: 'Back up your most important data every day, and keep one copy offline or locked against changes under a separate account.',
      nist: 'PR.DS-11', iso: 'A.8.13'
    },
    {
      id: 'airules', area: 'ai', weight: 2, order: 11, month: 1,
      q: 'Do staff know which AI tools they may use, and what must never be put into them?',
      help: 'For example customer data, passwords, source code or contracts. A one-page policy is enough.',
      risk: 'Confidential data may be going into AI tools',
      why: 'Staff paste in documents to save time. Depending on the tool and its settings, that information may be kept or used by the provider.',
      action: 'Publish a one-page AI policy: the approved tools, what must never be entered, and whom to ask. Give staff an approved tool so they don’t have to work around the rule.',
      nist: 'GV.PO-01', iso: 'A.5.10'
    },
    {
      id: 'aicheck', area: 'ai', weight: 1, order: 19, month: 2,
      q: 'Does a person check AI output before it affects customers, money or hiring?',
      help: 'Answer “Yes” if you don’t use AI for any of these.',
      risk: 'AI mistakes could reach customers or decisions',
      why: 'AI tools can be wrong and still sound certain. Your company remains answerable for the result.',
      action: 'List where AI output is used for customers, money or hiring, and name the person who must approve it in each case.',
      nist: 'GV.PO-01', iso: 'A.5.10'
    },
    {
      id: 'suppliers', area: 'ai', weight: 2, order: 16, month: 3,
      q: 'Do you check a supplier’s security before sharing data with them, and put your requirements in the contract?',
      help: 'Include cloud, payroll, marketing and AI providers.',
      risk: 'A supplier’s breach could become yours',
      why: 'Your customers will hold you responsible for their data, even if a supplier lost it.',
      action: 'List the suppliers that hold your data. Ask the most important ones for proof of their security, and add security and breach-notice terms at the next renewal.',
      nist: 'GV.SC-05, GV.SC-06', iso: 'A.5.19, A.5.20'
    },
    {
      id: 'datamap', area: 'privacy', weight: 2, order: 12, month: 2,
      q: 'Do you know what personal data you hold, where it is and why you need it?',
      help: 'Personal data means anything about an identifiable person: customers, website users, staff and job applicants.',
      risk: 'You may not know what personal data you hold',
      why: 'You can’t protect data, answer a customer’s request or report a leak properly if you don’t know what you have.',
      action: 'Make a simple table of the personal data you hold: what it is, where it sits, why you need it, who can see it and when it should go.',
      nist: 'ID.AM-07', iso: 'A.5.34'
    },
    {
      id: 'notice', area: 'privacy', weight: 2, order: 15, month: 3,
      q: 'Do you tell people clearly why you collect their data, and can they withdraw consent or ask you to correct or delete it?',
      help: 'A copied privacy policy with nobody handling requests counts as “Partly”.',
      risk: 'Your privacy notice and requests may not hold up',
      why: 'Clear notice, consent and handling of requests are central to India’s data protection law, and customers increasingly ask about them.',
      action: 'Rewrite your notices in plain language, make withdrawing consent as easy as giving it, and name one person to answer requests.',
      nist: 'GV.OC-03', iso: 'A.5.34'
    },
    {
      id: 'retention', area: 'privacy', weight: 1, order: 20, month: 3,
      q: 'Do you delete personal data when you no longer need it?',
      help: 'Think of old CVs, former customers, exported spreadsheets and unused databases.',
      risk: 'You are holding data you no longer need',
      why: 'Old data brings no benefit but can still leak. The more you keep, the bigger any breach becomes.',
      action: 'Set a retention period for each type of personal data, check what the law requires you to keep, and delete the rest.',
      nist: 'ID.AM-08', iso: 'A.8.10'
    },
    {
      id: 'logs', area: 'incident', weight: 2, order: 14, month: 3,
      q: 'Do you keep records of sign-ins and key system activity, and does someone act on alerts?',
      help: 'Answer “Partly” if the records exist but nobody looks at them.',
      risk: 'An attacker could go unnoticed',
      why: 'Without records and someone watching, you may first hear of a break-in from a customer or the attacker, with no way to tell what was taken.',
      action: 'Turn on logging for email, cloud and administrator accounts, set how long logs are kept, and send important alerts to a named person.',
      nist: 'PR.PS-04, DE.AE-02', iso: 'A.8.15, A.8.16'
    },
    {
      id: 'plan', area: 'incident', weight: 3, order: 6, month: 2,
      q: 'Do you have a written plan for a cyber attack or data leak?',
      help: 'It should say who decides, whom to call, and which authorities and customers to tell, and by when.',
      risk: 'You would be improvising during an attack',
      why: 'The first hours matter most, and some reporting deadlines are measured in hours. That is a bad time to look for phone numbers.',
      action: 'Write a two-page plan: who decides, whom to call, what to shut down, and whom to notify by when. Print it, then talk through one pretend attack.',
      nist: 'ID.IM-04, RS.MA-01', iso: 'A.5.24'
    },
    {
      id: 'restore', area: 'incident', weight: 3, order: 7, month: 2,
      q: 'In the last 12 months, have you tested restoring a key system from backup?',
      help: 'Answer “Yes” only if it worked and you know how long it took.',
      risk: 'Your backups may not work when you need them',
      why: 'A backup that has never been tested is only a hope. Many problems show up only when someone tries to restore.',
      action: 'Restore one important system from backup, time it, and decide whether the business could wait that long. Repeat at least once a year.',
      nist: 'ID.IM-02, RC.RP-03', iso: 'A.8.13, A.5.30'
    }
  ];

  const BANDS = [
    { min: 85, name: 'Strong', text: 'The essentials are in place. Keep testing them, because security slips quietly when nobody checks.' },
    { min: 65, name: 'Good base', text: 'Much of the groundwork is done. Closing the gaps below will make the biggest difference.' },
    { min: 40, name: 'Partly protected', text: 'Some protection is in place, but there are gaps an attacker could use. Start with the first risks below.' },
    { min: 0, name: 'Exposed', text: 'Several basic protections are missing. Many of the first fixes are quick and cost little.' }
  ];

  const MONTHS = ['Days 1 to 30', 'Days 31 to 60', 'Days 61 to 90'];
  const PER_MONTH = 4;
  const TOP_RISKS = 5;

  // ---------------------------------------------------------------- Scoring

  const credit = id => ANSWERS.find(a => a.id === id).credit;
  const percent = (list, answers) => {
    const possible = list.reduce((sum, q) => sum + q.weight, 0);
    const earned = list.reduce((sum, q) => sum + q.weight * credit(answers[q.id]), 0);
    return Math.round((earned / possible) * 100);
  };

  function assess(answers) {
    const score = percent(QUESTIONS, answers);

    // Points lost decide the order; the fixed order breaks ties.
    const gaps = QUESTIONS
      .map(q => ({ ...q, answer: answers[q.id], lost: q.weight * (1 - credit(answers[q.id])) }))
      .filter(g => g.lost > 0)
      .sort((a, b) => b.lost - a.lost || a.order - b.order);

    // "Strong" is not available while a most-important question is "No" or "Not sure".
    const criticalGap = gaps.some(g => g.weight === 3 && g.lost === 3);
    let band = BANDS.find(b => score >= b.min);
    const capped = band === BANDS[0] && criticalGap;
    if (capped) band = BANDS[1];

    // Naming an owner always opens the plan, because every other action depends on it.
    // After that the biggest gaps choose first; a full month passes its overflow to the next one.
    const plan = [[], [], []];
    const later = [];
    const ownerGap = gaps.find(g => g.id === 'owner');
    gaps.filter(g => g !== ownerGap).forEach(g => {
      let m = g.month - 1;
      while (m < plan.length && plan[m].length >= PER_MONTH) m += 1;
      (m < plan.length ? plan[m] : later).push(g);
    });

    const areas = AREAS.map(a => ({
      name: a.name,
      score: percent(QUESTIONS.filter(q => q.area === a.id), answers)
    }));

    return { score, band, capped, gaps, top: gaps.slice(0, TOP_RISKS), ownerGap, plan, later, areas };
  }

  const level = lost => (lost >= 3 ? 'High' : lost >= 1.5 ? 'Medium' : 'Lower');

  // ------------------------------------------------------------------- Page

  const root = document.getElementById('health-check');
  if (!root) return;

  const $ = id => document.getElementById(id);
  const intro = $('hc-intro');
  const form = $('hc-form');
  const result = $('hc-result');
  const answers = {};
  let step = 0;

  // Builds an element; text is always set as text, never as markup.
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function show(section, focusTarget) {
    [intro, form, result].forEach(s => { s.hidden = s !== section; });
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }

  function questionBlock(q, number) {
    const field = el('fieldset', 'hc-question');
    field.id = 'hc-q-' + q.id;
    const legend = el('legend');
    legend.append(el('span', 'hc-number', number + '.'), ' ' + q.q);
    const help = el('p', 'hc-help', q.help);
    help.id = 'hc-help-' + q.id;
    field.setAttribute('aria-describedby', help.id);
    const options = el('div', 'hc-options');
    ANSWERS.forEach(a => {
      const label = el('label');
      const input = el('input');
      input.type = 'radio';
      input.name = q.id;
      input.id = 'hc-' + q.id + '-' + a.id;
      input.value = a.id;
      input.checked = answers[q.id] === a.id;
      input.addEventListener('change', () => {
        answers[q.id] = a.id;
        field.classList.remove('hc-missing');
        updateProgress();
      });
      label.append(input, el('span', '', a.label));
      options.append(label);
    });
    field.append(legend, help, options);
    return field;
  }

  function updateProgress() {
    const done = Object.keys(answers).length;
    $('hc-progress').value = done;
    $('hc-progress-text').textContent = done + ' of ' + QUESTIONS.length + ' answered';
    if (!root.querySelector('.hc-missing')) $('hc-error').textContent = '';
  }

  /*
   * Each stage gets its own browser history entry, so the browser's Back button
   * moves to the previous part instead of leaving the page. The entries hold
   * only the stage name, never an answer.
   */
  function open(stage) {
    // After a reload or "Start again" the answers are gone, so later stages can't be shown.
    const before = stage === 'result' ? AREAS.length : stage === 'intro' ? 0 : stage;
    const ready = AREAS.slice(0, before).every(a => QUESTIONS.every(q => q.area !== a.id || answers[q.id]));
    if (stage === 'intro' || !ready) show(intro, $('hc-title'));
    else if (stage === 'result') renderResult();
    else { step = stage; renderStep(); }
  }

  function go(stage) {
    history.pushState({ hcStage: stage }, '');
    open(stage);
  }

  function renderStep() {
    const area = AREAS[step];
    $('hc-step-title').textContent = area.name;
    $('hc-step-count').textContent = 'Part ' + (step + 1) + ' of ' + AREAS.length;
    $('hc-questions').replaceChildren(...QUESTIONS
      .map((q, i) => (q.area === area.id ? questionBlock(q, i + 1) : null))
      .filter(Boolean));
    $('hc-next').textContent = step === AREAS.length - 1 ? 'See my result' : 'Next';
    $('hc-error').textContent = '';
    updateProgress();
    show(form, $('hc-step-title'));
  }

  function next() {
    const missing = QUESTIONS.filter(q => q.area === AREAS[step].id && !answers[q.id]);
    if (missing.length) {
      missing.forEach(q => $('hc-q-' + q.id).classList.add('hc-missing'));
      $('hc-error').textContent = missing.length === 1
        ? 'One question still needs an answer. “Not sure” is fine.'
        : missing.length + ' questions still need an answer. “Not sure” is fine.';
      const first = $('hc-q-' + missing[0].id);
      first.scrollIntoView({ block: 'center' });
      first.querySelector('input').focus({ preventScroll: true });
      return;
    }
    if (step < AREAS.length - 1) {
      go(step + 1);
    } else {
      go('result');
    }
  }

  function planItem(g) {
    const item = el('li');
    if (g.answer === 'unsure') item.append(el('strong', '', 'Confirm where you stand first. '));
    item.append(g.action);
    return item;
  }

  function summaryText(r) {
    return [
      'Security Health Check: ' + r.score + ' out of 100 (' + r.band.name + ')',
      '',
      r.top.length ? 'Top risks:' : 'No gaps found in the 20 questions.',
      ...r.top.map((g, i) => (i + 1) + '. ' + g.risk)
    ].join('\n');
  }

  function renderResult() {
    const r = assess(answers);
    const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

    $('hc-date').textContent = 'Completed on ' + today;
    $('hc-score').textContent = r.score;
    $('hc-band').textContent = r.band.name;
    $('hc-band-text').textContent = r.band.text;
    $('hc-cap').hidden = !r.capped;
    $('hc-marker').style.left = r.score + '%';

    $('hc-areas').replaceChildren(...r.areas.map(a => {
      const row = el('div', 'hc-area');
      const track = el('div', 'hc-track');
      const fill = el('div', 'hc-fill');
      fill.style.width = a.score + '%';
      track.append(fill);
      row.append(el('span', 'hc-area-name', a.name), track, el('span', 'hc-area-score', a.score + '%'));
      return row;
    }));

    $('hc-risks-title').textContent = r.top.length === TOP_RISKS ? 'Your top five risks'
      : r.top.length ? 'The risks we found' : 'No gaps found';
    $('hc-no-risks').hidden = r.top.length > 0;
    $('hc-risks').replaceChildren(...r.top.map(g => {
      const item = el('li');
      const head = el('div', 'hc-risk-head');
      head.append(el('h3', '', g.risk), el('span', 'hc-level hc-level-' + level(g.lost).toLowerCase(), level(g.lost)));
      item.append(head, el('p', '', g.why));
      if (g.answer === 'unsure') item.append(el('p', 'hc-unsure', 'You weren’t sure about this one, so check it before you spend money on it.'));
      return item;
    }));

    $('hc-plan').replaceChildren(...MONTHS.map((title, m) => {
      const card = el('section', 'hc-month');
      const list = el('ul');
      if (m === 0 && r.ownerGap) list.append(planItem(r.ownerGap));
      if (m === 0) list.append(el('li', '', 'Put a name and a date against every action in this plan.'));
      r.plan[m].forEach(g => list.append(planItem(g)));
      if (m === 1) list.append(el('li', '', 'Review progress with leadership and clear anything that is stuck.'));
      if (m === 2) list.append(el('li', '', 'Take this check again and compare the two scores.'));
      card.append(el('h3', '', title), list);
      return card;
    }));
    $('hc-later').hidden = r.later.length === 0;
    $('hc-later-list').replaceChildren(...r.later.map(planItem));

    const body = 'Hello Krishna,\n\nI would like to discuss my Security Health Check result.\n\n' + summaryText(r) + '\n\nCompany:\nBest time to talk:\n';
    $('hc-email').href = 'mailto:' + CONTACT_EMAIL + '?subject=' + encodeURIComponent('Security Health Check result') + '&body=' + encodeURIComponent(body);
    $('hc-status').textContent = '';
    show(result, $('hc-result-title'));
  }

  // "How the score works" table, drawn from the same data the score uses.
  const importance = { 3: 'Most important (3)', 2: 'Important (2)', 1: 'Supporting (1)' };
  $('hc-method-rows').replaceChildren(...QUESTIONS.map((q, i) => {
    const row = el('tr');
    row.append(el('td', '', (i + 1) + '. ' + q.q), el('td', '', importance[q.weight]), el('td', '', q.nist), el('td', '', q.iso));
    return row;
  }));
  $('hc-progress').max = QUESTIONS.length;

  $('hc-start').addEventListener('click', () => go(0));
  $('hc-back').addEventListener('click', () => history.back());
  form.addEventListener('submit', event => { event.preventDefault(); next(); });
  $('hc-change').addEventListener('click', () => go(0));
  $('hc-restart').addEventListener('click', () => {
    Object.keys(answers).forEach(key => delete answers[key]);
    go('intro');
  });
  window.addEventListener('popstate', event => {
    if (event.state && event.state.hcStage !== undefined) open(event.state.hcStage);
  });
  history.replaceState({ hcStage: 'intro' }, '');
  $('hc-print').addEventListener('click', () => window.print());
  $('hc-copy').addEventListener('click', () => {
    const text = summaryText(assess(answers));
    const copied = navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('No clipboard'));
    copied.then(
      () => { $('hc-status').textContent = 'Summary copied.'; },
      () => { $('hc-status').textContent = 'Your browser blocked copying. Please use Print or save as PDF.'; }
    );
  });
})();
