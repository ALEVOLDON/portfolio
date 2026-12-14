import fs from 'node:fs';
import path from 'node:path';

let input = {};
try {
  const raw = fs.readFileSync(0, 'utf-8');
  if (raw.trim()) input = JSON.parse(raw);
} catch {
  // Ignore malformed stdin
}

const targetPath = String(input?.toolCall?.args?.Path || '');
if (targetPath.endsWith('posts.json') && fs.existsSync(targetPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
    if (!Array.isArray(parsed?.posts)) {
      console.error('[hook] posts.json is missing a posts array');
    }
  } catch (err) {
    console.error(`[hook] Invalid JSON in ${path.basename(targetPath)}: ${err.message}`);
  }
}

process.stdout.write('{}');
