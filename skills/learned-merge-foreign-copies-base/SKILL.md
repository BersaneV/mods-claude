---
name: learned-merge-foreign-copies-base
description: Use when a Git merge reports many conflicts (including add/add) because one branch carries copied files from another branch's older states without shared history, so Git picked a bad merge base. Covers recovering the real per-file base via git log --find-object, redoing the three-way merge per file outside the worktree, classifying "lost" lines by provenance, checking all auto-merged files, and verifying before push.
---

# Merge with foreign copies: recover the real base per file

## Trigger
`git merge` (or GitHub "CONFLICTING") shows conflicts where the diff3 view has an empty BASE, or
add/add conflicts (`path is in the index, but not at stage 1`), and one side is known to have
copied/composed files from the other branch's history (cherry-pick, compose, snapshot) instead of merging it.

## Procedure
1. Start the merge without committing: `git merge --no-ff --no-commit <other>`. Never `git checkout --conflict`,
   `reset` or `stash` in shared worktrees; work on copies in a scratch directory.
2. For each conflicted file, find the real base: iterate the blobs of the file in OUR history
   (`git log --format=%H HEAD -- <file>` + `git rev-parse <commit>:<file>`) and take the most recent one that
   also exists in THEIR history (`git log <their-ref> -1 --find-object=<blob>`). If none is found, compare our
   blob against each of their historical versions of the file and take the one with the smallest diff
   (verify it reproduces our file with only our known delta).
3. `git merge-file -p --diff3 ours base theirs` per file into the scratch directory. Files where ours == base
   take THEIRS wholesale. Resolve the remaining hunks so the result is THEIRS + only OUR additions.
4. Guard against duplicated text (e.g. repeated audit checklists): when an `old_str`-style anchor repeats,
   anchor on the nearest unique heading block, and assert `text.count(block) == 1` before applying.
5. Copy the resolved files into the worktree, `git add` them, then check every file that differs from BOTH
   parents (`git diff --name-only` crossed), not only the ones Git flagged: auto-merged files must equal a
   clean three-way result.
6. Classify any line present in ours but absent from the result with `git log --all -S'<line>'`: a copy of
   an older state of the other branch is not a lost change; a genuine own addition must be re-applied.
7. Build and run the suites of BOTH sides on the merged tree before pushing; record the per-file base list
   (`file | ours= theirs= base= (commit)`) next to the logs, outside Git.

## Success criteria
- Every conflicted file equals THEIRS or THEIRS + verified own additions; zero lines of either side lost.
- Independent review of the merge commit reproduces each file byte-for-byte with `git merge-file` and the recorded base.

## Origin (sanitized)
Validated on 2026-11-02 merging a long-lived feature branch (16 conflicts, 3 add/add) that carried composed
copies of a sibling PR; 11 files became identical to main, 5 kept only the branch's additions; reviewer confirmed.
