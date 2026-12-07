#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
# SPDX-License-Identifier: MIT

set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
SCRIPT="$ROOT_DIR/scripts/verify-linux-packages.sh"

bash -n "$SCRIPT"
"$SCRIPT" --help >/dev/null

# Missing arguments / missing files must fail cleanly.
if "$SCRIPT" >/dev/null 2>&1; then
  echo "Expected error when invoked without arguments" >&2
  exit 1
fi
if "$SCRIPT" --deb /nonexistent/Minomeet.deb >/dev/null 2>&1; then
  echo "Expected error when invoked with missing .deb" >&2
  exit 1
fi
if "$SCRIPT" --appimage /nonexistent/Minomeet.AppImage >/dev/null 2>&1; then
  echo "Expected error when invoked with missing .AppImage" >&2
  exit 1
fi

TMP_TEST="$(mktemp -d "${TMPDIR:-/tmp}/minomeet-linux-verify-test.XXXXXX")"
trap 'rm -rf "$TMP_TEST"' EXIT

# Exercise positive and negative AppImage/deb flows with deterministic mock tools.
mkdir -p "$TMP_TEST/bin" "$TMP_TEST/bundle/deb" "$TMP_TEST/bundle/appimage"
touch "$TMP_TEST/bundle/deb/Minomeet_0.1.30_amd64.deb"
cat > "$TMP_TEST/bundle/appimage/Minomeet_0.1.30_amd64.AppImage" <<'EOF'
#!/usr/bin/env bash
if [[ "${1:-}" == "--appimage-extract" ]]; then
  mkdir -p squashfs-root/usr/bin
  printf '#!/usr/bin/env bash\nexit 0\n' > squashfs-root/AppRun
  chmod +x squashfs-root/AppRun
  printf '[Desktop Entry]\nName=Minomeet\n' > squashfs-root/Minomeet.desktop
  printf 'stub-elf\n' > squashfs-root/usr/bin/minomeet
  if [[ "${INCLUDE_WAYLAND:-0}" == "1" ]]; then
    mkdir -p squashfs-root/usr/lib
    touch squashfs-root/usr/lib/libwayland-client.so.0
  fi
  exit 0
fi
EOF
chmod +x "$TMP_TEST/bundle/appimage/Minomeet_0.1.30_amd64.AppImage"

cat > "$TMP_TEST/bin/dpkg-deb" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
  --info)
    echo " Package: minomeet"
    echo " Depends: libvulkan1, libpulse0, libasound2"
    ;;
  --contents)
    echo "-rwxr-xr-x root/root ./usr/bin/minomeet"
    echo "-rw-r--r-- root/root ./usr/share/applications/Minomeet.desktop"
    ;;
  -x)
    mkdir -p "$3/usr/bin" "$3/usr/share/applications"
    printf 'stub-elf\n' > "$3/usr/bin/minomeet"
    printf '[Desktop Entry]\n' > "$3/usr/share/applications/Minomeet.desktop"
    ;;
esac
EOF

cat > "$TMP_TEST/bin/file" <<'EOF'
#!/usr/bin/env bash
echo "$1: ELF 64-bit LSB pie executable, x86-64"
EOF

cat > "$TMP_TEST/bin/ldd" <<'EOF'
#!/usr/bin/env bash
if [[ "${MISSING_LIB:-0}" == "1" ]]; then
  echo "	libmissing.so.1 => not found"
else
  echo "	libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6"
fi
EOF

cat > "$TMP_TEST/bin/sha256sum" <<'EOF'
#!/usr/bin/env bash
echo "0000000000000000000000000000000000000000000000000000000000000000  $1"
EOF

chmod +x "$TMP_TEST/bin/"*

# 1. Valid bundle passes.
PATH="$TMP_TEST/bin:$PATH" "$SCRIPT" --bundle-dir "$TMP_TEST/bundle" >/dev/null

# 2. Missing shared library detected by ldd fails.
if PATH="$TMP_TEST/bin:$PATH" MISSING_LIB=1 "$SCRIPT" --deb "$TMP_TEST/bundle/deb/Minomeet_0.1.30_amd64.deb" >/dev/null 2>&1; then
  echo "Expected error when ldd reports missing dependency" >&2
  exit 1
fi

# 3. Leftover libwayland-client.so inside AppImage fails.
if PATH="$TMP_TEST/bin:$PATH" INCLUDE_WAYLAND=1 "$SCRIPT" --appimage "$TMP_TEST/bundle/appimage/Minomeet_0.1.30_amd64.AppImage" >/dev/null 2>&1; then
  echo "Expected error when libwayland-client.so exists in AppImage" >&2
  exit 1
fi

echo "test-verify-linux-packages.sh: ALL PASSED"
