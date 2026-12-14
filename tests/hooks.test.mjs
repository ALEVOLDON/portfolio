import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

describe('Antigravity hooks', () => {
  it('has valid .agents/hooks.json configuration', () => {
    const hooksPath = path.resolve(process.cwd(), '.agents', 'hooks.json');
    const hooks = JSON.parse(fs.readFileSync(hooksPath, 'utf-8'));

    assert.ok(hooks['session-memory-reminder']?.SessionStart);
    assert.ok(hooks['post-edit-sanity']?.PostToolUse);
  });

  it('session-context.mjs outputs valid JSON with injectSteps when run from .agents/', () => {
    const agentsDir = path.resolve(process.cwd(), '.agents');
    const out = execFileSync(
      process.execPath,
      ['../scripts/hooks/session-context.mjs'],
      { cwd: agentsDir, encoding: 'utf-8' }
    );
    const parsed = JSON.parse(out);
    assert.ok(Array.isArray(parsed.injectSteps));
    assert.ok(parsed.injectSteps[0]?.systemMessage?.systemMessage);
  });

  it('post-edit-check.mjs outputs {} for valid posts.json payload', () => {
    const agentsDir = path.resolve(process.cwd(), '.agents');
    const postsPath = path.resolve(process.cwd(), 'public', 'data', 'posts.json');
    const stdinPayload = JSON.stringify({
      toolCall: { name: 'edit_file', args: { Path: postsPath } },
    });

    const out = execFileSync(
      process.execPath,
      ['../scripts/hooks/post-edit-check.mjs'],
      { cwd: agentsDir, input: stdinPayload, encoding: 'utf-8' }
    );
    assert.deepEqual(JSON.parse(out), {});
  });
});
