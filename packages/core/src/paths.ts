// Where the files a run hands to other processes are.
//
// From source, beside this file as `.ts`. In the published package, every module is
// bundled into one `.mjs` in `dist/`, whose `import.meta.url` is the bundle's own, and each
// file handed to another process is a bundle beside it. The vitest plugin's stage and
// setup file are found the same way.

import { fileURLToPath } from "node:url"

/**
 * The recording hook, as `NODE_OPTIONS=--import` loads it. Node runs it as written, with
 * its types stripped, and every child it is handed to does the same.
 */
export const HOOK = fileURLToPath(
  new URL(
    import.meta.url.endsWith(".mjs") ? "./recording-hook.mjs" : "./hook/recording-hook.ts",
    import.meta.url,
  ),
)
