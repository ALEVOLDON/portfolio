import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const POSTS_PATH = path.resolve(process.cwd(), 'public', 'data', 'posts.json');
const MAX_TRANSLATE_PER_RUN = Number(process.env.TRANSLATE_MAX_POSTS || 30);
const REQUEST_DELAY_MS = 200;

export const hasCyrillic = (value) => /[\u0400-\u04FF]/.test(String(value || ''));

export const getMainBody = (content) => {
  const str = String(content || '');
  const match = str.match(/\n##\s+(Media|Links|Tags)\b/i);
  return match ? str.slice(0, match.index) : str;
};

const stripInlineMarkdown = (value) =>
  String(value || '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|\*|_)/g, '')
    .replace(/^#+\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();

export const isBrokenSourceTitle = (title) => {
  const val = String(title || '').trim();
  if (!val) return true;
  if (val.startsWith('![')) return true;
  if (/^https?:\/\//i.test(val)) return true;
  if (/^\[[^\]]+\]\(https?:\/\//i.test(val)) return true;
  if (/^\[[^\]]+\]\([^)]+\)$/.test(val)) return true;
  if (/\]\(https?:\/\/\S+\.{3}$/.test(val)) return true;
  return false;
};

export const isBrokenPostTitle = (title) => isBrokenSourceTitle(title) || hasCyrillic(title);

const extractTitleFromContent = (content) => {
  for (const line of String(content || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^##\s+(Media|Links|Tags)\b/i.test(trimmed)) break;
    if (/^#{1,6}\s+/.test(trimmed)) return stripInlineMarkdown(trimmed);
    if (/^[-*]\s+\[?(photo|video|image|audio|voice)\]?/i.test(trimmed)) continue;
    const cleaned = stripInlineMarkdown(trimmed);
    if (cleaned.length > 3) return cleaned;
  }
  return '';
};

export const resolveSourceTitle = (post) => {
  const raw = String(post?.title || '').trim();
  if (!isBrokenSourceTitle(raw)) return stripInlineMarkdown(raw);
  const fromContent = extractTitleFromContent(post?.content || '');
  return fromContent || 'Untitled post';
};

export const splitTextIntoChunks = (text, maxLen = 450) => {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxLen) return [trimmed];

  const sentences = trimmed.split(/(?<=[.!?])\s+/);
  const chunks = [];
  let current = '';

  for (const s of sentences) {
    if (current.length + s.length + 1 <= maxLen) {
      current = current ? `${current} ${s}` : s;
    } else {
      if (current) chunks.push(current);
      if (s.length > maxLen) {
        let subCurrent = '';
        for (const w of s.split(' ')) {
          if (subCurrent.length + w.length + 1 <= maxLen) {
            subCurrent = subCurrent ? `${subCurrent} ${w}` : w;
          } else {
            if (subCurrent) chunks.push(subCurrent);
            subCurrent = w;
          }
        }
        if (subCurrent) chunks.push(subCurrent);
        current = '';
      } else {
        current = s;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const translatePiece = async (text, retries = 3) => {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || /^#\w+/.test(trimmed)) return trimmed;

  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const url = new URL('https://translate.googleapis.com/translate_a/single');
      url.searchParams.set('client', 'gtx');
      url.searchParams.set('sl', 'ru');
      url.searchParams.set('tl', 'en');
      url.searchParams.set('dt', 't');
      url.searchParams.set('q', trimmed);

      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const payload = await res.json();
      const translated = Array.isArray(payload?.[0])
        ? payload[0].map((seg) => (Array.isArray(seg) && seg[0] ? seg[0] : '')).join('')
        : '';

      if (translated && !translated.toUpperCase().includes('MYMEMORY WARNING:')) {
        if (hasCyrillic(trimmed) && hasCyrillic(translated)) {
          await sleep(600);
          continue;
        }
        return translated;
      }
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return '';
};

const translateContent = async (content) => {
  if (!content) return '';
  const str = String(content);
  const metaMatch = str.match(/\n##\s+(Media|Links|Tags)\b/i);
  const mainBody = metaMatch ? str.slice(0, metaMatch.index) : str;
  const metaBody = metaMatch ? str.slice(metaMatch.index) : '';

  const paragraphs = mainBody
    .split('\n\n')
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return metaBody.replace(/^\n+/, '');

  const groups = [];
  let currentGroup = [];
  let currentLen = 0;

  for (const para of paragraphs) {
    if (currentLen + para.length + 2 <= 420) {
      currentGroup.push(para);
      currentLen += para.length + 2;
    } else {
      if (currentGroup.length) groups.push(currentGroup.join('\n\n'));
      if (para.length > 420) {
        groups.push(...splitTextIntoChunks(para, 420));
        currentGroup = [];
        currentLen = 0;
      } else {
        currentGroup = [para];
        currentLen = para.length;
      }
    }
  }
  if (currentGroup.length) groups.push(currentGroup.join('\n\n'));

  const translatedParagraphs = [];
  for (const grp of groups) {
    const trans = await translatePiece(grp);
    if (trans) translatedParagraphs.push(trans);
    await sleep(REQUEST_DELAY_MS);
  }

  if (translatedParagraphs.length === 0) return '';
  return translatedParagraphs.join('\n\n') + metaBody;
};

export const needsTranslation = (post) => {
  const rawTitle = resolveSourceTitle(post);
  const titleEnExisting = String(post?.title_en || '').trim();
  const hasTitleEn = Boolean(titleEnExisting) && !hasCyrillic(titleEnExisting);
  const hasContentEn =
    Boolean(post?.content_en) && !hasCyrillic(getMainBody(post.content_en));
  const isPlaceholder =
    titleEnExisting.toLowerCase() === 'untitled post' &&
    rawTitle.toLowerCase() !== 'untitled post';
  const badTitle = isBrokenPostTitle(titleEnExisting) || isPlaceholder;

  return !(hasTitleEn && hasContentEn && !badTitle);
};

async function main() {
  if (!fs.existsSync(POSTS_PATH)) {
    console.warn(`[translate-posts] Skipping: ${POSTS_PATH} not found.`);
    return;
  }

  const raw = fs.readFileSync(POSTS_PATH, 'utf-8');
  const data = JSON.parse(raw);
  const posts = Array.isArray(data?.posts) ? data.posts : [];

  const targets = posts.filter(needsTranslation).slice(0, MAX_TRANSLATE_PER_RUN);
  if (targets.length === 0) {
    console.log('[translate-posts] All posts already have valid English translations.');
    return;
  }

  console.log(`[translate-posts] Translating ${targets.length} post(s) to English...`);
  let updatedCount = 0;

  for (const post of targets) {
    const rawTitle = resolveSourceTitle(post);
    const titleEn = rawTitle ? await translatePiece(rawTitle) : '';
    await sleep(REQUEST_DELAY_MS);
    const contentEn = await translateContent(post.content || '');

    let changed = false;
    if (titleEn && !hasCyrillic(titleEn)) {
      post.title_en = titleEn;
      changed = true;
    }
    if (contentEn && !hasCyrillic(getMainBody(contentEn))) {
      post.content_en = contentEn;
      changed = true;
    }
    if (changed) updatedCount += 1;
  }

  if (updatedCount > 0) {
    fs.writeFileSync(POSTS_PATH, JSON.stringify(data, null, 2) + '\n', 'utf-8');
    console.log(`[translate-posts] Updated ${updatedCount} post(s) in posts.json.`);
  } else {
    console.warn('[translate-posts] No posts were updated (translation API may be unavailable).');
  }
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.warn('[translate-posts] Non-fatal error:', err?.message || err);
  });
}
