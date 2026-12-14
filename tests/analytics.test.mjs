import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { sanitizeAnalyticsProps, trackEvent } from '../src/services/analytics.js';

describe('analytics service', () => {
  it('sanitizes props by keeping primitives and dropping objects/null/non-finite numbers', () => {
    const longStr = 'a'.repeat(200);
    const cleaned = sanitizeAnalyticsProps({
      project: 'index',
      count: 42,
      active: true,
      badNum: Number.NaN,
      empty: null,
      undef: undefined,
      nested: { secret: 'nope' },
      fn: () => {},
      longText: longStr,
    });

    assert.equal(cleaned.project, 'index');
    assert.equal(cleaned.count, 42);
    assert.equal(cleaned.active, true);
    assert.equal(cleaned.longText.length, 120);
    assert.equal('badNum' in cleaned, false);
    assert.equal('empty' in cleaned, false);
    assert.equal('undef' in cleaned, false);
    assert.equal('nested' in cleaned, false);
    assert.equal('fn' in cleaned, false);
  });

  it('tracks events to both Vercel track and Clarity when available', () => {
    const vercelCalls = [];
    const clarityCalls = [];

    trackEvent(
      'project_click',
      { project: 'Modular-Genesis', mode: 'featured', ignored: { a: 1 } },
      {
        vercelTrack: (name, props) => vercelCalls.push({ name, props }),
        windowObj: {
          clarity: (...args) => clarityCalls.push(args),
        },
      }
    );

    assert.deepEqual(vercelCalls, [
      { name: 'project_click', props: { project: 'Modular-Genesis', mode: 'featured' } },
    ]);
    assert.deepEqual(clarityCalls, [['event', 'project_click']]);
  });

  it('swallows errors when analytics providers throw', () => {
    assert.doesNotThrow(() => {
      trackEvent(
        'contact_submit',
        { status: 'success' },
        {
          vercelTrack: () => {
            throw new Error('Blocked by adblocker');
          },
          windowObj: {
            clarity: () => {
              throw new Error('Clarity error');
            },
          },
        }
      );
    });
  });
});
