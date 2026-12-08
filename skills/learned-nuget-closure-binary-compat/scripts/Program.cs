using System.Collections.Immutable;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Text.Json;
// args: <newAssembliesDir> <consumerDll>...
// Resolves every TypeRef/MemberRef that targets an assembly present in newAssembliesDir
// against that new assembly (types incl. forwarders; members by name + decoded signature).
var newDir = args[0];
var targets = Directory.GetFiles(newDir, "*.dll").ToDictionary(f => Path.GetFileNameWithoutExtension(f), f => f, StringComparer.OrdinalIgnoreCase);
var index = new Dictionary<string, Model>(StringComparer.OrdinalIgnoreCase);
foreach (var (n, f) in targets) index[n] = Model.Load(f);
bool Has(Model m, string key) { if (m.Members.Contains(key)) return true; var t = key[..key.IndexOf("::")]; return m.Forwarded.Contains(t) && index.Values.Any(o => o.Members.Contains(key)); }
var results = new List<object>(); var failures = 0;
foreach (var consumer in args.Skip(1))
{
    using var pe = new PEReader(File.OpenRead(consumer)); var md = pe.GetMetadataReader();
    var checkedRefs = 0; var missing = new List<string>();
    string? Scope(TypeReferenceHandle h)
    {
        var tr = md.GetTypeReference(h);
        return tr.ResolutionScope.Kind switch
        {
            HandleKind.AssemblyReference => md.GetString(md.GetAssemblyReference((AssemblyReferenceHandle)tr.ResolutionScope).Name),
            HandleKind.TypeReference => Scope((TypeReferenceHandle)tr.ResolutionScope),
            _ => null
        };
    }
    string Full(TypeReferenceHandle h)
    {
        var tr = md.GetTypeReference(h);
        var name = md.GetString(tr.Name);
        if (tr.ResolutionScope.Kind == HandleKind.TypeReference) return Full((TypeReferenceHandle)tr.ResolutionScope) + "/" + name;
        var ns = md.GetString(tr.Namespace); return ns.Length == 0 ? name : ns + "." + name;
    }
    foreach (var h in md.TypeReferences)
    {
        var s = Scope(h); if (s is null || !index.TryGetValue(s, out var m)) continue;
        checkedRefs++; var t = Full(h);
        if (!m.Types.Contains(t) && !m.Forwarded.Contains(t)) missing.Add($"type {s}:{t}");
    }
    var prov = new SigProvider(md);
    foreach (var h in md.MemberReferences)
    {
        var mr = md.GetMemberReference(h);
        if (mr.Parent.Kind != HandleKind.TypeReference) continue; // generic instantiations via TypeSpec handled below
        var parent = (TypeReferenceHandle)mr.Parent; var s = Scope(parent);
        if (s is null || !index.TryGetValue(s, out var m)) continue;
        checkedRefs++;
        var key = Full(parent) + "::" + md.GetString(mr.Name) + Sig(mr, prov);
        if (!Has(m, key)) missing.Add($"member {s}:{key}");
    }
    foreach (var h in md.MemberReferences)
    {
        var mr = md.GetMemberReference(h);
        if (mr.Parent.Kind != HandleKind.TypeSpecification) continue;
        var spec = md.GetTypeSpecification((TypeSpecificationHandle)mr.Parent);
        var br = md.GetBlobReader(spec.Signature);
        if (br.ReadSignatureTypeCode() != SignatureTypeCode.GenericTypeInstance) continue;
        br.ReadCompressedInteger(); var th = br.ReadTypeHandle();
        if (th.Kind != HandleKind.TypeReference) continue;
        var s = Scope((TypeReferenceHandle)th); if (s is null || !index.TryGetValue(s, out var m)) continue;
        checkedRefs++;
        var key = Full((TypeReferenceHandle)th) + "::" + md.GetString(mr.Name) + Sig(mr, prov);
        if (!Has(m, key)) missing.Add($"member {s}:{key}");
    }
    failures += missing.Count;
    results.Add(new { consumer = Path.GetFileName(consumer), checkedReferences = checkedRefs, missing });
}
Console.WriteLine(JsonSerializer.Serialize(new { newAssemblies = targets.Keys.OrderBy(x => x), results, missingTotal = failures }, new JsonSerializerOptions { WriteIndented = true }));
return failures == 0 ? 0 : 1;

