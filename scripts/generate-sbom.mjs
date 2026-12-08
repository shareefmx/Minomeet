#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * Generates machine-readable CycloneDX 1.5 and SPDX 2.3 SBOMs covering:
 *  - Rust crates (Cargo.lock)
 *  - Frontend packages (frontend/pnpm-lock.yaml)
 *  - Manually staged/bundled external binaries (FFmpeg, ONNX Runtime, llama.cpp via llama-cpp-2, vendor/cpal)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const outDirArg = process.argv.includes('--out-dir')
  ? process.argv[process.argv.indexOf('--out-dir') + 1]
  : path.join(ROOT, 'sbom');
fs.mkdirSync(outDirArg, { recursive: true });

const tauriConf = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'frontend/src-tauri/tauri.conf.json'), 'utf8')
);
const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend/package.json'), 'utf8'));
const ffmpegSources = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'frontend/src-tauri/ffmpeg-sources.json'), 'utf8')
);
const cargoLock = fs.readFileSync(path.join(ROOT, 'Cargo.lock'), 'utf8');
const pnpmLock = fs.readFileSync(path.join(ROOT, 'frontend/pnpm-lock.yaml'), 'utf8');

function parseCargoLock(lockContent) {
  const packages = [];
  const blocks = lockContent.split(/\r?\n\[\[package\]\]\r?\n/).slice(1);
  for (const block of blocks) {
    const nameMatch = block.match(/^name = "([^"]+)"/m);
    const verMatch = block.match(/^version = "([^"]+)"/m);
    const srcMatch = block.match(/^source = "([^"]+)"/m);
    const sumMatch = block.match(/^checksum = "([^"]+)"/m);
    if (!nameMatch || !verMatch) continue;
    packages.push({
      ecosystem: 'cargo',
      name: nameMatch[1],
      version: verMatch[1],
      source: srcMatch ? srcMatch[1] : 'workspace-or-patch',
      checksum: sumMatch ? sumMatch[1] : null,
      purl: `pkg:cargo/${encodeURIComponent(nameMatch[1])}@${encodeURIComponent(verMatch[1])}`,
    });
  }
  return packages;
}

