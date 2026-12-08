---
name: learned-dotnet-affine-lease-probe
description: Use when testing .NET code that awaits database or file operations while holding a synchronous thread-affine lease, especially when SQLite or immediately completing providers make tests pass.
---

# Detect suspension hidden by an immediately completing provider

A passing async test does not prove a synchronous authorization or transaction lease stays on its acquiring thread. SQLite and small local file operations can complete immediately and hide the issue.

1. Read the lease implementation and disposal contract. Apply this procedure only to an actual thread-affine lease (for example Monitor ownership); an async-compatible semaphore is different.
2. Bound the audit to the affected call chain. Find the acquisition, all awaits and await-using disposals reachable before release, and the synchronous commit/effect boundary. A captured authority snapshot is not itself a held lease.
3. Add a focused regression using a real affine lease. Assert Monitor.IsEntered or acquiring-thread identity during revalidation and disposal. Do not replace the lease with a no-op IDisposable.
4. Force the provider operation to suspend. For a database adapter, wrap the existing controlled connection so BeginDbTransactionAsync delays before delegating, preserving its real schema and commands. For file code, use a sufficiently large controlled input and verify that the regression fails; size alone is not proof of suspension. A dedicated initial thread plus Task.Delay provides a deterministic independent probe of the test mechanism.
5. Observe the pre-fix failure on the actual path. Distinguish wrong-thread validation/disposal from unrelated setup errors. Preserve the original checks and expected bytes/SQL.
6. Fit the correction to the existing contract. Commonly acquire the connection asynchronously first, then perform the protected synchronous transaction or file effect on the owning thread. Do not remove the lease, weaken revocation, add a new identity system, or use Task.Run while the old lease is held. Avoid blocking an async method that captures a synchronization context without proving that boundary safe.
7. Re-run the affected positive, rollback/revocation, cancellation and recovery cases. Keep provider/platform claims separate. Record that cancellation guards cannot interrupt a synchronous statement or filesystem call already executing.

Success means the regression first exposes the actual violation, then passes with the lease retained through the effect and disposed on its owning thread; relevant previous tests still pass. It does not establish distributed atomicity, source approval, corporate integration or operational acceptance.

Procedure validated with independent BCL-only dedicated-thread/Monitor suspension and synchronous-boundary probes, and controlled database/file regressions. Do not copy customer code, raw logs or credentials into this skill. Preserve the existing canonical learning system; add no hooks or automatic capture mechanism.
