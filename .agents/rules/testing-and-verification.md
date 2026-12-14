---
description: Rules for running tests, linting, and build verification after edits
---

# Testing & Verification Rules

1. Run `npm test` after any change to `src/`, `scripts/`, `api/`, `netlify/functions/`, or `public/data/posts.json`.
2. Run `npm run lint` after any JS/JSX edits.
3. Never claim tests or builds pass unless they were executed after the final edit and exited with code `0`.
