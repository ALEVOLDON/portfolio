import fs from 'node:fs';
import path from 'node:path';

const memoryPath = path.resolve(process.cwd(), 'MEMORY.md');
const hasMemory = fs.existsSync(memoryPath);

const output = hasMemory
  ? {
      injectSteps: [
        {
          systemMessage: {
            systemMessage:
              'Workspace memory active (.agents/MEMORY.md). Run `npm test` and `npm run lint` after edits.',
          },
        },
      ],
    }
  : {};

process.stdout.write(JSON.stringify(output));
