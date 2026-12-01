// The resolvers and runner plugins every run is made with.

import type { Resolver, RunnerPlugin } from "@skore/core/plugin"
import { rspecPlugin } from "@skore/rspec/plugin"
import { vitestPlugin } from "@skore/vitest/plugin"
import { pnpmResolver } from "./resolvers/pnpm.ts"

export const RESOLVERS: readonly Resolver[] = [pnpmResolver]
export const PLUGINS: readonly RunnerPlugin[] = [vitestPlugin, rspecPlugin]