static string Sig(MemberReference mr, SigProvider p) => mr.GetKind() == MemberReferenceKind.Method
    ? FormatMethod(mr.DecodeMethodSignature(p, null)) : ":" + mr.DecodeFieldSignature(p, null);
static string FormatMethod(MethodSignature<string> s) => $"`{s.GenericParameterCount}({string.Join(",", s.ParameterTypes)}):{s.ReturnType}";

sealed class Model
{
    public HashSet<string> Types = new(); public HashSet<string> Forwarded = new(); public HashSet<string> Members = new();
    public static Model Load(string file)
    {
        var m = new Model(); using var pe = new PEReader(File.OpenRead(file)); var md = pe.GetMetadataReader(); var p = new SigProvider(md);
        string Name(TypeDefinitionHandle h)
        {
            var td = md.GetTypeDefinition(h); var n = md.GetString(td.Name);
            if (td.IsNested) return Name(td.GetDeclaringType()) + "/" + n;
            var ns = md.GetString(td.Namespace); return ns.Length == 0 ? n : ns + "." + n;
        }
        foreach (var h in md.TypeDefinitions)
        {
            var t = Name(h); m.Types.Add(t); var td = md.GetTypeDefinition(h);
            foreach (var mh in td.GetMethods()) { var d = md.GetMethodDefinition(mh); m.Members.Add(t + "::" + md.GetString(d.Name) + FormatMethod(d.DecodeSignature(p, null))); }
            foreach (var fh in td.GetFields()) { var d = md.GetFieldDefinition(fh); m.Members.Add(t + "::" + md.GetString(d.Name) + ":" + d.DecodeSignature(p, null)); }
        }
        foreach (var eh in md.ExportedTypes)
        {
            var et = md.GetExportedType(eh); var ns = md.GetString(et.Namespace); var n = md.GetString(et.Name);
            m.Forwarded.Add(ns.Length == 0 ? n : ns + "." + n);
        }
        return m;
    }
    static string FormatMethod(MethodSignature<string> s) => $"`{s.GenericParameterCount}({string.Join(",", s.ParameterTypes)}):{s.ReturnType}";
}

sealed class SigProvider(MetadataReader md) : ISignatureTypeProvider<string, object?>
{
    public string GetArrayType(string e, ArrayShape s) => e + "[" + new string(',', s.Rank - 1) + "]";
    public string GetByReferenceType(string e) => e + "&";
    public string GetFunctionPointerType(MethodSignature<string> s) => "fnptr";
    public string GetGenericInstantiation(string g, ImmutableArray<string> a) => g + "<" + string.Join(",", a) + ">";
    public string GetGenericMethodParameter(object? c, int i) => "!!" + i;
    public string GetGenericTypeParameter(object? c, int i) => "!" + i;
    public string GetModifiedType(string m, string u, bool r) => u + (r ? " modreq(" : " modopt(") + m + ")";
    public string GetPinnedType(string e) => e + " pinned";
    public string GetPointerType(string e) => e + "*";
    public string GetPrimitiveType(PrimitiveTypeCode c) => c.ToString();
    public string GetSZArrayType(string e) => e + "[]";
    public string GetTypeFromDefinition(MetadataReader r, TypeDefinitionHandle h, byte k)
    {
        var td = r.GetTypeDefinition(h); var n = r.GetString(td.Name);
        if (td.IsNested) return GetTypeFromDefinition(r, td.GetDeclaringType(), k) + "/" + n;
        var ns = r.GetString(td.Namespace); return ns.Length == 0 ? n : ns + "." + n;
    }
    public string GetTypeFromReference(MetadataReader r, TypeReferenceHandle h, byte k)
    {
        var tr = r.GetTypeReference(h); var n = r.GetString(tr.Name);
        if (tr.ResolutionScope.Kind == HandleKind.TypeReference) return GetTypeFromReference(r, (TypeReferenceHandle)tr.ResolutionScope, k) + "/" + n;
        var ns = r.GetString(tr.Namespace); return ns.Length == 0 ? n : ns + "." + n;
    }
    public string GetTypeFromSpecification(MetadataReader r, object? c, TypeSpecificationHandle h, byte k) => r.GetTypeSpecification(h).DecodeSignature(this, c);
}
