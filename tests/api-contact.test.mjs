import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import vercelHandler from '../api/contact.js';
import { handler as netlifyHandler } from '../netlify/functions/contact.js';

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

describe('contact serverless handlers', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    process.env.TELEGRAM_CHAT_ID = '123456';
    delete process.env.TURNSTILE_SECRET_KEY;
  });

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it('returns 500 when Telegram environment variables are missing', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const res = createMockRes();
    await vercelHandler({ method: 'POST', body: {} }, res);
    assert.equal(res.statusCode, 500);

    const netlifyRes = await netlifyHandler({ httpMethod: 'POST', body: '{}' });
    assert.equal(netlifyRes.statusCode, 500);
  });

  it('rejects non-POST methods with 405 on both Vercel and Netlify handlers', async () => {
    const res = createMockRes();
    await vercelHandler({ method: 'GET' }, res);
    assert.equal(res.statusCode, 405);

    const netlifyRes = await netlifyHandler({ httpMethod: 'GET' });
    assert.equal(netlifyRes.statusCode, 405);
  });

  it('rejects malformed or non-object JSON bodies with 400', async () => {
    const res = createMockRes();
    await vercelHandler({ method: 'POST', body: '{bad-json' }, res);
    assert.equal(res.statusCode, 400);

    const resArray = createMockRes();
    await vercelHandler({ method: 'POST', body: '[]' }, resArray);
    assert.equal(resArray.statusCode, 400);

    const netlifyRes = await netlifyHandler({ httpMethod: 'POST', body: '{bad-json' });
    assert.equal(netlifyRes.statusCode, 400);

    const netlifyArrayRes = await netlifyHandler({ httpMethod: 'POST', body: '[]' });
    assert.equal(netlifyArrayRes.statusCode, 400);
  });

  it('validates required fields and returns 400 when missing', async () => {
    const res = createMockRes();
    await vercelHandler({ method: 'POST', body: { name: 'Alex' } }, res);
    assert.equal(res.statusCode, 400);

    const netlifyRes = await netlifyHandler({
      httpMethod: 'POST',
      body: JSON.stringify({ name: 'Alex' }),
    });
    assert.equal(netlifyRes.statusCode, 400);
  });

  it('silently accepts honeypot submissions without calling Telegram API', async () => {
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      return { ok: true, json: async () => ({ ok: true }) };
    };

    const res = createMockRes();
    await vercelHandler(
      { method: 'POST', body: { name: 'Bot', email: 'b@b.com', message: 'hi', company: 'SpamCorp' } },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(called, false);
  });

  it('enforces Turnstile verification when TURNSTILE_SECRET_KEY is set', async () => {
    process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret';
    globalThis.fetch = async (url) => {
      if (String(url).includes('turnstile')) {
        return { ok: true, json: async () => ({ success: false }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    };

    const res = createMockRes();
    await vercelHandler(
      {
        method: 'POST',
        body: {
          name: 'Alex',
          email: 'alex@example.com',
          message: 'Hello!',
          turnstileToken: 'bad-token',
        },
      },
      res
    );
    assert.equal(res.statusCode, 400);

    const netlifyRes = await netlifyHandler({
      httpMethod: 'POST',
      body: JSON.stringify({
        name: 'Alex',
        email: 'alex@example.com',
        message: 'Hello!',
        turnstileToken: 'bad-token',
      }),
    });
    assert.equal(netlifyRes.statusCode, 400);
  });

  it('sends Telegram message when payload is valid on both Vercel and Netlify handlers', async () => {
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return { ok: true, json: async () => ({ ok: true }) };
    };

    const res = createMockRes();
    await vercelHandler(
      {
        method: 'POST',
        headers: {},
        body: { name: 'Alex', email: 'alex@example.com', message: 'Hello!' },
      },
      res
    );
    assert.equal(res.statusCode, 200);

    const netlifyRes = await netlifyHandler({
      httpMethod: 'POST',
      headers: {},
      body: JSON.stringify({ name: 'Alex', email: 'alex@example.com', message: 'Hello!' }),
    });
    assert.equal(netlifyRes.statusCode, 200);
    assert.equal(urls.length, 2);
    assert.ok(urls.every((u) => u.includes('api.telegram.org/bottest-token/sendMessage')));
  });
});
