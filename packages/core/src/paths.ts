// Where the files a run hands to other processes are.

import { fileURLToPath } from "node:url"

/**
 * The recording hook, as `NODE_OPTIONS=--import` loads it. Node runs it as written, with
 * its types stripped, and every child it is handed to does the same.
 */
export const HOOK = fileURLToPath(new URL("./hook/recording-hook.ts", import.meta.url))
