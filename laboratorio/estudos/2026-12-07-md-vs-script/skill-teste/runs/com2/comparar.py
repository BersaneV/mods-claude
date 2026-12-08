import json, sys
a = json.load(open(sys.argv[1])); b = json.load(open(sys.argv[2]))
diffs = []
def norm_list(x, key): return sorted([json.dumps(i, sort_keys=True) for i in x])
if a.get("mes_alvo") != b.get("mes_alvo"): diffs.append(("mes_alvo", a.get("mes_alvo"), b.get("mes_alvo")))
sa = {r["vendedor"]: r for r in a["summary_by_rep"]}; sb = {r["vendedor"]: r for r in b["summary_by_rep"]}
if sorted(sa) != sorted(sb): diffs.append(("vendedores", sorted(sa), sorted(sb)))
for v in sorted(set(sa) & set(sb)):
    for k in sorted(set(sa[v]) | set(sb[v])):
        if k == "vendedor": continue
        if sa[v].get(k) != sb[v].get(k): diffs.append((f"{v}.{k}", sa[v].get(k), sb[v].get(k)))
for campo in ["applied_exceptions","rejected_exceptions","audit_anomalies"]:
    la, lb = norm_list(a.get(campo, []), campo), norm_list(b.get(campo, []), campo)
    if la != lb:
        only_a = [x for x in la if x not in lb]; only_b = [x for x in lb if x not in la]
        diffs.append((campo, only_a, only_b))
print("DIVERGENCIAS:", len(diffs))
for d in diffs: print(d)
