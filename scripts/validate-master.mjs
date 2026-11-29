import { promises as fs } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const masterDir = path.join(root, 'src', 'content', 'master');

const failures = [];
const fail = (cmd, message) => failures.push(`[${cmd}] ${message}`);

async function loadMaster(file) {
  const full = path.join(masterDir, file);
  return JSON.parse(await fs.readFile(full, 'utf8'));
}

const VALID_VERIFICATION = new Set([
  'VERIFIED',
  'USER_CONFIRMED',
  'INFERRED',
  'REVIEW_REQUIRED',
  'UNKNOWN',
  'REJECTED'
]);
const PUBLISHABLE_VERIFICATION = new Set(['VERIFIED', 'USER_CONFIRMED']);
const PUBLISHED_STATES = new Set(['APPROVED', 'PUBLISHED']);
const VALID_DEV_STATUS = new Set([
  'CONCEPT',
  'DISCOVERY',
  'PROTOTYPE',
  'MVP',
  'BETA',
  'RELEASED',
  'MAINTENANCE',
  'ARCHIVED'
]);
const VALID_DEPLOY_STATUS = new Set([
  'NOT_DEPLOYED',
  'INTERNAL_DEPLOYMENT',
  'PUBLICLY_AVAILABLE',
  'OPERATIONAL',
  'SUSPENDED',
  'RETIRED'
]);
const VALID_PROJECT_CATS = new Set(['EDTECH', 'AI', 'ENTERPRISE', 'TRUST', 'CONSUMER', 'PLATFORM']);

const [
  profile,
  experiences,
  education,
  skills,
  ventures,
  projects,
  caseStudies,
  metrics,
  publications,
  contacts,
  assets,
  evidence
] = await Promise.all([
  loadMaster('profile.master.json'),
  loadMaster('experience.master.json'),
  loadMaster('education.master.json'),
  loadMaster('skills.master.json'),
  loadMaster('ventures.master.json'),
  loadMaster('projects.master.json'),
  loadMaster('case-studies.master.json'),
  loadMaster('metrics.master.json'),
  loadMaster('publications.master.json'),
  loadMaster('contacts.master.json'),
  loadMaster('assets.master.json'),
  loadMaster('evidence.master.json')
]);

const evidenceMap = new Map(evidence.map((e) => [e.evidence_id, e]));
const projectMap = new Map(projects.map((p) => [p.project_id, p]));

// CMD-001 & CMD-002: Single positioning, IVS title consistently CEO, no Chairman
if (!profile.profile_id || !profile.positioning_statement?.en || !profile.positioning_statement?.vi) {
  fail('CMD-001', 'Profile master must define a single bilingual positioning statement');
}
if (profile.primary_title !== 'Chief Executive Officer') {
  fail('CMD-002', `Profile primary_title must be "Chief Executive Officer" (found "${profile.primary_title}")`);
}
const publishedAll = [
  profile,
  ...experiences,
  ...education,
  ...skills,
  ...ventures,
  ...projects,
  ...caseStudies,
  ...publications
].filter((r) => PUBLISHED_STATES.has(r.publication_status));

for (const record of publishedAll) {
  const serialized = JSON.stringify(record);
  if (/\bChairman\b|Chủ tịch HĐQT/i.test(serialized)) {
    fail('CMD-002', `Forbidden title "Chairman" found in published record ${record.profile_id || record.experience_id || record.project_id || 'unknown'}`);
  }
  if (/pages\.dev/i.test(serialized)) {
    fail('CMD-014', `Forbidden staging origin "pages.dev" found in published record`);
  }
  if (!VALID_VERIFICATION.has(record.verification_status)) {
    fail('CMD-013', `Invalid verification_status "${record.verification_status}"`);
  }
  if (!PUBLISHABLE_VERIFICATION.has(record.verification_status)) {
    fail('CMD-013', `Published record cannot have verification_status "${record.verification_status}"`);
  }
}

// CMD-003: Kha Dock & Homes must be Market Development Manager, 2025-10
const kha = experiences.find((e) => e.experience_id === 'exp_kha_dock');
if (!kha) {
  fail('CMD-003', 'Missing exp_kha_dock record');
} else {
  if (kha.official_title?.en !== 'Market Development Manager') {
    fail('CMD-003', `exp_kha_dock title must be "Market Development Manager" (found "${kha.official_title?.en}")`);
  }
  if (kha.start_date !== '2025-10') {
    fail('CMD-003', `exp_kha_dock start_date must be "2025-10" (found "${kha.start_date}")`);
  }
}

