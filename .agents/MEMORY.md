# Project Memory

## Known Pitfalls & Decisions

### 1. Bilingual Posts (`public/data/posts.json`)
- **Obsidian Vault Sync**: External commits (`data: sync posts and media from obsidian vault`) can append new Russian posts to `public/data/posts.json` without `title_en` or `content_en`.
- **MyMemory API Quota**: `deep_translator`'s `MyMemoryTranslator` frequently hits daily free quota limits (`MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY`) or 429 rate limits. Both `scripts/translate_posts.py` and `scripts/translate-posts.mjs` use `https://translate.googleapis.com/translate_a/single?client=gtx` as primary, rejecting any response containing `MYMEMORY WARNING:` or leftover Cyrillic in the main body.
- **Two-Layer Protection**:
  1. `package.json` `prebuild` runs `node scripts/translate-posts.mjs` before every `vite build` so deploys always translate new posts.
  2. `src/services/translate.js` + `BrainGraph.jsx` provide a runtime English fallback with `localStorage` caching (`brain_post_en_cache_v1`) if any untranslated post appears in `dev` or when build-time translation was skipped.
- **Known Script Caveats**:
  - `translatePiece` skips chunks starting with `http(s)://` or `#word` (can skip a paragraph if it starts with a hashtag followed by Russian text).
  - `translateContent` skips chunks whose translation returns empty, which can drop a paragraph on partial API failure.
  - `scripts/generate_en_audio.py` (`derive_en_audio_paths`) does not strip `?query` from URLs and has a local Windows fallback `.env` path.

### 2. Markdown & Metadata Preservation
- Post `content` often ends with `## Media`, `## Links`, and `## Tags` sections. Translation scripts MUST only translate the main body before `\n## (Media|Links|Tags)\b` and preserve metadata sections verbatim.
- Cover-only titles (`![Post cover](...)` or truncated `...`) are treated as broken titles; resolve the title from the first meaningful body line instead.

### 3. Security & Environment
- **`.env.production` is tracked in git**: Keep ONLY public `VITE_*` variables (e.g., `VITE_MEDIA_BASE_URL`) there. Never put secrets or `VITE_GITHUB_TOKEN` in `.env.production` (Vite inlines `VITE_*` into the client bundle).
- **Contact Serverless Handlers (`api/contact.js` & `netlify/functions/contact.js`)**:
  - Both skip Turnstile verification if `TURNSTILE_SECRET_KEY` is unset — always set `TURNSTILE_SECRET_KEY` in production.
  - Keep payload validation, IP header extraction (`req.headers?.['x-real-ip']` vs `event.headers?.['client-ip']`), and error codes aligned across both files.
- **`BrainGraph.jsx` `dangerouslySetInnerHTML`**: Ensure fallback paths in `parsedMarkdown` also pass through `DOMPurify.sanitize`.

### 4. Frontend Architecture & Performance Pitfalls
- **Deferred Loading**: `PlasmaBackground`, `InteractiveAvatar`, `DeferredBrainGraph` (300px `IntersectionObserver`), and `usePortfolioData` (first user interaction) are lazily loaded. Note that `App.jsx` attaches its section `IntersectionObserver` on `[loading]`, before `DeferredBrainGraph` swaps placeholder `<section id="brain">`.
- **WebGL & Three.js**: Passing `key={theme}` on `PlasmaBackground` (`App.jsx`) and `InteractiveAvatar` (`Hero.jsx`) destroys and recreates `WebGLRenderer` on theme toggle even though both components support live theme updates. `InteractiveAvatar.jsx` should also dispose `scene.environment` on unmount.
- **Event Listeners**: `RotaryKnob.jsx` and `ModularSynth.jsx` register `document` mouse/touch listeners during drag — ensure cleanup references match registered handlers.
- **ESLint Scope**: `eslint.config.js` currently targets `**/*.{js,jsx}` and does not lint `.mjs` files (`scripts/*.mjs`, `tests/*.test.mjs`).
