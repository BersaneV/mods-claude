# Origin (sanitized)
30/10/2026, Portal Despacho Operation->Docs package closure.
Need: bumping DispatchWorkflow pulled a newer FuelOrder.Transport; preserved
FuelingLocal/FuelOrderLocal packages called a constructor removed in the current
Transport. Locked restore and build were green; the checker reported 2 missing
member references. Rebuilding both consumers inside the closure gave 0 missing
over 42 assemblies, and the consumer suites passed. Evidence lives in the
project plan (proposals-20261030/operation-package-closure/binary-reference-check-*.json).
