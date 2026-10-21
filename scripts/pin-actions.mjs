import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
const files = ['.github/workflows/app.yml', '.github/workflows/infrastructure.yml'];
const commits = new Map();
for (const file of files) {
  let content = await readFile(file, 'utf8');
  for (const match of content.matchAll(/uses: ([\w-]+\/[\w-]+)@(v\d+)/g)) {
    const [, repository, tag] = match;
    const key = `${repository}@${tag}`;
    if (!commits.has(key)) {
      const sha = execFileSync('gh', ['api', `repos/${repository}/commits/${tag}`, '--jq', '.sha'], { encoding: 'utf8' }).trim();
      if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error(`Invalid commit for ${key}`);
      commits.set(key, sha);
    }
    content = content.replaceAll(`uses: ${key}`, `uses: ${repository}@${commits.get(key)} # ${tag}`);
  }
  await writeFile(file, content);
}
console.log(`Pinned ${commits.size} GitHub Actions to verified commit SHAs.`);
