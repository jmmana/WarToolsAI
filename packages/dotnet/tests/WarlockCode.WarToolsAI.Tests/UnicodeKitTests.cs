using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using WarlockCode.WarToolsAI;
using WarlockCode.WarToolsAI.Lib;
using Xunit;

namespace WarlockCode.WarToolsAI.Tests
{
    public sealed class UnicodeKitTests
    {
        private static string SpecPath(string rel)
        {
            var d = new DirectoryInfo(AppContext.BaseDirectory);
            while (d != null)
            {
                var p = Path.Combine(d.FullName, "spec", rel);
                if (File.Exists(p)) return p;
                d = d.Parent;
            }
            throw new FileNotFoundException(rel);
        }

        [Fact]
        public void Shared_vectors()
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(SpecPath(Path.Combine("unit", "unicode-kit.json")), Encoding.UTF8));
            foreach (var c in doc.RootElement.GetProperty("cases").EnumerateArray())
            {
                var fn = c.GetProperty("fn").GetString()!;
                var a = c.GetProperty("input");
                var exp = c.GetProperty("expected");
                object expected;
                object actual;
                switch (fn)
                {
                    case "foldCase":
                        expected = exp.GetString()!;
                        actual = UnicodeKit.FoldCase(a[0].GetString()!);
                        break;
                    case "cpLength":
                        expected = exp.GetInt32();
                        actual = UnicodeKit.CpLength(a[0].GetString()!);
                        break;
                    case "cpSlice":
                        expected = exp.GetString()!;
                        actual = UnicodeKit.CpSlice(a[0].GetString()!, a[1].GetInt32(), a[2].ValueKind == JsonValueKind.Null ? (int?)null : a[2].GetInt32());
                        break;
                    case "compareCodePoints":
                        expected = exp.GetInt32();
                        actual = UnicodeKit.CompareCodePoints(a[0].GetString()!, a[1].GetString()!);
                        break;
                    case "charClass":
                        expected = exp.GetString()!;
                        actual = UnicodeKit.CharClass(a[0].GetInt32());
                        break;
                    case "round4":
                        expected = exp.GetDouble();
                        actual = NumKit.Round4(a[0].GetDouble());
                        break;
                    case "jaccard":
                        expected = exp.GetDouble();
                        actual = NumKit.Jaccard(a[0].EnumerateArray().Select(x => x.GetString()!), a[1].EnumerateArray().Select(x => x.GetString()!));
                        break;
                    case "stableSort":
                        expected = string.Join(",", exp.EnumerateArray().Select(x => x.GetString()));
                        var sorted = NumKit.StableSort(a[0].EnumerateArray().ToList(), (x, y) => x.GetProperty("k").GetInt32().CompareTo(y.GetProperty("k").GetInt32()));
                        actual = string.Join(",", sorted.Select(x => x.GetProperty("id").GetString()));
                        break;
                    default:
                        throw new InvalidOperationException("Unknown vector fn: " + fn);
                }
                Assert.True(Equals(expected, actual), $"{fn} {a.GetRawText()}: expected {expected} got {actual}");
            }
        }

        [Fact]
        public void Native_offsets_utf16()
        {
            var s = "a\uD83D\uDE00b";
            Assert.Equal(2, UnicodeKit.NativeToCp(s, 3));
            Assert.Equal(3, UnicodeKit.CpToNative(s, 2));
            Assert.Equal(new[] { 97, 0x1F600, 98 }, UnicodeKit.CodePoints(s));
        }

        [Fact]
        public void Round4_rejects_non_finite()
        {
            Assert.Throws<ArgumentException>(() => NumKit.Round4(double.NaN));
            Assert.Throws<ArgumentException>(() => NumKit.Round4(double.PositiveInfinity));
        }

        [Fact]
        public void Generated_example_matches_spec()
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(SpecPath(Path.Combine("data", "example.json")), Encoding.UTF8));
            var gen = SharedData.Example;
            foreach (var p in doc.RootElement.EnumerateObject())
                Assert.Equal(p.Value.GetString(), gen.GetProperty(p.Name).GetString());
            Assert.Equal("\uD83D\uDE00", gen.GetProperty("emoji").GetString());
        }
    }
}
