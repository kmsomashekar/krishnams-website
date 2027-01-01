// Representative job descriptions written for testing; not real postings.
export const profile = {
  titles: ['Head of IT', 'Head of IT & Security', 'Head - IT Infrastructure', 'Director of IT', 'Director - IT & Security', 'CISO', 'Director Cybersecurity', 'Head of GRC', 'Head of Enterprise Risk', 'Fractional CISO', 'Virtual CISO'],
  locations: ['Bengaluru', 'Chennai', 'Hyderabad', 'Pune'],
  employment_types: ['Full-time', 'Consulting', 'Fractional', 'Contract'],
  keywords: ['IT Infrastructure', 'Cybersecurity', 'Cloud', 'GRC', 'ISO 27001', 'Risk Management', 'Security Governance', 'IT Operations'],
  candidate: {
    years_experience: 25,
    skills: ['IT Operations', 'IT Infrastructure', 'Cloud', 'Cybersecurity', 'Information Security Governance', 'ISO 27001', 'Risk Management', 'Vendor Risk Management', 'Audit and Compliance', 'GRC'],
    certifications: ['CISM', 'CCISO', 'ISO 27001 Lead Auditor'],
    industries: []
  },
  min_match_score: 80,
  max_applicants: 300
};

// Real postings open with a paragraph about the employer; without one these
// samples would trip the too-short-to-assess limit.
const intro = `About the role: this is a permanent senior appointment in a growing organisation with offices in several
countries. You will join at an important stage, work closely with colleagues in many functions and have the
freedom to shape how the work is done over the coming years.\n`;

const job = (title, description, extra = {}) => ({ title, description: intro + description, location: 'Bengaluru', employment_type: 'Full-time', ...extra });

const ciso = `We are hiring a CISO to own information security across the company.
Responsibilities:
- Define the security strategy and roadmap and report to the board and CEO.
- Run the ISO 27001 ISMS, security governance, risk management and vendor risk.
- Lead audits, compliance and incident response, and manage a team of specialists.
Requirements:
- 15+ years of experience in IT and security leadership.
- CISM, CISSP or CCISO certification.
- Experience securing cloud infrastructure.
Nice to have:
- Exposure to SOC 2.`;

export const jobs = {
  headOfIt: job('Head of IT', `Lead global IT for a product company.
Responsibilities:
- Own IT strategy, budget and roadmap and work with executive stakeholders.
- Run IT infrastructure, networks, cloud and Microsoft 365 operations.
- Manage vendors, IT audits and cybersecurity, and lead a team across sites.
Requirements:
- 18+ years of experience in IT with team leadership.
- Experience with ISO 27001 and risk management.`),
  headOfItSecurity: job('Head of IT & Security', `You will lead both IT operations and information security.
- Set strategy and budget, present to the board and manage a team.
- Infrastructure and cloud modernisation, disaster recovery, and service desk.
- Security governance, ISO 27001, compliance audits and third party risk.
Requirements:
- 15+ years of experience, including leadership of IT and security teams.
- CISM or equivalent certification preferred.`, { location: 'Hyderabad' }),
  directorIt: job('Director of IT', `Director of IT responsible for enterprise IT services in our India centre.
- IT operations, infrastructure, cloud migration and networking.
- IT budget, vendor management, roadmap and stakeholder management.
- Compliance and IT audit readiness; cybersecurity controls.
Requirements:
- 15 years of experience in IT, with 5 years managing managers.`, { location: 'Chennai' }),
  ciso: job('CISO', ciso, { location: 'Pune' }),
  directorCyber: job('Director Cybersecurity', `Lead the cybersecurity programme for a global services firm.
- Security strategy, governance and risk management with executive stakeholders.
- Security operations, SIEM, incident response and identity and access management.
- ISO 27001 and audit compliance; manage a team and budget.
Requirements:
- 12+ years of experience in information security leadership.
- CISSP or CISM required.`),
  grcLead: job('Head of GRC', `Own governance, risk and compliance for the group.
- Enterprise risk management framework, risk assessments and reporting to the board.
- ISO 27001 ISMS, SOC 2 and internal audits; third party risk.
- Lead a team and agree the roadmap with stakeholders.
Requirements:
- 12+ years of experience in IT risk, audit or security governance.
- CISA, CRISC or CISM certification.`, { location: 'Bangalore' }),
  fractionalCiso: job('Fractional CISO', `A growing SaaS company needs a virtual CISO two days a week.
- Build the security strategy and roadmap and brief the CEO and board.
- Lead ISO 27001 certification, risk assessments, vendor risk and security policies.
- Guide cloud security and incident response.
Requirements:
- 10+ years of experience in information security.
- CISM, CCISO or CISSP.`, { location: 'Remote, India', employment_type: 'Fractional' }),
  cisoNeedsCissp: job('CISO', ciso.replace('- CISM, CISSP or CCISO certification.', '- CISSP is mandatory.'), { location: 'Pune' }),
  bankingCiso: job('CISO', ciso + '\nEssential:\n- Banking industry experience.'),
  headOfSales: job('Head of Sales', `Lead our sales organisation selling cloud and cybersecurity products.
- Own the revenue strategy, budget and roadmap and report to the CEO.
- Manage a team across regions and work with executive stakeholders.
Requirements:
- 15+ years of experience in sales leadership.`),
  securityAnalyst: job('Security Analyst', `Monitor alerts in our security operations centre.
- Triage SIEM events, run incident response playbooks and escalate.
- Support ISO 27001 audits and cloud security checks.
Requirements:
- 2+ years of experience in cybersecurity.
- CEH preferred.`),
  softwareDirector: job('Director of Software Engineering', `Lead product engineering teams building our platform.
Requirements:
- Must have hands-on software development and programming experience.
- Must have deep Kubernetes and DevOps experience.
- 15+ years of experience with machine learning and data platform delivery.
- Strategy, roadmap and stakeholder management.`),
  buzzwords: job('Technology Leader', `We want a dynamic leader with leadership skills who loves cloud and cybersecurity.
You are passionate, strategic and collaborative, with a growth mindset and great energy.
Join our fast paced culture where leadership, cloud and cybersecurity matter every single day.
We move quickly, think big, celebrate wins together and expect ownership from everyone on the team.
Bring your ideas and your curiosity and help us shape what comes next for our customers.`)
};
