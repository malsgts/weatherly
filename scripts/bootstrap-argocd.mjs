import { execFileSync } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = resolve(root, 'artifacts');
await mkdir(artifacts, { recursive: true });
const repository = (await readFile(resolve(artifacts, 'repository.txt'), 'utf8')).trim();
const environment = { ...process.env, KUBECONFIG: resolve(artifacts, 'kubeconfig') };
let kubectlBin = process.env.KUBECTL_BIN || resolve(root, '.tools/kubectl');
try { await access(kubectlBin); } catch { kubectlBin = 'kubectl'; }
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, env: environment, stdio: 'inherit', ...options });
const kubectl = (args, options) => run(kubectlBin, args, options);
const manifest = (args) => run(kubectlBin, args, { stdio: ['ignore', 'pipe', 'inherit'] });
run('aws', ['eks', 'update-kubeconfig', '--region', 'us-east-1', '--name', 'weatherly-dev', '--kubeconfig', environment.KUBECONFIG]);
kubectl(['get', 'nodes']);
for (const namespace of ['argocd', 'weatherly']) {
  kubectl(['apply', '-f', '-'], { input: manifest(['create', 'namespace', namespace, '--dry-run=client', '-o', 'yaml']), stdio: ['pipe', 'inherit', 'inherit'] });
}
kubectl(['label', 'namespace', 'weatherly', 'pod-security.kubernetes.io/enforce=restricted', '--overwrite']);
kubectl(['apply', '--server-side', '--force-conflicts', '-n', 'argocd', '-f', 'https://raw.githubusercontent.com/argoproj/argo-cd/v3.5.6/manifests/install.yaml']);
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
