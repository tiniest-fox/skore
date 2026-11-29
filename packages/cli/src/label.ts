// The label a claimed stage's units and prints are kept under.

import { relative } from "node:path"
import type { RunnerPlugin, Stage } from "@orkatest/core/plugin"

/**
 * `given` where the run names one, so stages can share their records on purpose; otherwise
 * the plugin, the directory the stage runs in, and the plugin's identity of the stage — so
 * a file proven under one configuration is not skipped under another.
 */
export const labelOf = (
  root: string,
  plugin: RunnerPlugin,
  stage: Stage,
  given: string | undefined,
): string =>
  given ?? `${plugin.name} ${relative(root, stage.dir) || "."}: ${plugin.identity(stage)}`
