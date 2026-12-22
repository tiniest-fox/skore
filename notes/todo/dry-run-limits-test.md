# The time-limit flow test compares two timed runs

`test/stryker.test.ts` checks that no mutant's time limit from a reused dry run is shorter than
the one a full dry run gives. The two limits come from two separate Stryker runs. The reused one
keeps only the padding of `1.5` times one measured overhead as its margin: 50 to 150 ms on a small project,
measured the same on 0.4.0. It failed once, by 46 ms, with isolation on, while the packed flows ran.

**Trigger:** it fails again on a change that does not touch how a limit is estimated. Then compare
the limits with a stated allowance for noise, or feed both runs a fixed overhead.
