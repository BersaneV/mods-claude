---
name: learned-debugging-feedback-loop
description: Use together with systematic-debugging whenever a bug, failing test, flaky behavior or performance regression needs diagnosis. Adds the red feedback-loop gate, repro minimisation, ranked falsifiable hypotheses, tagged instrumentation, regression-seam check and cleanup checklist.
---

# Debugging feedback loop

Companion to `superpowers:systematic-debugging`. Keep its phases, layer-by-layer evidence, working-example comparison and the three-failed-fixes architecture stop. This skill sharpens four points: when reproduction counts as done, how hypotheses are formed, how instrumentation is removed, and when a regression test can be trusted.

Redact secrets in everything you show: write `<REDACTED>`, keep credentials in environment variables, and quote only the log or header lines that carry the signal.

## 1. Build a tight, red loop first

A **red loop** is one command that goes red on this exact bug and green once it is fixed. With it, bisection and hypothesis testing become mechanical. Spend disproportionate effort here, before reading code to build a theory.

Ways to build one, roughly in order of preference:

1. Failing test at the seam that reaches the bug (unit, integration, e2e).
2. Curl/HTTP script against a running dev or HOM server.
3. CLI run on a fixture input, diffed against a known-good snapshot.
4. Headless browser script asserting on DOM, console or network.
5. Replay of a captured request, payload or event log through the code path.
6. Throwaway harness: the smallest subset of the system (one service, faked dependencies) that hits the path with one call.
7. Property/fuzz loop over many random inputs, for "sometimes wrong output".
8. Bisection harness (`git bisect run`) when the bug appeared between two known states (commit, dataset, version).
9. Differential loop: the same input through old vs new version or two configs, diffing the outputs.
10. Human-in-the-loop script, as a last resort: copy `scripts/hitl-loop.template.sh` so a person's clicks still produce structured `KEY=VALUE` output.

Then **tighten** it: make it faster (narrow the scope, skip unrelated setup), make the signal sharper (assert the user's symptom, beyond "didn't crash") and make it deterministic (pin time, seed randomness, isolate the filesystem and network).

For flaky bugs, the goal is a **higher reproduction rate**, not a clean repro: loop the trigger many times, parallelise, add stress or delays in the suspected window. 50% is debuggable; 1% is not.

Done when you can show one command, already run, with its redacted output, that is:
- red-capable: it drives the real code path and asserts the user's exact symptom;
- deterministic: same verdict every run, or a pinned high rate for flaky bugs;
- fast: seconds;
- agent-runnable: unattended, or through the HITL script.

If no loop can be built, say so, list what you tried, and name what would unblock it (environment access, a redacted captured artifact, or permission for temporary instrumentation). A subagent delivers this as its blocker instead of guessing a cause.

## 2. Confirm and minimise

Confirm the loop reproduces the failure the user described, not a nearby one; a different bug leads to a different fix. Capture the exact symptom for later comparison.

Then shrink the repro by cutting inputs, callers, config, data and steps **one at a time**, re-running after each cut. Done when every remaining element is load-bearing: removing any one turns the loop green. The minimal repro narrows the hypothesis space and becomes the regression test.

## 3. Rank 3-5 falsifiable hypotheses

Write 3-5 ranked hypotheses before testing any; a single hypothesis anchors on the first plausible idea. Each states its prediction:

> If X is the cause, then changing Y makes the bug disappear (or changing Z makes it worse).

A hypothesis with no testable prediction gets sharpened or dropped. In an interactive session, show the ranking to the user while you proceed, since domain knowledge often re-ranks it instantly ("we deployed a change to #3 yesterday"). A subagent records the ranking in its delivery and proceeds without waiting.

## 4. Instrument one variable at a time

Each probe maps to one prediction. Prefer a debugger or REPL, then targeted logs at the boundaries that separate hypotheses.

Prefix every temporary log with a unique tag such as `[DEBUG-a4f2]`, so cleanup is one search.

For performance regressions, measure a baseline first (timing harness, profiler, query plan), then bisect. Measure before changing code.

## 5. Fix behind a trustworthy regression test

A regression test is only worth writing at a **correct seam**: one that reproduces the real bug pattern as it happens at the call site. A seam that is too shallow (a single caller when the bug needs several, a unit test that cannot replay the triggering chain) gives false confidence. If no correct seam exists, record that as an architectural finding.

With a correct seam:
1. Turn the minimal repro into a failing test there and watch it fail. If you forced the red by mutating code or a fixture, diff against a pristine copy to prove the mutation landed.
2. Apply the fix and watch the test pass.
3. Re-run the original, un-minimised loop from step 1.

## 6. Cleanup before claiming done

- The step 1 loop no longer reproduces the bug.
- The regression test passes, or the missing seam is documented.
- A search for the debug tag returns nothing.
- Throwaway harnesses are deleted or kept in a clearly marked debug location.
- The confirmed hypothesis is stated in the commit or PR message, and is a candidate for Learning Loop capture when it is a non-obvious root cause.

Adapted from `diagnosing-bugs` in mattpocock/skills (MIT License, Copyright (c) 2026 Matt Pocock), revision a496f55.
