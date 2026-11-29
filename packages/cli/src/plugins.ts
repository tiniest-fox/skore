// The resolvers and runner plugins every run is made with.

import type { Resolver, RunnerPlugin } from "@orkatest/core/plugin"
import { vitestPlugin } from "@orkatest/vitest/plugin"
import { pnpmResolver } from "./resolvers/pnpm.ts"

export const RESOLVERS: readonly Resolver[] = [pnpmResolver]
export const PLUGINS: readonly RunnerPlugin[] = [vitestPlugin]
