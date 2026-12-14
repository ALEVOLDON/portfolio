import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  hasCyrillic,
  getMainBody,
  isBrokenSourceTitle,
  isBrokenPostTitle,
  resolveSourceTitle,
  splitTextIntoChunks,
  needsTranslation,
} from '../scripts/translate-posts.mjs';

describe('translate-posts script helpers', () => {
  it('detects Cyrillic characters', () => {
    assert.equal(hasCyrillic('Hello world'), false);
    assert.equal(hasCyrillic('Привет world'), true);
  });

  it('separates main body from metadata sections', () => {
    const content = 'Body line\n\n## Media\n\n- [photo](https://example.com/a.jpg)\n\n## Tags\n\n#тег';
    assert.equal(getMainBody(content), 'Body line\n');
  });

  it('identifies broken source and post titles', () => {
    assert.equal(isBrokenSourceTitle('![Post cover](https://example.com/a.jpg)'), true);
    assert.equal(isBrokenSourceTitle('https://example.com'), true);
    assert.equal(isBrokenSourceTitle('Valid title'), false);

    assert.equal(isBrokenPostTitle('Заголовок'), true);
    assert.equal(isBrokenPostTitle('English title'), false);
  });

  it('resolves source title from content when title is a cover image', () => {
    const title = resolveSourceTitle({
      title: '![Post cover](https://example.com/img.jpg)',
      content: '📰 **Важная новость**\n\nПодробности ниже.',
    });
    assert.equal(title, '📰 Важная новость');
  });

  it('splits long text into chunks within maxLen', () => {
    const longText = Array.from({ length: 20 }, (_, i) => `Sentence number ${i + 1}.`).join(' ');
    const chunks = splitTextIntoChunks(longText, 100);
    assert.ok(chunks.length > 1);
    for (const c of chunks) {
      assert.ok(c.length <= 100);
    }
  });

  it('flags posts needing translation accurately', () => {
    assert.equal(
      needsTranslation({
        title: 'Пост',
        content: 'Контент',
      }),
      true
    );

    assert.equal(
      needsTranslation({
        title: 'Пост',
        content: 'Контент\n\n## Tags\n\n#тег',
        title_en: 'Post',
        content_en: 'Content\n\n## Tags\n\n#тег',
      }),
      false
    );
  });
});
