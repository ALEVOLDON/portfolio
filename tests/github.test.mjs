import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  FALLBACK_PROFILE,
  FALLBACK_REPOS,
  FALLBACK_STATS,
  FALLBACK_README,
  getCachedPortfolioData,
  isCachedPortfolioFresh,
  fetchPortfolioData,
} from '../src/services/github.js';

const createMockStorage = () => {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
};

describe('github service', () => {
  beforeEach(() => {
    globalThis.localStorage = createMockStorage();
  });

  it('exports valid fallback portfolio data', () => {
    assert.ok(FALLBACK_PROFILE.name);
    assert.ok(Array.isArray(FALLBACK_REPOS) && FALLBACK_REPOS.length > 0);
    assert.equal(typeof FALLBACK_STATS.totalStars, 'number');
    assert.equal(typeof FALLBACK_README, 'string');
  });

  it('evaluates cache freshness correctly', () => {
    assert.equal(isCachedPortfolioFresh(null), false);
    assert.equal(isCachedPortfolioFresh({ timestamp: Date.now(), isFallback: true }), false);
    assert.equal(isCachedPortfolioFresh({ timestamp: Date.now(), isFallback: false }), true);
    assert.equal(
      isCachedPortfolioFresh({ timestamp: Date.now() - 25 * 60 * 60 * 1000, isFallback: false }),
      false
    );
  });

  it('falls back gracefully when GitHub API returns 403 rate limit', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      json: async () => ({ message: 'API rate limit exceeded' }),
      text: async () => '',
    });

    const result = await fetchPortfolioData('ALEVOLDON');
    assert.equal(result.rateLimited, true);
    assert.equal(result.data.profile.name, FALLBACK_PROFILE.name);
    assert.ok(getCachedPortfolioData());
  });
});
