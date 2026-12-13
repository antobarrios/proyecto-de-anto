// Prepara el frontend: copia el blueprint compilado y ajusta la versión de MeshJS
// a la que ya usa la carpeta off-chain del proyecto.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fe = path.resolve(here, '..');
const root = path.resolve(fe, '..');

const candidates = [path.join(root, 'blueprint/plutus.json'), path.join(root, 'on-chain/plutus.json')];
const src = candidates.find((p) => fs.existsSync(p));
if (!src) {
  console.error('No encuentro plutus.json. Corré "just build" primero.');
  process.exit(1);
}
fs.copyFileSync(src, path.join(fe, 'src/blueprint.json'));
console.log('Blueprint copiado desde', path.relative(root, src));

const pkgPath = path.join(fe, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
if (pkg.dependencies['@meshsdk/core'] === '__MESH_VERSION__') {
  let v = '^1.8.0';
  try {
    const off = JSON.parse(fs.readFileSync(path.join(root, 'off-chain/package.json'), 'utf8'));
    v = off.dependencies?.['@meshsdk/core'] || off.devDependencies?.['@meshsdk/core'] || v;
  } catch {}
  pkg.dependencies['@meshsdk/core'] = v;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
  console.log('MeshJS versión', v);
}

if (!fs.existsSync(path.join(fe, '.env'))) {
  console.warn('\nAVISO: falta frontend/.env. Copiá frontend/.env.example a frontend/.env y pegá tu endpoint de Blockfrost (preprod).\n');
}
