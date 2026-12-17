/**
 * Import this first in every script that uses a workspace library
 * (@jost/models). The build keeps those libraries as files next to the API
 * (dist/apps/api/libs/...) and its main.js teaches Node where they are; a
 * script started on its own bypasses main.js and needs the same. A
 * synchronous resolve hook does it for require() as for import.
 */
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// This file is at <build>/apps/api/src/cli/workspace-libs.js
const BUILD_ROOT = join(__dirname, '../../../..');
const LIBRARIES: Record<string, string> = {
  '@jost/models': 'libs/models/src/index.js',
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    const file = LIBRARIES[specifier] && join(BUILD_ROOT, LIBRARIES[specifier]);
    // A plain absolute path: require() takes no file: URL
    if (file && existsSync(file)) return nextResolve(file, context);
    return nextResolve(specifier, context);
  },
});
