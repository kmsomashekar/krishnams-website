// Deterministic, explainable role-suitability scoring for the Job Feed.
// Pure functions only: no database, network or AI calls.
//
// The score compares what a job description asks for with what the search
// profile says the candidate has. Anything the profile does not list is
// reported as missing; nothing is assumed on the candidate's behalf.

export const MATCH_VERSION = 2;

export const WEIGHTS = {
  title: 20,
  leadership: 20,
  technical: 20,
  security: 15,
  industry: 10,
  location: 10,
  employment: 5
};

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
}

const hasTerm = (paddedText, term) => paddedText.includes(` ${term} `);
const pad = (value) => ` ${normalizeText(value)} `;

function concept(label, ...aliases) {
  return { label, terms: [label, ...aliases].map(normalizeText) };
}

const TECHNICAL = [
  concept('IT infrastructure', 'infrastructure'),
  concept('IT operations', 'global it', 'it services', 'end user computing', 'enterprise it'),
  concept('Cloud', 'cloud computing', 'cloud infrastructure', 'cloud migration', 'cloud modernisation', 'cloud modernization'),
  // One entry, so "AWS, Azure or GCP" counts once and any one of them meets it.
  concept('AWS / Azure / GCP', 'aws', 'amazon web services', 'azure', 'microsoft azure', 'gcp', 'google cloud'),
  concept('Networking', 'network', 'networks', 'sd wan', 'firewalls'),
  concept('Data centre', 'data center', 'datacenter', 'datacentre'),
  concept('Microsoft 365', 'm365', 'office 365'),
  concept('ERP', 'sap', 'oracle erp', 'dynamics 365'),
  concept('ITIL / service management', 'itil', 'itsm', 'service management', 'service desk'),
  concept('Disaster recovery / BCP', 'disaster recovery', 'business continuity', 'bcp', 'bcp dr'),
  concept('DevOps', 'devsecops', 'ci cd', 'site reliability'),
  concept('Kubernetes', 'containers', 'docker'),
  concept('Software development', 'software engineering', 'product engineering', 'coding', 'programming', 'full stack'),
  concept('Data and analytics', 'data engineering', 'data platform', 'analytics', 'business intelligence'),
  concept('AI / machine learning', 'machine learning', 'artificial intelligence', 'generative ai', 'genai', 'llm')
];

const SECURITY = [
  concept('Cybersecurity', 'cyber security', 'information security', 'infosec', 'it security'),
  concept('Security governance', 'information security governance', 'security strategy', 'security policies', 'security programme', 'security program'),
  concept('ISO 27001', 'iso iec 27001', 'iso27001', 'isms'),
  concept('Risk management', 'cyber risk', 'enterprise risk', 'it risk', 'risk assessment', 'risk assessments', 'erm'),
  concept('Vendor risk management', 'vendor risk', 'third party risk', 'tprm'),
  concept('Audit and compliance', 'compliance', 'audit', 'audits', 'it audit', 'regulatory'),
  concept('GRC', 'governance risk and compliance', 'governance risk compliance'),
  concept('SOC / SIEM', 'siem', 'security operations', 'security operations centre', 'security operations center', 'threat detection'),
  concept('Incident response', 'incident management', 'crisis management'),
  concept('Identity and access management', 'iam', 'identity management', 'privileged access', 'pam'),
  concept('Application security', 'appsec', 'secure sdlc', 'product security'),
  concept('Penetration testing', 'vapt', 'ethical hacking', 'red team', 'red teaming'),
  concept('Zero trust'),
  concept('Data privacy', 'gdpr', 'dpdp', 'privacy', 'data protection'),
  concept('NIST', 'nist csf'),
  concept('PCI DSS', 'pci'),
  concept('SOC 2', 'soc2', 'soc 2 type ii'),
  concept('OT security', 'ics security', 'scada')
];

