import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreJobMatch, parseStatements, requiredYears, WEIGHTS } from '../src/job-matching.js';
import { profile, jobs } from './fixtures/job-samples.mjs';

const scores = Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, scoreJobMatch(job, profile)]));

test('weights total 100', () => {
  assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

for (const name of ['headOfIt', 'headOfItSecurity', 'directorIt', 'ciso', 'directorCyber', 'grcLead', 'fractionalCiso']) {
  test(`strong match: ${name}`, () => {
    const result = scores[name];
    assert.ok(result.score >= 80, `${name} scored ${result.score}: ${JSON.stringify(result, null, 1)}`);
    assert.equal(result.recommendation, 'APPLY');
  });
}

for (const name of ['headOfSales', 'securityAnalyst', 'softwareDirector']) {
  test(`poor match: ${name}`, () => {
    const result = scores[name];
    assert.ok(result.score < 60, `${name} scored ${result.score}`);
    assert.equal(result.recommendation, 'SKIP');
  });
}

test('generic buzzwords alone do not make a strong match', () => {
  assert.ok(scores.buzzwords.score < 70, String(scores.buzzwords.score));
  assert.notEqual(scores.buzzwords.recommendation, 'APPLY');
});

test('a missing mandatory certification is reported and blocks Apply', () => {
  const result = scores.cisoNeedsCissp;
  assert.match(result.essential_gaps.join(), /CISSP/);
  assert.ok(result.score <= 65);
  assert.notEqual(result.recommendation, 'APPLY');
  assert.ok(scores.ciso.score - result.score >= 15);
});

test('a certification alternative the candidate holds is accepted', () => {
  const job = { ...jobs.ciso, description: jobs.ciso.description + '\nMust hold CISSP or CISM.' };
  assert.deepEqual(scoreJobMatch(job, profile).essential_gaps, []);
});

test('with no industries listed, any industry is fine', () => {
  assert.deepEqual(scores.bankingCiso.essential_gaps, []);
  assert.equal(scores.bankingCiso.score, scores.ciso.score);
  assert.equal(scores.bankingCiso.dimensions.industry.score, 10);
  assert.match(scores.bankingCiso.weak.join(), /Banking.*not counted against you/);
});

test('with industries listed, a different mandatory industry is a gap', () => {
  const listed = { ...profile, candidate: { ...profile.candidate, industries: ['Manufacturing'] } };
  const result = scoreJobMatch(jobs.bankingCiso, listed);
  assert.match(result.essential_gaps.join(), /Banking/);
  assert.notEqual(result.recommendation, 'APPLY');
});

test('nothing is credited to a candidate with an empty background', () => {
  const empty = { ...profile, keywords: [], candidate: {} };
  const result = scoreJobMatch(jobs.ciso, empty);
  assert.ok(result.score < scores.ciso.score);
  assert.ok(!result.strengths.some((s) => /^(Technical|Security and GRC|Certification)/.test(s)));
});

test('word matching does not match inside other words', () => {
  const job = { ...jobs.ciso, description: 'We value sapient, pampered and awesome people. '.repeat(12) };
  const result = scoreJobMatch(job, profile);
  assert.ok(![...result.missing, ...result.essential_gaps].some((m) => /ERP|Identity|AWS/.test(m)));
});

test('Bangalore and Bengaluru are the same place', () => {
  const result = scoreJobMatch({ ...jobs.headOfIt, location: 'Bangalore, India' }, profile);
  assert.equal(result.dimensions.location.score, 10);
});

test('crowded postings are deprioritised and not recommended to Apply', () => {
  const result = scoreJobMatch({ ...jobs.headOfIt, applicant_count: 450 }, profile);
  assert.equal(result.deprioritised, true);
  assert.equal(result.recommendation, 'REVIEW');
  assert.equal(result.score, scores.headOfIt.score);
});

test('a very short description cannot score as a strong match', () => {
  const result = scoreJobMatch({ ...jobs.ciso, description: 'CISO wanted. Cybersecurity and ISO 27001.' }, profile);
  assert.ok(result.score <= 65);
});

test('preferred requirements are told apart from essential ones', () => {
  const statements = parseStatements('Requirements:\n- 15+ years of IT experience\nNice to have:\n- AWS');
  assert.deepEqual(statements.map((s) => s.level), ['essential', 'preferred']);
  assert.equal(requiredYears(statements), 15);
});

test('a different job is not matched just because its title mentions security', () => {
  for (const title of ['Public Relations Director, Cybersecurity', 'Regional Sales Director, National Security', 'Head of Physical Security']) {
    const result = scoreJobMatch({ ...jobs.ciso, title }, profile);
    assert.ok(result.score <= 35, `${title} scored ${result.score}`);
  }
});

test('any one cloud platform meets a list of alternatives', () => {
  const job = { ...jobs.ciso, description: jobs.ciso.description + '\nExperience with AWS, Azure or GCP.' };
  assert.equal(scoreJobMatch(job, profile).missing.filter((m) => m.includes('AWS')).length, 1);
  const withAzure = { ...profile, candidate: { ...profile.candidate, skills: [...profile.candidate.skills, 'Azure'] } };
  assert.ok(!scoreJobMatch(job, withAzure).missing.some((m) => m.includes('AWS')));
});
