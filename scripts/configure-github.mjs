import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const repository = (await readFile(resolve(root, 'artifacts/repository.txt'), 'utf8')).trim();
const variables = JSON.parse(await readFile(resolve(root, 'artifacts/github-variables.json'), 'utf8'));
const terraform = resolve(root, '.tools/terraform');
variables.ECR_REPOSITORY = process.argv[2] || execFileSync(terraform, ['-chdir=infra/cluster', 'output', '-raw', 'repository_url'], { cwd: root, encoding: 'utf8' }).trim();
if (!/^[\w.-]+\.dkr\.ecr\.[\w-]+\.amazonaws\.com\/[a-z0-9/_-]+$/.test(variables.ECR_REPOSITORY)) throw new Error('Invalid ECR repository URL');
for (const [name, value] of Object.entries(variables)) {
  execFileSync('gh', ['variable', 'set', name, '--repo', repository, '--body', value], { cwd: root, stdio: 'inherit' });
  console.log(`Configured ${name}`);
}
