const CACHE_KEY = 'brain_post_en_cache_v1';
const MAX_CACHE_ENTRIES = 120;

const hasCyrillic = (value) => /[\u0400-\u04FF]/.test(String(value || ''));

const getMainBody = (content) => {
  const str = String(content || '');
  const match = str.match(/\n##\s+(Media|Links|Tags)\b/i);
  return match ? str.slice(0, match.index) : str;
};

const readCache = () => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const writeCache = (cache) => {
  try {
    const entries = Object.entries(cache);
    const trimmed =
      entries.length > MAX_CACHE_ENTRIES
        ? Object.fromEntries(entries.slice(entries.length - MAX_CACHE_ENTRIES))
        : cache;
    localStorage.setItem(CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
};

export const postNeedsEnglishTranslation = (post) => {
  if (!post) return false;
  const titleEn = String(post.title_en || '').trim();
  const contentEn = String(post.content_en || '').trim();
  const hasValidTitle = Boolean(titleEn) && !hasCyrillic(titleEn);
  const hasValidContent = Boolean(contentEn) && !hasCyrillic(getMainBody(contentEn));

  if (hasValidTitle && hasValidContent) return false;
  return hasCyrillic(post.title) || hasCyrillic(getMainBody(post.content));
};

export const applyCachedTranslations = (posts) => {
  if (!Array.isArray(posts) || posts.length === 0) return posts;
  const cache = readCache();
  let changed = false;

  const updated = posts.map((post) => {
    const cached = cache[String(post.id)];
    if (!cached) return post;
    const nextTitle = !post.title_en && cached.title_en ? cached.title_en : post.title_en;
    const nextContent = !post.content_en && cached.content_en ? cached.content_en : post.content_en;
    if (nextTitle === post.title_en && nextContent === post.content_en) return post;
    changed = true;
    return {
      ...post,
      ...(nextTitle ? { title_en: nextTitle } : {}),
      ...(nextContent ? { content_en: nextContent } : {}),
    };
  });

  return changed ? updated : posts;
};

const translateTextViaGtx = async (text) => {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || /^#\w+/.test(trimmed)) return trimmed;

  const url = new URL('https://translate.googleapis.com/translate_a/single');
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'ru');
  url.searchParams.set('tl', 'en');
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', trimmed);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const payload = await res.json();
  if (!Array.isArray(payload?.[0])) return '';
  return payload[0].map((seg) => (Array.isArray(seg) && seg[0] ? seg[0] : '')).join('');
};

const splitParagraphsForTranslation = (mainBody, maxLen = 420) => {
  const paragraphs = mainBody
    .split('\n\n')
    .map((p) => p.trim())
    .filter(Boolean);
  const groups = [];
  let current = [];
  let len = 0;

  for (const para of paragraphs) {
    if (len + para.length + 2 <= maxLen) {
      current.push(para);
      len += para.length + 2;
    } else {
      if (current.length) groups.push(current.join('\n\n'));
      if (para.length > maxLen) {
        const sentences = para.split(/(?<=[.!?])\s+/);
        let chunk = '';
        for (const s of sentences) {
          if (chunk.length + s.length + 1 <= maxLen) {
            chunk = chunk ? `${chunk} ${s}` : s;
          } else {
            if (chunk) groups.push(chunk);
            chunk = s;
          }
        }
        if (chunk) groups.push(chunk);
        current = [];
        len = 0;
      } else {
        current = [para];
        len = para.length;
      }
    }
  }
  if (current.length) groups.push(current.join('\n\n'));
  return groups;
};

export const translatePostToEnglish = async (post, resolveSourceTitle) => {
  if (!post) return null;

  const cache = readCache();
  const cacheKey = String(post.id);
  const cached = cache[cacheKey];
  if (cached?.title_en && cached?.content_en) {
    return cached;
  }

  let titleEn = post.title_en;
  if (!titleEn || hasCyrillic(titleEn)) {
    const sourceTitle = resolveSourceTitle ? resolveSourceTitle(post) : post.title;
    if (sourceTitle && hasCyrillic(sourceTitle)) {
      const translatedTitle = await translateTextViaGtx(sourceTitle);
      if (translatedTitle && !hasCyrillic(translatedTitle)) {
        titleEn = translatedTitle;
      }
    }
  }

  let contentEn = post.content_en;
  if (!contentEn || hasCyrillic(getMainBody(contentEn))) {
    const rawContent = String(post.content || '');
    const metaMatch = rawContent.match(/\n##\s+(Media|Links|Tags)\b/i);
    const mainBody = metaMatch ? rawContent.slice(0, metaMatch.index) : rawContent;
    const metaBody = metaMatch ? rawContent.slice(metaMatch.index) : '';

    if (hasCyrillic(mainBody)) {
      const groups = splitParagraphsForTranslation(mainBody);
      const translatedParts = [];
      for (const grp of groups) {
        const part = await translateTextViaGtx(grp);
        if (part) translatedParts.push(part);
      }
      if (translatedParts.length > 0) {
        const candidate = translatedParts.join('\n\n') + metaBody;
        if (!hasCyrillic(getMainBody(candidate))) {
          contentEn = candidate;
        }
      }
    }
  }

  if (!titleEn && !contentEn) return null;

  const result = {
    ...(titleEn ? { title_en: titleEn } : {}),
    ...(contentEn ? { content_en: contentEn } : {}),
  };

  cache[cacheKey] = result;
  writeCache(cache);
  return result;
};