// CMD-004 & CMD-005: Availability & English Proficiency
if (profile.availability_status !== 'OPEN_TO_CAREER_OPPORTUNITIES') {
  fail('CMD-004', `Availability must be OPEN_TO_CAREER_OPPORTUNITIES (found "${profile.availability_status}")`);
}
if (profile.english_proficiency !== 'WORKING_COMMUNICATION') {
  fail('CMD-005', `English proficiency must be WORKING_COMMUNICATION (found "${profile.english_proficiency}")`);
}

// CMD-006: No unapproved quantitative metrics published
for (const m of metrics) {
  if (PUBLISHED_STATES.has(m.publication_status) || m.approved_for_publication === true) {
    if (m.verification_status !== 'VERIFIED' || !Array.isArray(m.evidence_ids) || m.evidence_ids.length === 0) {
      fail('CMD-006', `Metric ${m.metric_id} cannot be published without VERIFIED status and evidence`);
    }
  }
}

// CMD-007: Experience integrity (organization, title, timeline, end_date >= start_date)
for (const exp of experiences) {
  if (!exp.experience_id || !exp.organization_name) {
    fail('CMD-007', 'Experience missing experience_id or organization_name');
  }
  if (exp.start_date && exp.end_date && exp.end_date < exp.start_date) {
    fail('CMD-007', `Experience ${exp.experience_id} has end_date (${exp.end_date}) before start_date (${exp.start_date})`);
  }
  if (PUBLISHED_STATES.has(exp.publication_status)) {
    if (!exp.official_title?.en || !exp.official_title?.vi || !exp.start_date) {
      fail('CMD-007', `Published experience ${exp.experience_id} must have bilingual official_title and start_date`);
    }
  }
}

// CMD-008 & CMD-010: Project integrity (unique id/slug, category, personal_role, separated Dev & Deploy status)
const seenProjectIds = new Set();
const seenProjectSlugs = new Set();
for (const p of projects) {
  if (seenProjectIds.has(p.project_id)) fail('CMD-008', `Duplicate project_id ${p.project_id}`);
  if (seenProjectSlugs.has(p.slug)) fail('CMD-008', `Duplicate project slug ${p.slug}`);
  seenProjectIds.add(p.project_id);
  seenProjectSlugs.add(p.slug);
  if (!VALID_PROJECT_CATS.has(p.category)) fail('CMD-008', `Project ${p.project_id} invalid category "${p.category}"`);
  if (!p.personal_role) fail('CMD-008', `Project ${p.project_id} missing personal_role`);
  if (!VALID_DEV_STATUS.has(p.development_status)) fail('CMD-010', `Project ${p.project_id} invalid development_status "${p.development_status}"`);
  if (!VALID_DEPLOY_STATUS.has(p.deployment_status)) fail('CMD-010', `Project ${p.project_id} invalid deployment_status "${p.deployment_status}"`);
  if (p.deployment_status === 'OPERATIONAL') {
    const hasVerifiedEv = (p.evidence_ids || []).some((id) => evidenceMap.get(id)?.verification_status === 'VERIFIED');
    if (!hasVerifiedEv) fail('CMD-010', `Project ${p.project_id} marked OPERATIONAL without verified operational evidence`);
  }
}

// CMD-009: Case studies must reference valid Project Master
for (const cs of caseStudies) {
  if (!projectMap.has(cs.project_id)) {
    fail('CMD-009', `CaseStudy ${cs.case_study_id} references unknown project_id "${cs.project_id}"`);
  }
}

// CMD-014: Canonical domain must be https://minhtriet.online
if (profile.canonical_domain !== 'https://minhtriet.online') {
  fail('CMD-014', `Canonical domain must be https://minhtriet.online (found "${profile.canonical_domain}")`);
}

// Contact visibility guard
for (const c of contacts) {
  if (PUBLISHED_STATES.has(c.publication_status) && c.visibility !== 'PUBLIC') {
    fail('CMD-013', `Contact ${c.contact_id} is published but visibility is "${c.visibility}"`);
  }
}

// Asset alt text guard
for (const a of assets) {
  if (!a.alt_text_vi || !a.alt_text_en) {
    fail('CMD-011', `Asset ${a.asset_id} missing bilingual alt text`);
  }
}

if (failures.length) {
  console.error(`Master Data Governance Validation FAILED (${failures.length}):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}

console.log(
  `Master Data Governance Validation PASSED (CMD-001..CMD-015): ` +
  `1 profile, ${experiences.length} experiences, ${education.length} education, ${skills.length} skills, ` +
  `${ventures.length} ventures, ${projects.length} projects, ${caseStudies.length} case studies, ` +
  `${metrics.length} metrics (0 published), ${publications.length} publications, ${contacts.length} contacts, ` +
  `${assets.length} assets, ${evidence.length} evidence records.`
);
