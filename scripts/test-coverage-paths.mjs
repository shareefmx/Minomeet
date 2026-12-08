// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import path from 'node:path';
import { toRepositoryCoveragePath } from './coverage-paths.mjs';

const repositoryRoot = path.resolve('/tmp/minomeet-repo');
const frontendRoot = path.join(repositoryRoot, 'frontend');

assert.equal(
  toRepositoryCoveragePath('src/services/api.ts', frontendRoot, repositoryRoot),
  'frontend/src/services/api.ts'
);
assert.equal(
  toRepositoryCoveragePath(path.join(frontendRoot, 'src/utils/semver.ts'), frontendRoot, repositoryRoot),
  'frontend/src/utils/semver.ts'
);
assert.equal(
  toRepositoryCoveragePath('frontend/src/services/api.ts', frontendRoot, repositoryRoot),
  'frontend/src/services/api.ts'
);
assert.equal(
  toRepositoryCoveragePath('../../shared/generated.js', frontendRoot, repositoryRoot),
  '../../shared/generated.js'
);

console.log('Coverage path mapping: 4 passed, 0 failed.');