const CERTIFICATIONS = [
  concept('CISSP'), concept('CISM'), concept('CISA'), concept('CCISO'), concept('CRISC'),
  concept('CCSP'), concept('CEH'), concept('OSCP'), concept('PMP'),
  concept('ISO 27001 Lead Auditor', 'iso iec 27001 lead auditor', 'iso 27001 la', 'iso27001 la'),
  concept('ISO 27001 Lead Implementer', 'iso iec 27001 lead implementer', 'iso 27001 li'),
  concept('ITIL certification', 'itil certified', 'itil v4', 'itil 4', 'itil foundation'),
  concept('MBA'),
  concept('Chartered Accountant')
];

const INDUSTRIES = [
  concept('Banking and financial services', 'banking', 'bfsi', 'financial services', 'fintech', 'nbfc'),
  concept('Insurance', 'insurtech'),
  concept('Healthcare', 'hospital', 'hospitals', 'healthtech'),
  concept('Pharmaceuticals', 'pharma', 'pharmaceutical', 'life sciences', 'biotech'),
  concept('Manufacturing', 'industrial', 'factory'),
  concept('Automotive'),
  concept('Retail and e-commerce', 'retail', 'e commerce', 'ecommerce'),
  concept('Telecom', 'telecommunications'),
  concept('SaaS / software product', 'saas', 'software product'),
  concept('Government', 'public sector', 'defence', 'defense'),
  concept('Energy and utilities', 'oil and gas', 'utilities', 'power sector')
];

const LEADERSHIP_SIGNALS = [
  'lead a team', 'leading teams', 'team leadership', 'people management', 'manage a team', 'managing teams',
  'strategy', 'roadmap', 'budget', 'board', 'executive', 'stakeholder', 'stakeholders', 'cxo', 'ceo', 'cto', 'cio',
  'vendor management', 'leadership team', 'direct reports'
];

// ---------------------------------------------------------------------------
// Job description parsing
// ---------------------------------------------------------------------------

const PREFERRED_MARKER = /\b(preferred|preferably|nice[- ]to[- ]have|good[- ]to[- ]have|desirable|desired|advantage(ous)?|a plus|bonus|ideally)\b/i;
const ESSENTIAL_MARKER = /\b(must|mandatory|required|essential|requires?|minimum|need(ed|s)? to)\b/i;

// Splits a JD into statements and labels each as essential, preferred or normal,
// using both section headings and wording inside the statement.
export function parseStatements(description) {
  const statements = [];
  let section = 'normal';
  const lines = String(description ?? '').split(/\r?\n|(?<=[.;!?])\s+(?=[A-Z0-9])|\s*[•●▪]\s*/);
  for (const raw of lines) {
    const line = raw.replace(/^\s*([-*–]|\d+[.)])\s+/, '').trim();
    if (!line) continue;
    const words = line.split(/\s+/).length;
    const isHeading = words <= 6 && !/[.!?]$/.test(line) && (/:$/.test(line) || /^(requirements?|qualifications?|responsibilities|skills|about|what|who|nice|good|preferred|desired|desirable|must|mandatory|essential|key|your|the role)\b/i.test(line));
    if (isHeading) {
      if (PREFERRED_MARKER.test(line)) section = 'preferred';
      else if (ESSENTIAL_MARKER.test(line) || /\brequirements\b/i.test(line)) section = 'essential';
      else section = 'normal';
      continue;
    }
    let level = section;
    if (PREFERRED_MARKER.test(line)) level = 'preferred';
    else if (/\b(must|mandatory|essential|required)\b/i.test(line)) level = 'essential';
    statements.push({ text: line, norm: ` ${normalizeText(line)} `, level });
  }
  return statements;
}

const LEVEL_RANK = { preferred: 1, normal: 2, essential: 3 };
const LEVEL_WEIGHT = { preferred: 0.4, normal: 1, essential: 2 };

