// Whose machine a key names, and whether it trusts what a print assumes.

import { trustsOn } from "./recording/trust.ts"
import type { Mark } from "./recording/types.ts"

export interface Machine {
  readonly platform: string
  readonly arch: string
  readonly trusts: boolean
}

/** This machine, with trust read from the environment as the process starts: see `trustsOn`. */
export const THIS_MACHINE: Machine = {
  platform: process.platform,
  arch: process.arch,
  trusts: trustsOn(process.env),
}

/**
 * What a unit proof or a pass may cross. `platform` keeps a record to the OS and the
 * architecture it was made on; `os` lets it cross architectures, for a run whose answer
 * does not change between them. A print never crosses either: it holds binaries' hashes.
 */
export const ACROSS = ["platform", "os"] as const
export type Across = (typeof ACROSS)[number]

/** The part of a key that names the machine, under `across`. */
export const platformPart = (machine: Machine, across: Across): string =>
  across === "os" ? machine.platform : `${machine.platform} ${machine.arch}`

/** The mark of a print `machine` makes: see `Mark`. */
export const markOf = (machine: Machine): Mark => (machine.trusts ? "trusting" : "skeptical")
