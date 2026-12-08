// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import path from 'node:path';

/** Map a coverage SF path to its repository-relative Git path. */
export function toRepositoryCoveragePath(sourcePath, sourceRoot, repositoryRoot) {
  const normalized = String(sourcePath).replaceAll('\\', '/');
  if (normalized.startsWith('frontend/')) return normalized;

  const absolutePath = path.isAbsolute(sourcePath)
    ? path.normalize(sourcePath)
    : path.resolve(sourceRoot, sourcePath);
  const relativePath = path.relative(repositoryRoot, absolutePath);

  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    return normalized;
  }

  return relativePath.split(path.sep).join('/');
}
