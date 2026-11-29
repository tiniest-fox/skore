// The keys records are kept under. Each is a sha-256 of what the record depends on, so a
// record made in one worktree is found in every other that holds the same files.

import { createHash } from "node:crypto"
import { type Across, type Machine, platformPart } from "./machine.ts"
import { RECORDING_FORMAT } from "./recording/types.ts"

const sha = (text: string): string => createHash("sha256").update(text).digest("hex")

/**
 * A whole command's pass: the tree it ran on, the command as written, and the machine. A
 * command that writes files changes the tree, so the key is taken before it runs.
 */
export const passKey = (o: {
  readonly tree: string
  readonly command: string
  readonly machine: Machine
  readonly across: Across
}): string => sha(`pass\n${o.tree}\n${platformPart(o.machine, o.across)}\n${o.command}\n`)

/**
 * The units proven under `label` on a tree. No command is in the key, so two commands
 * that declare the same label read each other's proofs.
 */
export const unitKey = (o: {
  readonly tree: string
  readonly label: string
  readonly machine: Machine
  readonly across: Across
}): string => sha(`units\n${o.tree}\n${o.label}\n${platformPart(o.machine, o.across)}\n`)

/**
 * The prints kept under `label`. No tree: a print holds on any tree its inputs agree with.
 * The sealed tools are in the key, since a print made trusting a tool is no print for a run
 * that does not. The OS and the architecture always are, because a print holds the hashes
 * of binaries. The recording format is, so a print made under looser rules is not read.
 */
export const printKey = (o: {
  readonly label: string
  readonly machine: Machine
  readonly sealed: readonly string[]
}): string =>
  sha(
    `prints\n${String(RECORDING_FORMAT)}\n${o.label}\n${o.machine.platform} ${o.machine.arch}\n${[...o.sealed].toSorted().join(",")}\n`,
  )

/** Where the last pass of `name` in the checkout at `cwd` is kept. */
export const lastTreeKey = (name: string, cwd: string): string => sha(`${name}\n${cwd}\n`)
