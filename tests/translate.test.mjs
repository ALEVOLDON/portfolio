import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  postNeedsEnglishTranslation,
  applyCachedTranslations,
  translatePostToEnglish,
} from '../src/services/translate.js';

const createMockStorage = () => {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  };
};

describe('translate service', () => {
  beforeEach(() => {
    globalThis.localStorage = createMockStorage();
  });

  it('detects when a post needs English translation', () => {
    assert.equal(
      postNeedsEnglishTranslation({
        id: 1,
        title: 'Привет мир',
        content: 'Текст на русском',
      }),
      true
    );

    assert.equal(
      postNeedsEnglishTranslation({
        id: 2,
        title: 'Привет мир',
        content: 'Текст на русском',
        title_en: 'Hello world',
        content_en: 'Text in English\n\n## Tags\n\n#тег',
      }),
      false
    );

    assert.equal(
      postNeedsEnglishTranslation({
        id: 3,
        title: 'Привет мир',
        content: 'Текст на русском',
        title_en: 'Привет мир',
        content_en: 'Text in English',
      }),
      true
    );
  });

  it('applies cached translations from localStorage without overwriting existing fields', () => {
    globalThis.localStorage.setItem(
      'brain_post_en_cache_v1',
      JSON.stringify({
        '10': { title_en: 'Cached title', content_en: 'Cached body' },
        '11': { title_en: 'Cached title 11', content_en: 'Cached body 11' },
      })
    );

    const posts = [
      { id: 10, title: 'Заголовок', content: 'Тело' },
      { id: 11, title: 'Заголовок 11', content: 'Тело 11', title_en: 'Existing EN title' },
    ];

    const updated = applyCachedTranslations(posts);
    assert.equal(updated[0].title_en, 'Cached title');
    assert.equal(updated[0].content_en, 'Cached body');
    assert.equal(updated[1].title_en, 'Existing EN title');
    assert.equal(updated[1].content_en, 'Cached body 11');
  });

  it('translates post via fetch, preserves metadata sections, and caches result', async () => {
    let fetchCalls = 0;
    globalThis.fetch = async (url) => {
      fetchCalls += 1;
      const q = new URL(url).searchParams.get('q') || '';
      const translated = q.includes('Заголовок')
        ? 'Translated title'
        : 'Translated body paragraph';
      return {
        ok: true,
        json: async () => [[[translated, q, null, null, 10]]],
      };
    };

    const post = {
      id: 99,
      title: 'Заголовок поста',
      content: 'Первый абзац на русском.\n\n## Media\n\n- [photo](https://example.com/a.jpg)\n\n## Tags\n\n#ai',
    };

    const first = await translatePostToEnglish(post);
    assert.equal(first.title_en, 'Translated title');
    assert.ok(first.content_en.startsWith('Translated body paragraph'));
    assert.ok(first.content_en.includes('## Media'));
    assert.ok(first.content_en.includes('## Tags'));
    assert.equal(fetchCalls, 2);

    const second = await translatePostToEnglish(post);
    assert.deepEqual(second, first);
    assert.equal(fetchCalls, 2, 'Expected second call to use localStorage cache');
  });
});

describe('public/data/posts.json integrity', () => {
  it('has valid non-Cyrillic English fields on the top 20 posts', () => {
    const postsPath = path.resolve(process.cwd(), 'public', 'data', 'posts.json');
    const data = JSON.parse(fs.readFileSync(postsPath, 'utf-8'));
    assert.ok(Array.isArray(data.posts) && data.posts.length > 0);

    for (const post of data.posts.slice(0, 20)) {
      assert.equal(
        postNeedsEnglishTranslation(post),
        false,
        `Post #${post.id} is missing valid English translation`
      );
    }
  });
});
