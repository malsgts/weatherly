// Apply the repository settings this project's security model depends on.
// Usage: node scripts/harden-github.mjs owner/repository [reviewer-login]
// Needs the GitHub CLI signed in as a repository administrator. Safe to re-run.
import { execFileSync } from 'node:child_process';

const [repository, reviewerArgument] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '')) throw new Error('Usage: node scripts/harden-github.mjs owner/repository [reviewer-login]');
const githubActionsAppId = 15368;

function api(method, path, body) {
  const args = ['api', '-X', method, path, '-H', 'Accept: application/vnd.github+json'];
  if (body !== undefined) args.push('--input', '-');
  const output = execFileSync('gh', args, { encoding: 'utf8', input: body === undefined ? undefined : JSON.stringify(body), stdio: ['pipe', 'pipe', 'pipe'] });
  return output.trim() ? JSON.parse(output) : null;
}
function step(name, action) {
  try { action(); console.log(`✓ ${name}`); }
  catch (error) { console.error(`✗ ${name}: ${(error.stderr || error.message || '').toString().trim().split('\n')[0]}`); process.exitCode = 1; }
}

const repo = api('GET', `repos/${repository}`);
const reviewerLogin = reviewerArgument || (repo.owner.type === 'User' ? repo.owner.login : api('GET', 'user').login);
// The repository response already carries the owner's ID; look up other reviewers only when named.
const reviewer = reviewerLogin === repo.owner.login ? repo.owner : api('GET', `users/${reviewerLogin}`);

step('Secret scanning and push protection', () => api('PATCH', `repos/${repository}`, {
  security_and_analysis: { secret_scanning: { status: 'enabled' }, secret_scanning_push_protection: { status: 'enabled' } }
}));
step('Dependabot alerts', () => api('PUT', `repos/${repository}/vulnerability-alerts`));
step('Dependabot security updates', () => api('PUT', `repos/${repository}/automated-security-fixes`));
step('Approval before workflows run for outside contributors', () => api('PUT', `repos/${repository}/actions/permissions/fork-pr-contributor-approval`, { approval_policy: 'all_external_contributors' }));

// The AWS roles trust these environments, so only main-branch jobs in them get AWS credentials.
const environments = [
  { name: 'dev-build', reviewers: [] },
  { name: 'dev-infra-plan', reviewers: [{ type: 'User', id: reviewer.id }] },
  { name: 'dev-infra', reviewers: [{ type: 'User', id: reviewer.id }] }
];
for (const environment of environments) {
  step(`Environment ${environment.name}${environment.reviewers.length ? ` (reviewer: ${reviewerLogin})` : ''}`, () => {
    api('PUT', `repos/${repository}/environments/${environment.name}`, {
      wait_timer: 0,
      prevent_self_review: false,
      reviewers: environment.reviewers,
      deployment_branch_policy: { protected_branches: false, custom_branch_policies: true }
    });
    const policies = api('GET', `repos/${repository}/environments/${environment.name}/deployment-branch-policies`);
    if (!policies.branch_policies.some((policy) => policy.name === 'main' && policy.type === 'branch')) {
      api('POST', `repos/${repository}/environments/${environment.name}/deployment-branch-policies`, { name: 'main', type: 'branch' });
    }
  });
}

function upsertRuleset(ruleset) {
  const existing = api('GET', `repos/${repository}/rulesets`).find((item) => item.name === ruleset.name);
  return existing ? api('PUT', `repos/${repository}/rulesets/${existing.id}`, ruleset) : api('POST', `repos/${repository}/rulesets`, ruleset);
}
// Preserve the repository's reviewer requirement when reapplying the other rules.
const mainRules = api('GET', `repos/${repository}/rules/branches/main`);
const requiredApprovals = Math.max(0, ...mainRules
  .filter(rule => rule.type === 'pull_request')
  .map(rule => rule.parameters.required_approving_review_count));
step('Ruleset for main: pull request with passing tests, no force-push or deletion', () => upsertRuleset({
  name: 'main',
  target: 'branch',
  enforcement: 'active',
  conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
  bypass_actors: [],
  rules: [
    { type: 'deletion' },
    { type: 'non_fast_forward' },
    { type: 'pull_request', parameters: { required_approving_review_count: requiredApprovals, dismiss_stale_reviews_on_push: true, require_code_owner_review: false, require_last_push_approval: false, required_review_thread_resolution: true } },
    { type: 'code_scanning', parameters: { code_scanning_tools: [{ tool: 'CodeQL', security_alerts_threshold: 'high_or_higher', alerts_threshold: 'errors' }] } },
    { type: 'required_status_checks', parameters: { strict_required_status_checks_policy: true, required_status_checks: ['test', 'validate', 'Workflow security', 'Dependency review', 'Analyze (actions)', 'Analyze (javascript-typescript)'].map(context => ({ context, integration_id: githubActionsAppId })) } }
  ]
}));
// Publishing stays locked until a dedicated release identity is configured.
step('Lock the retired deployment branch', () => upsertRuleset({
  name: 'deploy-dev',
  target: 'branch',
  enforcement: 'active',
  conditions: { ref_name: { include: ['refs/heads/codex/deploy-dev'], exclude: [] } },
  bypass_actors: [],
  rules: ['creation', 'update', 'deletion', 'non_fast_forward'].map(type => ({ type }))
}));
