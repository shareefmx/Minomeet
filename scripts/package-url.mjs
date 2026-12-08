// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

export function npmPackagePurl(name, version) {
  const encodedName = String(name)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `pkg:npm/${encodedName}@${encodeURIComponent(String(version))}`;
}