// Returns the concepts a JD mentions, each with its strongest requirement level.
function findConcepts(catalogue, statements, extraText = '') {
  const found = [];
  for (const item of catalogue) {
    let level = null;
    for (const statement of statements) {
      if (!item.terms.some((term) => hasTerm(statement.norm, term))) continue;
      if (!level || LEVEL_RANK[statement.level] > LEVEL_RANK[level]) level = statement.level;
    }
    if (!level && extraText && item.terms.some((term) => hasTerm(extraText, term))) level = 'normal';
    if (level) found.push({ ...item, level });
  }
  return found;
}

// A concept counts as held only if the candidate's own lists mention it.
function candidateHas(item, candidateEntries) {
  return candidateEntries.some((entry) => item.terms.some((term) => hasTerm(entry, term)));
}

export function requiredYears(statements) {
  let required = null;
  for (const { text, level } of statements) {
    if (level === 'preferred') continue;
    const match = text.match(/(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years|yrs)\b/i);
    if (!match || !/experience|leadership|\brole\b|in it\b|management/i.test(text)) continue;
    const years = Number(match[1]);
    if (years <= 40 && (required === null || years > required)) required = years;
  }
  return required;
}

// ---------------------------------------------------------------------------
// Title analysis
// ---------------------------------------------------------------------------

function normalizeTitle(title) {
  return ` ${normalizeText(title)} `
    .replace(/ chief information security officer /g, ' ciso ')
    .replace(/ chief information officer /g, ' cio ')
    .replace(/ chief technology officer /g, ' cto ')
    .replace(/ (vice president|svp|avp|evp) /g, ' vp ')
    .replace(/ (virtual|fractional|interim) ciso /g, ' ciso ')
    .replace(/ vciso /g, ' ciso ')
    .replace(/ information technology /g, ' it ')
    .replace(/ information security /g, ' security ')
    .replace(/ cyber security /g, ' cybersecurity ');
}

const SENIORITY = [
  [4, /\b(ciso|cio|cto|cso|chief|vp|head|director|gm|general manager)\b/],
  [3, /\b(senior manager|sr manager|associate director|deputy|principal)\b/],
  [2, /\b(manager|lead|leader|leadership|architect|consultant|advisor|adviser)\b/],
  [1, /\b(engineer|analyst|specialist|administrator|developer|executive|officer|associate|intern|trainee|technician|auditor)\b/]
];

const DOMAINS = {
  it: /\b(it|cio|technology|digital)\b/,
  infrastructure: /\b(infrastructure|infra|cloud|network|operations)\b/,
  security: /\b(security|cybersecurity|cyber|ciso|infosec)\b/,
  grc: /\b(grc|risk|compliance|governance|audit|privacy|resilience)\b/
};

// A different job even when the title also mentions security or IT.
const DIFFERENT_JOB = /\b(sales|marketing|public relations|communications|counsel|legal|product management|product marketing|recruiting|physical security|security guard|loss prevention)\b/;
// A different job unless the title is also about security ("Director, Financial Security").
const OTHER_FUNCTIONS = /\b(finance|financial|hr|human resources|talent|nursing|clinical|store|hotel|logistics|supply chain|procurement|civil|mechanical|production|facilities)\b/;

export function analyzeTitle(title) {
  const t = normalizeTitle(title);
  let level = 0;
  // "Associate Director" and "Deputy ..." sit below Director.
  if (SENIORITY[1][1].test(t)) level = 3;
  else {
    for (const [value, pattern] of SENIORITY) {
      if (pattern.test(t)) { level = value; break; }
    }
  }
  const domains = Object.keys(DOMAINS).filter((key) => DOMAINS[key].test(t));
  const different = DIFFERENT_JOB.test(t);
  const otherFunction = different || OTHER_FUNCTIONS.test(t);
  const unrelated = different || (otherFunction && !domains.includes('security'));
  return { normalized: t.trim(), level, domains: unrelated ? [] : domains, otherFunction };
}

