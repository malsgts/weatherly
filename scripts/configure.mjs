import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const [repository, suppliedCidr] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '')) throw new Error('Usage: node scripts/configure.mjs owner/repository [admin-ip/32]');
const terraform = resolve(root, '.tools/terraform');
const output = JSON.parse(execFileSync(terraform, ['-chdir=infra/bootstrap', 'output', '-json'], { cwd: root, encoding: 'utf8' }));
const value = (key) => output[key].value;
const region = process.env.AWS_REGION || 'us-east-1';
if (!/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) throw new Error(`Invalid AWS region: ${region}`);
const publicIp = suppliedCidr ? suppliedCidr.replace(/\/32$/, '') : (await (await fetch('https://checkip.amazonaws.com', { signal: AbortSignal.timeout(15000) })).text()).trim();
if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(publicIp) || publicIp.split('.').some((part) => Number(part) > 255)) throw new Error('Could not determine a valid administrator IPv4 address');
const cidr = `${publicIp}/32`;
const tfvarsPath = resolve(root, 'infra/cluster/terraform.tfvars.json');
// Keep an existing origin secret so re-running this script does not rotate it unexpectedly.
let originSecret;
try { originSecret = JSON.parse(await readFile(tfvarsPath, 'utf8')).origin_verify_secret; } catch { /* first run */ }
if (!/^[A-Za-z0-9]{32,128}$/.test(originSecret || '')) originSecret = randomBytes(32).toString('hex');
await mkdir(resolve(root, 'artifacts'), { recursive: true });
await writeFile(tfvarsPath, JSON.stringify({ aws_region: region, admin_arn: value('bootstrap_admin_arn'), admin_cidr: cidr, origin_verify_secret: originSecret }, null, 2) + '\n', { mode: 0o600 });
await writeFile(resolve(root, 'infra/cluster/backend.hcl'), `bucket = "${value('state_bucket')}"\nregion = "${region}"\n`);
// Add the bootstrap backend only after its bucket exists, then migrate state.
await writeFile(resolve(root, 'infra/bootstrap/backend.generated.tf'), 'terraform {\n  backend "s3" {}\n}\n');
// Plain repository variables: identifiers that are safe to appear in public workflow logs.
await writeFile(resolve(root, 'artifacts/github-variables.json'), JSON.stringify({ AWS_REGION: region, AWS_BUILD_ROLE_ARN: value('build_role_arn'), AWS_INFRA_ROLE_ARN: value('infra_role_arn'), TF_STATE_BUCKET: value('state_bucket') }, null, 2) + '\n');
// Secrets: GitHub masks these in logs. The administrator IP and the origin secret must not leak.
await writeFile(resolve(root, 'artifacts/github-secrets.json'), JSON.stringify({ EKS_ADMIN_ARN: value('bootstrap_admin_arn'), EKS_ADMIN_CIDR: cidr, ORIGIN_VERIFY_SECRET: originSecret }, null, 2) + '\n', { mode: 0o600 });
// Point the checked-in Argo CD project and application at this repository.
const applicationPath = resolve(root, 'gitops/argocd/application.yaml');
const repoUrl = `git@github.com:${repository}.git`;
const application = await readFile(applicationPath, 'utf8');
const updated = application.replace(/'git@github\.com:[^']+\.git'/g, `'${repoUrl}'`);
if (updated.split(`'${repoUrl}'`).length !== 3) throw new Error('Expected two repository URLs in gitops/argocd/application.yaml');
await writeFile(applicationPath, updated);
await writeFile(resolve(root, 'artifacts/repository.txt'), repository + '\n');
console.log('Prepared cluster variables, remote backend configuration, GitHub variables and secrets, and the Argo CD application.');
