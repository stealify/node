/* SPDX-License-Identifier: BSD-3-Clause */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });

const FILES = [
  'b8g-stealify-napi.mts',
  'bootstrap-lo.mts',
  'register-hooks.mts',
  'package.json',
];

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

const fileEntries = FILES.map((name) => {
  const bytes = readFileSync(join(root, name));
  return { name, bytes: bytes.byteLength, sha256: sha256(bytes) };
});

const abiHash = sha256(readFileSync(join(root, 'b8g-stealify-napi.mts'))).slice(0, 8);
const sigHash = sha256(readFileSync(join(root, 'register-hooks.mts'))).slice(0, 8);
const implHash = sha256(Buffer.from(fileEntries.map((f) => `${f.name}:${f.sha256}`).join('\n'))).slice(0, 8);
const triplet = `0.0.0-t${abiHash}.${sigHash}.${implHash}.0`;

const manifest = {
  schemaVersion: 1,
  repo: 'stealify/node',
  name: '@stealify/node',
  version: '0.1.0',
  triplet,
  license: 'BSD-3-Clause',
  nodeEngines: '>=22.0.0',
  files: fileEntries,
};

writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
writeFileSync(
  join(dist, 'SHA256SUMS.txt'),
  fileEntries.map((f) => `${f.sha256}  ${f.name}`).join('\n') + '\n',
  'utf8',
);

console.log(JSON.stringify({ triplet, files: fileEntries.length }, null, 2));