function scoreTitle(jobTitle, targetTitles) {
  const job = analyzeTitle(jobTitle);
  const targets = targetTitles.map(analyzeTitle).filter((t) => t.normalized);
  if (targets.some((t) => t.normalized === job.normalized)) return { ratio: 1, job, kind: 'exact' };

  const targetDomains = new Set(targets.flatMap((t) => t.domains));
  const relevant = targets.length ? job.domains.some((d) => targetDomains.has(d)) : job.domains.length > 0;
  if (!relevant) return { ratio: job.level >= 4 && !job.otherFunction ? 0.25 : 0, job, kind: 'unrelated' };
  if (job.level >= 4) {
    const close = targets.some((t) => t.level >= 4 && t.domains.length && t.domains.every((d) => job.domains.includes(d)));
    return { ratio: close ? 0.95 : 0.85, job, kind: 'leadership' };
  }
  if (job.level === 3) return { ratio: 0.65, job, kind: 'near' };
  if (job.level === 2) return { ratio: 0.4, job, kind: 'manager' };
  return { ratio: 0.1, job, kind: 'junior' };
}

// ---------------------------------------------------------------------------
// Location and employment
// ---------------------------------------------------------------------------

const CITY_ALIASES = [
  ['bengaluru', 'bangalore'], ['chennai', 'madras'], ['mumbai', 'bombay'], ['gurugram', 'gurgaon'],
  ['delhi', 'new delhi', 'delhi ncr', 'ncr'], ['pune'], ['hyderabad'], ['kolkata', 'calcutta'], ['noida'],
  ['ahmedabad'], ['kochi', 'cochin'], ['coimbatore'], ['mysuru', 'mysore']
];
const INDIA = /\b(india|bengaluru|bangalore|chennai|madras|mumbai|bombay|pune|hyderabad|delhi|ncr|gurugram|gurgaon|noida|kolkata|calcutta|ahmedabad|kochi|cochin|coimbatore|mysuru|mysore|jaipur|indore|chandigarh|nagpur|thiruvananthapuram|trivandrum)\b/;
const NO_SPONSORSHIP = /(no|not (able|in a position) to|unable to|cannot|will not|do not|does not)\s+(offer |provide )?(visa )?sponsor|sponsorship (is )?not (available|offered|provided)|(citizens|nationals|permanent residents) only|must (already )?(have|hold) (the )?(legal )?right to work|security clearance (is )?required/i;

const aliasesFor = (city) => CITY_ALIASES.find((group) => group.includes(city)) ?? [city];

function scoreLocation(location, preferred, description) {
  const where = pad(location);
  if (!where.trim()) return { ratio: 0.5, kind: 'unknown' };
  const hit = preferred.map(normalizeText).filter(Boolean)
    .find((city) => aliasesFor(city).some((alias) => hasTerm(where, alias)));
  if (hit || !preferred.length) return { ratio: 1, kind: 'preferred' };
  const inIndia = INDIA.test(where);
  if (!inIndia && NO_SPONSORSHIP.test(description)) return { ratio: 0, kind: 'blocked' };
  if (/\bremote\b/.test(where)) return { ratio: inIndia || where.trim() === 'remote' ? 1 : 0.6, kind: 'remote' };
  return inIndia ? { ratio: 0.5, kind: 'other-india' } : { ratio: 0.4, kind: 'overseas' };
}

const EMPLOYMENT = [
  ['full time', /\b(full time|fulltime|permanent)\b/],
  ['part time', /\bpart time\b/],
  ['contract', /\b(contract|contractual|fixed term|temporary)\b/],
  ['consulting', /\b(consulting|consultant|consultancy|advisory|retainer)\b/],
  ['fractional', /\b(fractional|virtual|interim|vciso)\b/],
  ['internship', /\b(intern|internship)\b/]
];
const employmentKinds = (value) => {
  const text = normalizeText(value);
  return EMPLOYMENT.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
};

