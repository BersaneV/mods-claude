---
name: learned-nuget-closure-binary-compat
description: Use when publishing a new version of internal .NET NuGet packages whose consumers also resolve older, preserved packages compiled against the previous dependency versions (version bump of a dependency closure, local/canonical feeds, locked restore). Detects MissingMethod/TypeLoad risks that restore and build do not catch.
---

# Binary compatibility of a bumped NuGet closure

## When
A package bump makes NuGet unify a dependency to a newer version for a consumer
that also references a prebuilt package compiled against the older one
(e.g. `A 2.0` -> `B 2.0`, while preserved `C 1.0` -> `B 1.0`). Restore/build of
the consumer succeed; a removed/changed member used by `C` only fails at runtime.

## Procedure
1. Assign an unused immutable version to each producer that actually changes.
   A command-line MSBuild `-p:Version=...` propagates to project references.
   When a dependency must keep its existing version, set the version in the
   producer project alone. Before distributing the nupkg, inspect its embedded
   nuspec and compare dependency IDs and versions to the intended closure.
   Restore the affected consumers with the new package absent from the package
   cache, then compare the versioned nupkg, lock contentHash and loaded DLL.
2. Extract `lib/*/*.dll` of the new packages into `new/`, and of every other
   package of the consumer feed into per-package folders.
3. Copy `scripts/` to a scratch directory, `dotnet build -c Release` (shared
   framework only, no package restore) and run
   `dotnet refcheck.dll new/ <consumer dlls...>` (pass paths with `xargs -0`;
   zsh does not word-split variables). It resolves every TypeRef/MemberRef
   (including members of generic instantiations and type forwarders) whose
   scope is one of the new assemblies; exit 1 lists the missing ones.
4. Sanity: run the same consumers against the OLD assemblies -> 0 missing.
5. Any missing member: rebuild those consumers from the same source commit at
   the same new version (extend the closure) and rerun until 0 missing. Do not
   force old dependency pins.
6. Keep the JSON outputs next to the package receipt (id, version, sha256,
   contentHash, commit), then run locked restore/build and behavioural suites.

## Limits
Static metadata only: does not prove behaviour, virtual/interface semantic
changes, reflection or serialization contracts. A clean result is necessary, not
sufficient. References to assemblies outside `new/` are not checked.

## Success
Checker exits 0 with `missingTotal: 0` for all preserved consumers and the new
closure, and the sanity run against the old assemblies is also 0.

Origin: references/origin.md
