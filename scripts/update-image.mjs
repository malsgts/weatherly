import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const [repository, digest, root = '.'] = process.argv.slice(2);
if (!repository || !/^[\w.-]+\.dkr\.ecr\.[\w-]+\.amazonaws\.com\/[a-z0-9/_-]+$/.test(repository) || !/^sha256:[a-f0-9]{64}$/.test(digest || '')) {
  console.error('Usage: node scripts/update-image.mjs <ECR repository URL> <sha256:digest> [deployment checkout]'); process.exit(1);
}
const path = resolve(root, 'gitops/overlays/dev/kustomization.yaml');
const source = await readFile(path, 'utf8');
const marker = source.indexOf('\nimages:');
if (marker < 0) throw new Error('Expected images section in development overlay');
await writeFile(path, source.slice(0, marker) + `\nimages:\n  - name: weatherly\n    newName: ${repository}\n    digest: ${digest}\n`);
console.log(`Development image set to ${repository}@${digest}`);