function scoreEmployment(jobType, title, wanted) {
  const job = [...new Set([...employmentKinds(jobType), ...employmentKinds(title).filter((k) => k === 'fractional')])];
  const preferred = new Set(wanted.flatMap(employmentKinds));
  if (!preferred.size) return { ratio: 1, kind: 'any' };
  if (!job.length) return { ratio: 0.6, kind: 'unknown' };
  return job.some((k) => preferred.has(k)) ? { ratio: 1, kind: 'match' } : { ratio: 0, kind: 'mismatch' };
}

// ---------------------------------------------------------------------------
// Quick screen
// ---------------------------------------------------------------------------

// For postings known only by title and location (job alert emails). It is a
// first filter, deliberately not a match score.
export function screenJob(job, profile) {
  const title = scoreTitle(job.title, list(profile?.titles));
  const location = scoreLocation(job.location, list(profile?.locations), '');
  const anywhere = /^(india|anywhere)\b/.test(normalizeText(job.location));
  const placeFits = anywhere || ['preferred', 'remote', 'unknown'].includes(location.kind);

  let level = 'WEAK';
  if (title.ratio >= 0.85) level = placeFits ? 'STRONG' : 'POSSIBLE';
  else if (title.ratio >= 0.4) level = 'POSSIBLE';

  const titleNote = {
    exact: 'Title is one of your target roles.',
    leadership: 'Leadership title in your target area.',
    near: 'Title sits just below Head or Director level.',
    manager: 'Manager or individual-lead title, below your target level.',
    junior: 'Individual contributor title, well below your target level.',
    unrelated: 'Title is outside your target IT, security and GRC roles.'
  }[title.kind];
  return { screen: level, reasons: [titleNote, ...(placeFits ? [] : ['Location is not one of your preferred cities.'])] };
}

// One spelling per city, so "Bangalore" and "Bengaluru, Karnataka" compare equal.
export function cityKey(location) {
  const where = pad(location);
  const group = CITY_ALIASES.find((names) => names.some((name) => hasTerm(where, name)));
  return group ? group[0] : where.trim();
}

export const isIndia = (location) => INDIA.test(pad(location));

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

const list = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim()) : []);
const labels = (items) => items.map((item) => item.label).join(', ');

// Share of the asked-for concepts the candidate holds, weighted by how strongly
// each is asked for. The prior stops a single generic mention scoring full marks.
function coverage(asked, entries, whenSilent) {
  if (!asked.length) return { ratio: whenSilent, held: [], missing: [] };
  const held = [];
  const missing = [];
  let have = 0;
  let total = 0;
  for (const item of asked) {
    const weight = LEVEL_WEIGHT[item.level];
    total += weight;
    if (candidateHas(item, entries)) { held.push(item); have += weight; } else missing.push(item);
  }
  return { ratio: (have + 0.4) / (total + 1), held, missing };
}

