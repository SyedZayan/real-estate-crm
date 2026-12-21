import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, lstatSync, readdirSync } from 'node:fs';
const name = 'nestcrm-release.tar.gz';
const files = [
  'src',
  'public',
  'server/src',
  'server/sql',
  'server/package.json',
  'server/package-lock.json',
  'server/tsconfig.json',
  'server/backup.mjs',
  'server/migrations',
  'deploy',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'next.config.ts',
  'postcss.config.mjs',
  'components.json',
  'docs/production.md',
  'docs/getting-started.md',
];
function inspect(path) {
  const node = lstatSync(path);
  if (node.isSymbolicLink() || /(^|\/)\.|\.(pem|key|pfx|bak|log|dump)$/i.test(path))
    throw Error('Review unexpected release file: ' + path);
  if (path.startsWith('deploy/') && node.isFile() && readFileSync(path).includes(13)) throw Error('Convert to LF before shipping: '+path);
  if (node.isDirectory()) for (const child of readdirSync(path)) inspect(path + '/' + child);
}
files.forEach(inspect);
execFileSync('tar', ['-czf', name, ...files]);
const sum = createHash('sha256').update(readFileSync(name)).digest('hex');
writeFileSync(name + '.sha256', sum + '  ' + name + '\n');
console.log(name, sum);
