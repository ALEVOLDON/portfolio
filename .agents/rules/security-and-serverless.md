---
description: Security, environment variable, and serverless handler rules
---

# Security & Serverless Rules

1. **Secrets & `.env.production`**:
   - `.env.production` is committed to git. Store only public `VITE_*` configuration there.
   - Never set `VITE_GITHUB_TOKEN` in production client builds (it would be bundled into public JS).

2. **XSS & External Links**:
   - Always pass HTML rendered via `dangerouslySetInnerHTML` through `DOMPurify.sanitize`, including `catch`/fallback branches.
   - Validate or constrain external `href` URLs to `https://` with `rel="noopener noreferrer"`.

3. **Serverless Contact API (`api/contact.js`, `netlify/functions/contact.js`)**:
   - Keep Vercel and Netlify handlers consistent in validation, honeypot handling, Turnstile verification, and response status codes.
   - Use `AbortSignal.timeout` on outbound `fetch` calls and guard `headers` access with optional chaining.