export function scoreJobMatch(job, profile) {
  const candidate = profile?.candidate ?? {};
  const skills = [...list(candidate.skills), ...list(profile?.keywords)].map(pad);
  const certifications = list(candidate.certifications).map(pad);
  const industries = list(candidate.industries).map(pad);
  const years = Number.isFinite(candidate.years_experience) && candidate.years_experience > 0 ? candidate.years_experience : null;

  const statements = parseStatements(job.description);
  const descriptionLength = String(job.description ?? '').trim().length;
  const titleText = pad(job.title);

  const strengths = [];
  const missing = [];
  const weak = [];
  const concerns = [];
  const essentialGaps = [];

  // Role and title
  const title = scoreTitle(job.title, list(profile?.titles));
  if (title.kind === 'exact') strengths.push('Title is one of your target roles.');
  else if (title.kind === 'leadership') strengths.push('Leadership title in your target area.');
  else if (title.kind === 'near') weak.push('Title sits just below Head or Director level.');
  else if (title.kind === 'manager') weak.push('Manager or individual-lead title, below your target level.');
  else if (title.kind === 'junior') concerns.push('Individual contributor title, well below your target level.');
  else concerns.push('Title is outside your target IT, security and GRC roles.');

  // Leadership and experience
  const signals = LEADERSHIP_SIGNALS.filter((s) => statements.some((st) => hasTerm(st.norm, s)));
  const levelFit = [0.5, 0.05, 0.55, 0.8, 1][title.job.level];
  const signalFit = Math.min(1, signals.length / 3);
  const roleFit = 0.7 * levelFit + 0.3 * signalFit;
  const asked = requiredYears(statements);
  let yearsFit = 0.7;
  if (asked !== null && years !== null) {
    if (years >= asked) {
      yearsFit = asked >= 10 ? 1 : asked >= 6 ? 0.6 : 0.3;
      if (asked >= 10) strengths.push(`Asks for ${asked}+ years of experience; you list ${years}.`);
      else weak.push(`Asks for only ${asked}+ years, which suggests a more junior role than your ${years} years.`);
    } else {
      yearsFit = 0;
      essentialGaps.push(`${asked}+ years of experience (you list ${years})`);
    }
  } else if (asked !== null) weak.push(`Asks for ${asked}+ years; add your years of experience to the search profile.`);
  if (title.job.level >= 3 && signals.length >= 3) strengths.push('Leadership scope (strategy, teams, stakeholders) is explicit.');

  // Technical and security / GRC
  const technicalAsked = findConcepts(TECHNICAL, statements, titleText);
  const securityAsked = findConcepts(SECURITY, statements, titleText);
  const securityRole = title.job.domains.includes('security') || title.job.domains.includes('grc');
  const technical = coverage(technicalAsked, skills, securityRole ? 0.7 : 0.4);
  const security = coverage(securityAsked, skills, securityRole ? 0.3 : 0.6);
  if (technical.held.length) strengths.push(`Technical: ${labels(technical.held)}.`);
  if (security.held.length) strengths.push(`Security and GRC: ${labels(security.held)}.`);
  for (const item of [...technical.missing, ...security.missing]) {
    if (item.level === 'essential') essentialGaps.push(item.label);
    else missing.push(item.level === 'preferred' ? `${item.label} (preferred)` : item.label);
  }
  if (!technicalAsked.length && !securityAsked.length) weak.push('The description names no specific technical or security skills.');

  // Certifications and qualifications. Alternatives named together
  // ("CISSP or CISM") are satisfied by any one of them.
  let certificationGap = false;
  for (const statement of statements) {
    const named = CERTIFICATIONS.filter((item) => item.terms.some((term) => hasTerm(statement.norm, term)));
    if (!named.length) continue;
    const held = named.filter((item) => candidateHas(item, certifications));
    const alternatives = /\bor\b|\/|\bone of\b|\bany of\b|such as|e\.g\.|\blike\b/i.test(statement.text);
    const lacking = named.filter((item) => !held.includes(item));
    if (held.length) strengths.push(`Certification: ${labels(held)}.`);
    if (!lacking.length || (alternatives && held.length)) continue;
    const label = alternatives ? lacking.map((i) => i.label).join(' or ') : labels(lacking);
    if (statement.level === 'essential') { essentialGaps.push(`Certification or qualification: ${label}`); certificationGap = true; }
    else missing.push(statement.level === 'preferred' ? `${label} (preferred)` : label);
  }

  // Industry: an empty list means any industry is fine and never lowers the score.
  // With a list, it counts only when the JD asks for experience in an industry.
  const industryStatements = statements.filter((st) => /experience|background|domain|industry|sector|exposure/i.test(st.text));
  const industryAsked = findConcepts(INDUSTRIES, industryStatements);
  let industryRatio = industries.length ? 0.7 : 1;
  if (industryAsked.length && !industries.length) weak.push(`The posting mentions ${labels(industryAsked)} experience; not counted against you.`);
  else if (industryAsked.length) {
    const held = industryAsked.filter((item) => candidateHas(item, industries));
    if (held.length) { industryRatio = 1; strengths.push(`Industry: ${labels(held)}.`); }
    else if (industryAsked.some((item) => item.level === 'essential')) { industryRatio = 0; essentialGaps.push(`${labels(industryAsked)} experience`); }
    else { industryRatio = industryAsked.every((item) => item.level === 'preferred') ? 0.5 : 0.25; weak.push(`${labels(industryAsked)} background is not in your profile.`); }
  }

  // Location and employment
  const location = scoreLocation(job.location, list(profile?.locations), String(job.description ?? ''));
  if (location.kind === 'preferred') strengths.push('Location is one you prefer.');
  else if (location.kind === 'remote') strengths.push('Remote role.');
  else if (location.kind === 'unknown') weak.push('Location not stated.');
  else if (location.kind === 'blocked') essentialGaps.push('Right to work: the posting rules out sponsorship');
  else weak.push(location.kind === 'overseas' ? 'Overseas location; check that international candidates are accepted.' : 'Location is outside your preferred cities.');

  const employment = scoreEmployment(job.employment_type, job.title, list(profile?.employment_types));
  if (employment.kind === 'mismatch') concerns.push('Employment type is not one you are looking for.');
  else if (employment.kind === 'unknown') weak.push('Employment type not stated.');

  const ratios = {
    title: title.ratio,
    leadership: 0.65 * roleFit + 0.35 * yearsFit,
    technical: technical.ratio,
    security: security.ratio,
    industry: industryRatio,
    location: location.ratio,
    employment: employment.ratio
  };
  const dimensions = Object.fromEntries(Object.entries(WEIGHTS).map(([key, weight]) => [key, { score: Math.round(ratios[key] * weight), max: weight }]));
  let score = Math.round(Object.entries(WEIGHTS).reduce((sum, [key, weight]) => sum + ratios[key] * weight, 0));

  // Caps: problems that strong keyword overlap must not outweigh.
  const cap = (limit) => { score = Math.min(score, limit); };
  if (title.kind === 'unrelated') cap(35);
  if (title.kind === 'junior') cap(45);
  if (essentialGaps.length === 1) cap(certificationGap || location.kind === 'blocked' ? 65 : 74);
  if (essentialGaps.length === 2) cap(60);
  if (essentialGaps.length > 2) cap(50);
  if (descriptionLength < 400) {
    cap(65);
    concerns.push('Description is too short to assess properly; paste the full posting.');
  }

  const applicants = job.applicant_count;
  const crowded = Number.isInteger(applicants) && Number.isInteger(profile?.max_applicants) && applicants > profile.max_applicants;
  if (crowded) concerns.push(`${applicants} applicants, above your limit of ${profile.max_applicants}.`);
  if (profile?.immediate_joiner_priority && /\bimmediate(ly)?\s+(joiner|joining|start|available)|\bjoin immediately\b/i.test(String(job.description ?? ''))) {
    strengths.push('Looking for an immediate joiner.');
  }

  const threshold = Number.isInteger(profile?.min_match_score) ? profile.min_match_score : 80;
  let recommendation = 'SKIP';
  if (score >= threshold && !essentialGaps.length && !crowded) recommendation = 'APPLY';
  else if (score >= Math.min(60, threshold)) recommendation = 'REVIEW';

  return {
    version: MATCH_VERSION,
    score,
    recommendation,
    deprioritised: crowded,
    dimensions,
    strengths: [...new Set(strengths)],
    essential_gaps: [...new Set(essentialGaps)],
    missing: [...new Set(missing)],
    weak,
    concerns
  };
}
