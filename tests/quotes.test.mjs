import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { quotesData } from '../src/data/quotes.js';

describe('quotesData', () => {
  it('contains both en and ru ambient words and quotes', () => {
    for (const lang of ['en', 'ru']) {
      const section = quotesData[lang];
      assert.ok(section, `Missing quotesData.${lang}`);
      assert.ok(Array.isArray(section.ambientWords) && section.ambientWords.length > 0);
      assert.ok(Array.isArray(section.quotes) && section.quotes.length > 0);

      for (const item of section.quotes) {
        assert.equal(typeof item.quote, 'string');
        assert.ok(item.quote.trim().length > 0);
        assert.equal(typeof item.author, 'string');
        assert.ok(item.author.trim().length > 0);
      }
    }
  });
});
