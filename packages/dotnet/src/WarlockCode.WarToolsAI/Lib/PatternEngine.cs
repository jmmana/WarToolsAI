using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Lib
{
    /// <summary>PatternEngine (A6, part 1): secret detection + masking. Output only ever contains masks.
    /// Regexes are linear (bounded quantifiers) and carry a match timeout; input is capped at MaxInputChars.</summary>
    internal static class PatternEngine
    {
        internal const int MaxInputChars = 200_000;
        private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(2);

        private sealed class Pat
        {
            public string Type = "";
            public Regex Re = null!;
            public bool ValueOnly;
            public Func<string, bool>? Validate;
        }

        private static Regex R(string p, bool ignoreCase = false) =>
            new Regex(p, RegexOptions.ECMAScript | (ignoreCase ? RegexOptions.IgnoreCase : RegexOptions.None), Timeout);

        private static readonly Regex Placeholder = R(@"^[<${*\[%]");
        private static readonly Regex DigitOrSymbol = R(@"[0-9]|[^A-Za-z0-9]");

        private static readonly Pat[] Patterns =
        {
            new Pat { Type = "PRIVATE_KEY", Re = R(@"-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{0,8000}?-----END [A-Z ]{0,30}PRIVATE KEY-----") },
            new Pat { Type = "AWS_ACCESS_KEY", Re = R(@"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b") },
            new Pat { Type = "GITHUB_TOKEN", Re = R(@"\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})") },
            new Pat { Type = "SLACK_TOKEN", Re = R(@"\bxox[abprs]-[A-Za-z0-9-]{10,200}") },
            new Pat { Type = "API_KEY", Re = R(@"\bsk-(?:ant-)?[A-Za-z0-9_-]{20,200}") },
            new Pat { Type = "JWT", Re = R(@"\beyJ[A-Za-z0-9_-]{5,2000}\.[A-Za-z0-9_-]{5,2000}\.[A-Za-z0-9_-]{5,2000}") },
            new Pat { Type = "BEARER_TOKEN", Re = R(@"\bBearer[ \t]+([A-Za-z0-9._~+/-]{20,500}=*)"), ValueOnly = true },
            new Pat
            {
                Type = "CREDENTIAL_ASSIGNMENT",
                Re = R(@"\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|token)\b[ \t]{0,5}[:=][ \t]{0,5}[""']?([^\s""']{8,200})", true),
                ValueOnly = true,
                Validate = v => !Placeholder.IsMatch(v) && DigitOrSymbol.IsMatch(v),
            },
        };

        internal static (string Text, List<(string Type, int Count)> Findings) RedactSecrets(string text)
        {
            if (text.Length > MaxInputChars) throw new ArgumentException("input too large");
            var spans = new List<(int S, int E, int Prio, string Type)>();
            for (var prio = 0; prio < Patterns.Length; prio++)
            {
                var p = Patterns[prio];
                foreach (Match m in p.Re.Matches(text))
                {
                    if (m.Length == 0) continue;
                    var s = m.Index;
                    var e = m.Index + m.Length;
                    if (p.ValueOnly)
                    {
                        var value = m.Groups[1].Value;
                        if (p.Validate != null && !p.Validate(value)) continue;
                        s = e - value.Length;
                    }
                    spans.Add((s, e, prio, p.Type));
                }
            }
            var ordered = spans.OrderBy(x => x.S).ThenByDescending(x => x.E).ThenBy(x => x.Prio).ToList();
            var sb = new StringBuilder();
            var pos = 0;
            var counts = new SortedDictionary<string, int>(StringComparer.Ordinal);
            foreach (var sp in ordered)
            {
                if (sp.S < pos) continue;
                sb.Append(text, pos, sp.S - pos).Append("[REDACTED_").Append(sp.Type).Append(']');
                pos = sp.E;
                counts[sp.Type] = counts.TryGetValue(sp.Type, out var n) ? n + 1 : 1;
            }
            sb.Append(text, pos, text.Length - pos);
            return (sb.ToString(), counts.Select(kv => (kv.Key, kv.Value)).ToList());
        }
    }
}
