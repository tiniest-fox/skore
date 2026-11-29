// Commands into stages: each command through the resolvers in order, the first that knows
// it resolving it, and a command none knows as one stage, run as written.

import type { Resolver, RunnerPlugin, Stage } from "@orkatest/core/plugin"
import { Refused } from "./refused.ts"

/** How deep one command may resolve into another: past it, a script is calling itself. */
const NESTING = 10

export const resolveAll = (
  root: string,
  commands: readonly string[],
  resolvers: readonly Resolver[],
  plugins: readonly RunnerPlugin[],
): readonly Stage[] => {
  const claimed = (stage: Stage): boolean => plugins.some((p) => p.claims(stage))
  const resolveOne = (command: string, dir: string, depth: number): readonly Stage[] => {
    if (depth > NESTING)
      throw new Refused(`${command}: scripts nest more than ${NESTING} deep, so one calls itself`)
    const context = {
      root,
      dir,
      claimed,
      again: (next: string, at: string) => resolveOne(next, at, depth + 1),
    }
    for (const resolver of resolvers) {
      const stages = resolver.resolve(command, context)
      if (stages !== undefined) return stages
    }
    return [{ command, dir, text: command, script: command }]
  }
  return commands.flatMap((command) => resolveOne(command, root, 0))
}
