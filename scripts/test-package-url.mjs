// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { npmPackagePurl } from './package-url.mjs';

assert.equal(npmPackagePurl('@scope/package', '1.2.3'), 'pkg:npm/%40scope/package@1.2.3');
assert.equal(npmPackagePurl('plain-package', '1.2.3'), 'pkg:npm/plain-package@1.2.3');
assert.equal(npmPackagePurl('@scope/package', '1.2.3+build.4'), 'pkg:npm/%40scope/package@1.2.3%2Bbuild.4');

console.log('npm Package URL regression checks: 3 passed, 0 failed.');
