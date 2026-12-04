using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Lib
{
    /// <summary>PatternEngine (A6, part 1): secret detection + masking. Output only ever contains masks.
    /// Parity contract (Node/Python/.NET use the same regex sources): ASCII-only explicit classes (no \b, \s, \w, \d),
    /// lookbehind guards so a token run can only start a match at its first character, and unbounded runs only where
    /// the runs of two different start positions cannot overlap. Every scan is linear, input is capped at
    /// MaxInputChars and each match still carries a timeout.</summary>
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

        // CultureInvariant (not ECMAScript): IgnoreCase must not depend on the thread culture (tr-TR 'I' != 'i').
        private static Regex R(string p) => new Regex(p, RegexOptions.CultureInvariant, Timeout);

        /// <summary>ASCII-only case-insensitive literal ("[aA][pP][iI]"): the same semantics as JS /i and Python
        /// re.I|re.A, without .NET's Unicode case equivalences (e.g. KELVIN SIGN matching 'k').</summary>
        internal static string Ci(string literal)
        {
            var sb = new StringBuilder(literal.Length * 4);
            foreach (var ch in literal)
            {
                if (ch >= 'a' && ch <= 'z') sb.Append('[').Append(ch).Append(char.ToUpperInvariant(ch)).Append(']');
                else sb.Append(ch);
            }
            return sb.ToString();
        }

        private static readonly Regex NotLetter = R(@"[^A-Za-z]");

        // Order = priority for equal starts. Overlapping detections are merged into one mask (never partially kept).
        private static readonly Pat[] Patterns =
        {
            new Pat { Type = "PRIVATE_KEY", Re = R(@"-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----[^-]*(?:-{1,4}[^-]+)*-----END [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----") },
            // Unterminated block (truncated log line, cut trace): mask the header and the PEM-looking body.
            new Pat { Type = "PRIVATE_KEY", Re = R(@"-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----[A-Za-z0-9+/=:, \t\r\n\\]*(?:-{1,4}[A-Za-z0-9+/=:, \t\r\n\\]+)*") },
            new Pat { Type = "AWS_ACCESS_KEY", Re = R(@"(?<![A-Za-z0-9_])(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9_])") },
            new Pat { Type = "GITHUB_TOKEN", Re = R(@"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})") },
            new Pat { Type = "SLACK_TOKEN", Re = R(@"(?<![A-Za-z0-9_-])xox[abeprs]-[A-Za-z0-9-]{10,}") },
            new Pat { Type = "GOOGLE_API_KEY", Re = R(@"(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]{35,}") },
            new Pat { Type = "API_KEY", Re = R(@"(?<![A-Za-z0-9_-])(?:sk-[A-Za-z0-9_-]{20,}|[sr]k_(?:live|test)_[A-Za-z0-9]{16,})") },
            new Pat { Type = "JWT", Re = R(@"(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*") },
            new Pat { Type = "BEARER_TOKEN", Re = R(@"(?<![A-Za-z0-9_])[Bb]earer[ \t]{1,10}([A-Za-z0-9._~+/-]{20,}=*)"), ValueOnly = true },
            new Pat { Type = "BASIC_AUTH", Re = R(@"(?<![A-Za-z0-9_])[Aa]uthorization[""']?[ \t]{0,5}[:=][ \t]{0,5}[""']?[Bb]asic[ \t]{1,10}([A-Za-z0-9+/]{4,}={0,2})"), ValueOnly = true },
            // scheme://user:password@host - the password is everything up to the last '@' of the authority.
            new Pat { Type = "URL_PASSWORD", Re = R(@"://[^ \t\r\n:/?#""'<>]*:(?![<${*\[%])([^ \t\r\n/?#""'<>]+)(?=@)"), ValueOnly = true },
            new Pat
            {
                // Key may end a longer identifier (DB_PASSWORD, client_secret, "apiKey", SECRET_KEY_BASE) and be quoted (JSON).
                // Placeholders/references ($X, ${X}, <x>, ***, [REDACTED_..], %X%) are skipped inside the regex.
                Type = "CREDENTIAL_ASSIGNMENT",
                Re = R("(?:" + Ci("passw(?:or)?d|passphrase|pwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|token|credentials?") + ")"
                    + "(?:[_.-]?(?:" + Ci("key|value|base|hash|id|v?[0-9]{1,3}") + ")){0,2}"
                    + @"[""']?[ \t]{0,5}[:=][ \t]{0,5}(?:""(?![<${*\[%])([^""\r\n]{6,})|'(?![<${*\[%])([^'\r\n]{6,})|(?![<${*\[%])([^ \t\r\n""']{8,}))"),
                ValueOnly = true,
                // Plain words are not credentials: require a digit, symbol or space.
                Validate = v => NotLetter.IsMatch(v),
            },
        };

        internal static (string Text, List<(string Type, int Count)> Findings) RedactSecrets(string text, Func<string, string, string>? mask = null)
        {
            if (text.Length > MaxInputChars) throw new ArgumentException("input too large");
            var spans = new List<(int S, int E, int Prio, string Type)>();
            for (var prio = 0; prio < Patterns.Length; prio++)
            {
                var p = Patterns[prio];
                var at = 0;
                while (at <= text.Length)
                {
                    var m = p.Re.Match(text, at);
                    if (!m.Success) break;
                    var s = m.Index;
                    var e = m.Index + m.Length;
                    if (m.Length == 0) { at = e + 1; continue; }
                    at = e;
                    if (p.ValueOnly)
                    {
                        var value = "";
                        for (var g = 1; g < m.Groups.Count; g++)
                            if (m.Groups[g].Success) { value = m.Groups[g].Value; break; }
                        if (p.Validate != null && !p.Validate(value))
                        {
                            // Rejected: rescan from the next start so a rejected value never hides a later secret.
                            at = m.Index + 1;
                            continue;
                        }
                        s = e - value.Length;
                    }
                    spans.Add((s, e, prio, p.Type));
                }
            }
            var ordered = spans.OrderBy(x => x.S).ThenByDescending(x => x.E).ThenBy(x => x.Prio).ToList();
            var sb = new StringBuilder();
            var pos = 0;
            var counts = new SortedDictionary<string, int>(StringComparer.Ordinal);
            for (var i = 0; i < ordered.Count;)
            {
                var first = ordered[i];
                var end = first.E;
                for (i++; i < ordered.Count && ordered[i].S < end; i++) end = Math.Max(end, ordered[i].E);
                sb.Append(text, pos, first.S - pos);
                if (mask != null) sb.Append(mask(first.Type, text.Substring(first.S, end - first.S)));
                else sb.Append("[REDACTED_").Append(first.Type).Append(']');
                pos = end;
                counts[first.Type] = counts.TryGetValue(first.Type, out var n) ? n + 1 : 1;
            }
            sb.Append(text, pos, text.Length - pos);
            return (sb.ToString(), counts.Select(kv => (kv.Key, kv.Value)).ToList());
        }

        private static bool IsAsciiSpace(char c) => c == ' ' || (c >= '\t' && c <= '\r');

        /// <summary>Redacts a string of any length. Past MaxInputChars it truncates, never keeping a token cut in half.</summary>
        internal static string RedactTruncating(string s)
        {
            if (s.Length <= MaxInputChars) return RedactSecrets(s).Text;
            var cut = MaxInputChars;
            // A secret split by the cut no longer matches its pattern: drop the partial run instead of leaking it.
            if (!IsAsciiSpace(s[cut])) while (cut > 0 && !IsAsciiSpace(s[cut - 1])) cut--;
            return RedactSecrets(s.Substring(0, cut)).Text + "[TRUNCATED]";
        }
    }
}
