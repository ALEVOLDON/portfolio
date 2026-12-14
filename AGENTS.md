# Portfolio Clone — Agent Guidelines

This repository is a bilingual (`en` / `ru`) interactive portfolio built with React 19, Vite 7, Tailwind CSS v4, and Three.js, deployed on Vercel / Netlify.

## Architecture & Key Paths
- `src/App.jsx` — Root layout, theme (`cyber` / `minimal`) and language (`en` / `ru`) state.
- `src/components/Sections/BrainGraph.jsx` — Interactive knowledge graph and feed loaded from `public/data/posts.json`.
- `src/services/translate.js` — Client-side English translation fallback with `localStorage` caching (`brain_post_en_cache_v1`).
- `src/services/github.js` — GitHub portfolio data fetcher with `localStorage` cache and static fallbacks.
- `src/data/translations.js`, `src/data/quotes.js` — Bilingual UI strings and quotes.
- `public/data/posts.json` — Synced Telegram/Obsidian posts (`title`, `content`, `title_en`, `content_en`, `audio_en`).
- `scripts/translate-posts.mjs` — Node `prebuild` script that auto-translates missing English post fields before `vite build`.
- `scripts/translate_posts.py` — Python CLI script for manual/batch post translation.
- `api/contact.js` & `netlify/functions/contact.js` — Serverless Telegram contact form handlers with Turnstile verification.

## Commands
- `npm run dev` — Start Vite dev server.
- `npm test` — Run all Node unit & integrity tests (`node --test tests/*.test.mjs`).
- `npm run lint` — Run ESLint across the repository.
- `npm run build` — Run `prebuild` (`scripts/translate-posts.mjs`) followed by `vite build`.

## Rules & Memory
- Project memory and recurring pitfalls are documented in `.agents/MEMORY.md`.
- Detailed rules for localization/posts and testing/verification live in `.agents/rules/`.
- Always run `npm test` and `npm run lint` after modifying code or `public/data/posts.json`.
