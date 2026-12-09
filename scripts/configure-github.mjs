import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const repository = (await readFile(resolve(root, 'artifacts/repository.txt'), 'utf8')).trim();
const variables = JSON.parse(await readFile(resolve(root, 'artifacts/github-variables.json'), 'utf8'));
const secrets = JSON.parse(await readFile(resolve(root, 'artifacts/github-secrets.json'), 'utf8'));
const terraform = resolve(root, '.tools/terraform');
variables.ECR_REPOSITORY = process.argv[2] || execFileSync(terraform, ['-chdir=infra/cluster', 'output', '-raw', 'repository_url'], { cwd: root, encoding: 'utf8' }).trim();
if (!/^[\w.-]+\.dkr\.ecr\.[\w-]+\.amazonaws\.com\/[a-z0-9/_-]+$/.test(variables.ECR_REPOSITORY)) throw new Error('Invalid ECR repository URL');
for (const [name, value] of Object.entries(variables)) {
  execFileSync('gh', ['variable', 'set', name, '--repo', repository, '--body', value], { cwd: root, stdio: 'inherit' });
  console.log(`Configured variable ${name}`);
}
for (const [name, value] of Object.entries(secrets)) {
  // Pass secret values on stdin so they never appear in a process listing.
  execFileSync('gh', ['secret', 'set', name, '--repo', repository], { cwd: root, input: value, stdio: ['pipe', 'inherit', 'inherit'] });
  console.log(`Configured secret ${name}`);
}
// Older setups stored these as plain variables, which print unmasked in public logs.
for (const name of ['EKS_ADMIN_ARN', 'EKS_ADMIN_CIDR']) {
  try { execFileSync('gh', ['variable', 'delete', name, '--repo', repository], { cwd: root, stdio: 'ignore' }); console.log(`Removed old variable ${name}`); } catch { /* not present */ }
}
