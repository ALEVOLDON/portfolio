import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { translations } from '../src/data/translations.js';

const collectKeys = (obj, prefix = '') => {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
};

describe('translations dictionary', () => {
  it('provides both en and ru locales with matching key structure', () => {
    assert.ok(translations.en, 'Missing en translations');
    assert.ok(translations.ru, 'Missing ru translations');

    const enKeys = collectKeys(translations.en);
    const ruKeys = collectKeys(translations.ru);
    assert.deepEqual(enKeys, ruKeys);
  });

  it('has non-empty brain section labels in both languages', () => {
    for (const lang of ['en', 'ru']) {
      assert.ok(translations[lang].brain.posts.length > 0);
      assert.ok(translations[lang].brain.searchPlaceholder.length > 0);
      assert.ok(translations[lang].brain.noPostsFound.length > 0);
    }
  });
});
