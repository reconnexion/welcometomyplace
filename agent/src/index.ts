import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startAgent } from '@activitypods/agent';

const root = path.resolve(import.meta.dirname, '../..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));

const frontendDir = path.join(root, 'frontend', 'dist');

// Read by index.html (see frontend/src/maintenance.tsx and Banner.tsx), so that they can be changed without rebuilding
if (process.env.NODE_ENV === 'production') {
  const { MAINTENANCE, MAINTENANCE_PREVIEW_CODE, BANNER_MESSAGE } = process.env;
  const maintenance =
    MAINTENANCE === 'true'
      ? {
          previewCodeHash: MAINTENANCE_PREVIEW_CODE
            ? createHash('sha256').update(MAINTENANCE_PREVIEW_CODE).digest('hex')
            : ''
        }
      : null;
  await writeFile(
    path.join(frontendDir, 'maintenance.js'),
    `window.MAINTENANCE = ${JSON.stringify(maintenance)};\nwindow.BANNER_MESSAGE = ${JSON.stringify(BANNER_MESSAGE || '')};\n`
  );
}

await startAgent({
  dataDir: process.env.DATA_DIR || path.join(root, 'data'),
  manifestPath: path.join(root, 'frontend', 'app-manifest.json'),
  frontendDir,
  servicesDir: path.join(import.meta.dirname, 'services')
});
