import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('repository hygiene and assets', () => {
  it('ensures .env.production contains no secret keys', () => {
    const envProdPath = path.resolve(process.cwd(), '.env.production');
    if (!fs.existsSync(envProdPath)) return;

    const content = fs.readFileSync(envProdPath, 'utf-8');
    const forbiddenKeys = [
      'TELEGRAM_BOT_TOKEN',
      'TELEGRAM_CHAT_ID',
      'TURNSTILE_SECRET_KEY',
      'GEMINI_API_KEY',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'VITE_GITHUB_TOKEN',
    ];

    for (const key of forbiddenKeys) {
      assert.equal(
        new RegExp(`^\\s*${key}\\s*=`, 'm').test(content),
        false,
        `Forbidden secret key ${key} found in .env.production`
      );
    }
  });

  it('verifies core public assets and manifest icons exist on disk', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const requiredAssets = [
      'avatar-320.jpg',
      'avatar-head.mp4',
      'grok-bg.mp4',
      'stylized-head.glb',
      'data/posts.json',
      'favicon-32x32.png',
      'apple-touch-icon.png',
      'og-preview.png',
      'site.webmanifest',
    ];

    for (const rel of requiredAssets) {
      assert.equal(
        fs.existsSync(path.join(publicDir, rel)),
        true,
        `Missing required public asset: public/${rel}`
      );
    }

    const manifest = JSON.parse(
      fs.readFileSync(path.join(publicDir, 'site.webmanifest'), 'utf-8')
    );
    for (const icon of manifest.icons || []) {
      const iconRel = String(icon.src || '').replace(/^\/+/, '');
      assert.equal(
        fs.existsSync(path.join(publicDir, iconRel)),
        true,
        `Missing manifest icon: public/${iconRel}`
      );
    }
  });

  it('verifies index.html contains large social preview Open Graph meta tags', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
    assert.ok(html.includes('content="summary_large_image"'));
    assert.ok(html.includes('content="https://alevoldon.com/og-preview.png"'));
    assert.ok(html.includes('property="og:image:width" content="1200"'));
    assert.ok(html.includes('property="og:image:height" content="630"'));
  });
});
