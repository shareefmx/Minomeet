<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Website Security & Hardening (`hardened_site`)

**OpenSSF Gold Criterion:** `hardened_site`  
**Current Honest Status:** **Unmet** — Security headers have been configured and validated locally in the website repositories (`minomeet-website/vercel.json` and `minomeet-website-deploy/vercel.json`), **pending deployment** to Vercel so the live production domain serves them.

---

## 1. Live Production Baseline (Observed `2026-12-07`)

Verified via `curl -sI -L --max-redirs 3 https://www.minomeet.in/` and `curl -sI --max-redirs 0 https://minomeet.in/`:

- **Host / CDN:** Vercel (`server: Vercel`)
- **Apex redirect (`https://minomeet.in/`):** `HTTP/2 308` -> `location: https://www.minomeet.in/` with `strict-transport-security: max-age=63072000`
- **Primary site (`https://www.minomeet.in/`):** `HTTP/2 200` returning:
  - `strict-transport-security: max-age=63072000`
  - **Missing on live site (not yet deployed):** `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy`.

OpenSSF Best Practices automated verification for project `17654` explicitly reported:
`missing: https://www.minomeet.in: content-security-policy, x-content-type-options, x-frame-options`.

---

## 2. Root Cause Identified

`minomeet-website/site/_headers` previously held Netlify-style header syntax, which Vercel ignores because Vercel reads HTTP response headers from `vercel.json` (`"headers"` array) rather than `_headers`.

---

## 3. Hardened Security Header Configuration (Configured Locally)

Both `minomeet-website/vercel.json` and `minomeet-website-deploy/vercel.json` (plus `minomeet-website/site/_headers` for static/Netlify parity) are updated for all routes (`"source": "/(.*)"`):

| Header | Configured Value | Security Rationale |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'sha256-ncN3GiMXXUNS5+4lYiHaTmEmdKZkqNRyoFhUZpR8Bco=' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://api.github.com https://fyrdtykdpgphbkkstrzi.supabase.co https://www.google-analytics.com https://region1.google-analytics.com https://*.googletagmanager.com; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` | Uses a strict SHA-256 script hash rather than `'unsafe-inline'` scripts, blocks plugin/object embeds, prevents clickjacking (`frame-ancestors 'none'`), and restricts network connections to first-party, GitHub Releases API, Supabase feedback endpoint, and Google Analytics. `'unsafe-inline'` in `style-src` preserves the existing animated hero SVG wave bars and inline UI style attributes without altering visual design. |
| `X-Content-Type-Options` | `nosniff` | Prevents MIME-type confusion attacks. |
| `X-Frame-Options` | `DENY` | Clickjacking protection for legacy browsers alongside `frame-ancestors 'none'`. |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` | 2-year HSTS across subdomains. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limits cross-origin referrer leakage. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | Disables sensitive browser device APIs on the marketing/download website. |

Static asset audit across all 10 HTML pages under `minomeet-website/site/` confirmed **0 inline event handlers** (`onclick=`, etc.) and **1 shared inline analytics `<script>`** matching `'sha256-ncN3GiMXXUNS5+4lYiHaTmEmdKZkqNRyoFhUZpR8Bco='`.

---

## 4. Verification & Deployment Gate

- **Local website check (`minomeet-website`):** `npm run lint && npm run check && npm run typecheck` passed (`536 passed, 0 failed`, `VERCEL_JSON_OK`).
- **Required Maintainer Action to Flip `hardened_site` to `Met`:**
  1. Deploy the updated `vercel.json` to Vercel for `www.minomeet.in`.
  2. Re-verify live headers with:
     ```sh
     curl -sI -L --max-redirs 3 https://www.minomeet.in/ | grep -iE 'content-security-policy|x-content-type-options|x-frame-options|strict-transport-security|referrer-policy|permissions-policy'
     ```
  3. Confirm OpenSSF Project `17654` automated re-check clears `hardened_site_status`.
