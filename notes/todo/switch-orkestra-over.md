# Switch Orkestra to orkatest

Orkestra still runs its own copy of the recording hook, the stage runner and the print
store. The steps, and the flags each check header key maps to, are in
`notes/2026-11/extraction.md` under "Switching Orkestra over".

**Trigger:** a change to the recording code that would otherwise have to be made in both
repositories, or orkatest's first published release. Settled when Orkestra's checks run
through orkatest and its copies are deleted.
