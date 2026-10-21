import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const [repository, suppliedCidr] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '')) throw new Error('Usage: node scripts/configure.mjs owner/repository [admin-ip/32]');
const terraform = resolve(root, '.tools/terraform');
const output = JSON.parse(execFileSync(terraform, ['-chdir=infra/bootstrap', 'output', '-json'], { cwd: root, encoding: 'utf8' }));
const value = (key) => output[key].value;
const region = 'us-east-1';
const publicIp = suppliedCidr ? suppliedCidr.replace(/\/32$/, '') : (await (await fetch('https://checkip.amazonaws.com', { signal: AbortSignal.timeout(15000) })).text()).trim();
if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(publicIp) || publicIp.split('.').some((part) => Number(part) > 255)) throw new Error('Could not determine a valid administrator IPv4 address');
const cidr = `${publicIp}/32`;
await mkdir(resolve(root, 'artifacts'), { recursive: true });
await writeFile(resolve(root, 'infra/cluster/terraform.tfvars.json'), JSON.stringify({ aws_region: region, admin_arn: value('bootstrap_admin_arn'), admin_cidr: cidr }, null, 2) + '\n');
await writeFile(resolve(root, 'infra/cluster/backend.hcl'), `bucket = "${value('state_bucket')}"\nregion = "${region}"\n`);
// Add the bootstrap backend only after its bucket exists, then migrate state.
await writeFile(resolve(root, 'infra/bootstrap/backend.generated.tf'), 'terraform {\n  backend "s3" {}\n}\n');
await writeFile(resolve(root, 'artifacts/github-variables.json'), JSON.stringify({ AWS_REGION: region, AWS_BUILD_ROLE_ARN: value('build_role_arn'), AWS_INFRA_ROLE_ARN: value('infra_role_arn'), TF_STATE_BUCKET: value('state_bucket'), EKS_ADMIN_ARN: value('bootstrap_admin_arn'), EKS_ADMIN_CIDR: cidr }, null, 2) + '\n');
const repoUrl = `git@github.com:${repository}.git`;
await writeFile(resolve(root, 'gitops/argocd/application.yaml'), `apiVersion: argoproj.io/v1alpha1
kind: AppProject
metadata:
  name: weatherly
  namespace: argocd
spec:
  description: Development weather app
  sourceRepos:
    - '${repoUrl}'
  destinations:
    - namespace: weatherly
      server: https://kubernetes.default.svc
  clusterResourceWhitelist: []
  namespaceResourceWhitelist:
    - group: apps
      kind: Deployment
    - group: ''
      kind: Service
---
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: weatherly
  namespace: argocd
spec:
  project: weatherly
  source:
    repoURL: '${repoUrl}'
    targetRevision: codex/deploy-dev
    path: gitops/overlays/dev
  destination:
    server: https://kubernetes.default.svc
    namespace: weatherly
  syncPolicy:
    automated:
      prune: true
      selfHeal: true
    retry:
      limit: 5
      backoff:
        duration: 5s
        factor: 2
        maxDuration: 2m
`);
await writeFile(resolve(root, 'artifacts/repository.txt'), repository + '\n');
console.log('Prepared cluster variables, remote backend configuration, GitHub variables, and the Argo CD application.');