function parsePnpmLock(lockContent) {
  const packages = [];
  const seen = new Set();
  const lines = lockContent.split(/\r?\n/);
  let inPackages = false;
  for (const line of lines) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true;
      continue;
    }
    if (inPackages && /^[a-zA-Z]/.test(line)) {
      break;
    }
    if (!inPackages) continue;
    // Match lines like "  '@blocknote/core@0.36.0':" or "  zod@3.25.71:"
    const m = line.match(/^  '?([^'\s:]+)@([^':\s(]+)(?:\([^']*\))?'?:\s*$/);
    if (!m) continue;
    const name = m[1];
    const version = m[2];
    const key = `${name}@${version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    packages.push({
      ecosystem: 'npm',
      name,
      version,
      source: 'https://registry.npmjs.org/',
      checksum: null,
      purl: `pkg:npm/${name.startsWith('@') ? name.replaceAll('/', '%2F') : encodeURIComponent(name)}@${encodeURIComponent(version)}`,
    });
  }
  return packages;
}

function extractExternalComponents() {
  const externals = [];

  for (const [targetTriple, spec] of Object.entries(ffmpegSources.targets || {})) {
    externals.push({
      ecosystem: 'binary',
      name: `ffmpeg-${targetTriple}`,
      version: spec.version,
      license: spec.license,
      source: spec.url,
      checksum: spec.archiveSha256,
      purl: `pkg:generic/ffmpeg@${encodeURIComponent(spec.version)}?target=${encodeURIComponent(targetTriple)}`,
    });
  }

  externals.push({
    ecosystem: 'binary',
    name: 'microsoft.ml.onnxruntime',
    version: '1.22.0',
    license: 'MIT',
    source: 'https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.22.0/microsoft.ml.onnxruntime.1.22.0.nupkg',
    checksum: 'd571e63a2329baacb713f441e65ad75284de354db6e1ac435fe4bebbb417986a',
    purl: 'pkg:nuget/Microsoft.ML.OnnxRuntime@1.22.0',
  });

  externals.push({
    ecosystem: 'vendored',
    name: 'cpal (workspace-patched)',
    version: '0.15.3',
    license: 'Apache-2.0',
    source: 'https://github.com/rustaudio/cpal',
    checksum: null,
    purl: 'pkg:cargo/cpal@0.15.3',
  });

  externals.push({
    ecosystem: 'git-pinned',
    name: 'silero_rs',
    version: '0.1.0+rev26a6460',
    license: 'Apache-2.0 OR MIT',
    source: 'https://github.com/emotechlab/silero-rs',
    checksum: null,
    purl: 'pkg:github/emotechlab/silero-rs@26a6460',
  });

  externals.push({
    ecosystem: 'git-pinned',
    name: 'cidre',
    version: '0.11.3+reva9587fa',
    license: 'MIT OR Apache-2.0',
    source: 'https://github.com/yury/cidre',
    checksum: null,
    purl: 'pkg:github/yury/cidre@a9587fa',
  });

  return externals;
}

const cargoComponents = parseCargoLock(cargoLock);
const npmComponents = parsePnpmLock(pnpmLock);
const externalComponents = extractExternalComponents();
const allComponents = [...cargoComponents, ...npmComponents, ...externalComponents];

const timestamp = new Date(
  Number(process.env.SOURCE_DATE_EPOCH || Math.floor(Date.now() / 1000)) * 1000
).toISOString();

const cycloneDx = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: 'urn:uuid:11111111-2222-4333-8444-555555555555',
  version: 1,
  metadata: {
    timestamp,
    component: {
      type: 'application',
      name: tauriConf.productName || 'Minomeet',
      version: pkgJson.version,
      licenses: [{ license: { id: 'MIT' } }],
    },
  },
  components: allComponents.map((c) => {
    const entry = {
      type: c.ecosystem === 'binary' ? 'file' : 'library',
      name: c.name,
      version: c.version,
      purl: c.purl,
      properties: [
        { name: 'minomeet:ecosystem', value: c.ecosystem },
        { name: 'minomeet:source', value: c.source },
      ],
    };
    if (c.license) entry.licenses = [{ license: { name: c.license } }];
    if (c.checksum) entry.hashes = [{ alg: 'SHA-256', content: c.checksum }];
    return entry;
  }),
};

const spdx = {
  spdxVersion: 'SPDX-2.3',
  dataLicense: 'CC0-1.0',
  SPDXID: 'SPDXRef-DOCUMENT',
  name: `Minomeet-AI-${pkgJson.version}`,
  documentNamespace: `https://www.minomeet.in/spdx/minomeet-${pkgJson.version}`,
  creationInfo: {
    created: timestamp,
    creators: ['Tool: minomeet-generate-sbom'],
  },
  packages: [
    {
      SPDXID: 'SPDXRef-RootApp',
      name: 'Minomeet AI',
      versionInfo: pkgJson.version,
      downloadLocation: 'https://github.com/shareefmx/Minomeet',
      licenseDeclared: 'MIT',
      filesAnalyzed: false,
    },
    ...allComponents.map((c, idx) => ({
      SPDXID: `SPDXRef-Pkg-${idx + 1}`,
      name: c.name,
      versionInfo: c.version,
      downloadLocation: c.source && c.source.startsWith('http') ? c.source : 'NOASSERTION',
      licenseDeclared: c.license || 'NOASSERTION',
      filesAnalyzed: false,
      ...(c.checksum
        ? { checksums: [{ algorithm: 'SHA256', checksumValue: c.checksum }] }
        : {}),
      externalRefs: [
        {
          referenceCategory: 'PACKAGE-MANAGER',
          referenceType: 'purl',
          referenceLocator: c.purl,
        },
      ],
    })),
  ],
  relationships: allComponents.map((_, idx) => ({
    spdxElementId: 'SPDXRef-RootApp',
    relationshipType: 'DEPENDS_ON',
    relatedSpdxElement: `SPDXRef-Pkg-${idx + 1}`,
  })),
};

const cdxPath = path.join(outDirArg, 'minomeet.cdx.json');
const spdxPath = path.join(outDirArg, 'minomeet.spdx.json');
fs.writeFileSync(cdxPath, JSON.stringify(cycloneDx, null, 2) + '\n');
fs.writeFileSync(spdxPath, JSON.stringify(spdx, null, 2) + '\n');

console.log(
  `Generated SBOMs in ${outDirArg}: cargo=${cargoComponents.length}, npm=${npmComponents.length}, external=${externalComponents.length}, total=${allComponents.length}`
);
