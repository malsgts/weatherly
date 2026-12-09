import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
// Argo CD v3.5.10, pinned to the tag's commit and verified by checksum before it is applied.
const argoCdVersion = 'v3.5.10';
const argoCdCommit = '9f26424eebe5c2e719a1528b576bcd42a018e641';
const argoCdInstallSha256 = '3d99f1ac14315254bc0caac33b75e9340243b8bc84705dca28d72233c0b1d919';
const artifacts = resolve(root, 'artifacts');
await mkdir(artifacts, { recursive: true });
const repository = (await readFile(resolve(artifacts, 'repository.txt'), 'utf8')).trim();
const environment = { ...process.env, KUBECONFIG: resolve(artifacts, 'kubeconfig') };
let kubectlBin = process.env.KUBECTL_BIN || resolve(root, '.tools/kubectl');
try { await access(kubectlBin); } catch { kubectlBin = 'kubectl'; }
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, env: environment, stdio: 'inherit', ...options });
let terraformBin = resolve(root, '.tools/terraform');
try { await access(terraformBin); } catch { terraformBin = 'terraform'; }
const outputs = JSON.parse(run(terraformBin, ['-chdir=infra/cluster', 'output', '-json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
const region = outputs.aws_region?.value || process.env.AWS_REGION || 'us-east-1';
const clusterName = outputs.cluster_name?.value;
if (!clusterName) throw new Error('Run terraform apply for infra/cluster first: its cluster_name output is missing.');
const kubectl = (args, options) => run(kubectlBin, args, options);
const manifest = (args) => run(kubectlBin, args, { stdio: ['ignore', 'pipe', 'inherit'] });
run('aws', ['eks', 'update-kubeconfig', '--region', region, '--name', clusterName, '--kubeconfig', environment.KUBECONFIG]);
kubectl(['get', 'nodes']);
for (const namespace of ['argocd', 'weatherly']) {
  kubectl(['apply', '-f', '-'], { input: manifest(['create', 'namespace', namespace, '--dry-run=client', '-o', 'yaml']), stdio: ['pipe', 'inherit', 'inherit'] });
}
kubectl(['label', 'namespace', 'weatherly', 'pod-security.kubernetes.io/enforce=restricted', '--overwrite']);
const installUrl = `https://raw.githubusercontent.com/argoproj/argo-cd/${argoCdCommit}/manifests/install.yaml`;
const installResponse = await fetch(installUrl, { signal: AbortSignal.timeout(60000) });
if (!installResponse.ok) throw new Error(`Could not download Argo CD ${argoCdVersion}: HTTP ${installResponse.status}`);
const installManifest = Buffer.from(await installResponse.arrayBuffer());
const installDigest = createHash('sha256').update(installManifest).digest('hex');
if (installDigest !== argoCdInstallSha256) throw new Error(`Argo CD ${argoCdVersion} manifest checksum mismatch: ${installDigest}`);
const installPath = resolve(artifacts, `argocd-${argoCdVersion}-install.yaml`);
await writeFile(installPath, installManifest);
kubectl(['apply', '--server-side', '--force-conflicts', '-n', 'argocd', '-f', installPath]);
const keyPath = resolve(artifacts, 'argocd-deploy-key');
try { await access(keyPath); } catch { run('ssh-keygen', ['-t', 'ed25519', '-C', 'weatherly-argocd-readonly', '-N', '', '-f', keyPath]); }
const publicKey = (await readFile(keyPath + '.pub', 'utf8')).trim();
const keys = JSON.parse(run('gh', ['api', `repos/${repository}/keys`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
if (!keys.some((item) => item.key.split(' ').slice(0, 2).join(' ') === publicKey.split(' ').slice(0, 2).join(' '))) {
  run('gh', ['repo', 'deploy-key', 'add', keyPath + '.pub', '--repo', repository, '--title', 'Weatherly Argo CD (read-only)']);
}
const secret = JSON.parse(manifest(['create', 'secret', 'generic', 'weatherly-repository', '-n', 'argocd', '--from-literal=type=git', `--from-literal=url=git@github.com:${repository}.git`, `--from-file=sshPrivateKey=${keyPath}`, '--dry-run=client', '-o', 'json']).toString());
secret.metadata.labels = { 'argocd.argoproj.io/secret-type': 'repository' };
// Pipe private key material directly to kubectl; never print or commit it.
kubectl(['apply', '-f', '-'], { input: JSON.stringify(secret), stdio: ['pipe', 'inherit', 'inherit'] });
kubectl(['rollout', 'status', 'deployment/argocd-server', '-n', 'argocd', '--timeout=300s']);
kubectl(['apply', '-f', 'gitops/argocd/application.yaml']);
console.log('Argo CD installed. Waiting for its first reconciliation…');
kubectl(['wait', '--for=create', 'deployment/weatherly', '-n', 'weatherly', '--timeout=180s']);
kubectl(['rollout', 'status', 'deployment/weatherly', '-n', 'weatherly', '--timeout=300s']);
console.log('Weatherly is running under Argo CD.');
