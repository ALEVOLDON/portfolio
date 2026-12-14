---
description: Rules for bilingual post handling, translations, and posts.json integrity
---

# Localization & Posts Rules

1. **Never overwrite `title_en` or `content_en` with Cyrillic**:
   - Before saving any translated title or body, verify it does not contain Cyrillic (`[\u0400-\u04FF]`) in the main body (excluding `## Media`, `## Links`, `## Tags`).
   - Reject API warning strings such as `MYMEMORY WARNING:`.

2. **Preserve post metadata sections**:
   - Keep `\n## Media`, `\n## Links`, and `\n## Tags` blocks intact when translating `content`.

3. **Keep `en` and `ru` dictionaries in sync**:
   - Any new key added to `src/data/translations.js` must be added to both `en` and `ru` objects (verified by `tests/translations.test.mjs`).
