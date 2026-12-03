using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace WarlockCode.WarToolsAI.Lib
{
    internal static class JsonInput
    {
        internal static string GetString(Dictionary<string, JsonElement> input, string key, string fallback = "")
        {
            if (input.TryGetValue(key, out var val) && val.ValueKind == JsonValueKind.String)
                return val.GetString() ?? fallback;
            return fallback;
        }

        internal static double? GetDouble(Dictionary<string, JsonElement> input, string key)
        {
            if (input.TryGetValue(key, out var val) && val.ValueKind == JsonValueKind.Number && val.TryGetDouble(out var d))
                return d;
            return null;
        }

        internal static bool GetBool(Dictionary<string, JsonElement> input, string key, bool fallback = false)
        {
            if (input.TryGetValue(key, out var val))
            {
                if (val.ValueKind == JsonValueKind.True) return true;
                if (val.ValueKind == JsonValueKind.False) return false;
            }
            return fallback;
        }

        internal static object? ElementToObject(JsonElement el)
        {
            switch (el.ValueKind)
            {
                case JsonValueKind.Null:
                case JsonValueKind.Undefined:
                    return null;
                case JsonValueKind.True:
                    return true;
                case JsonValueKind.False:
                    return false;
                case JsonValueKind.Number:
                    if (el.TryGetInt64(out var l)) return l;
                    return el.GetDouble();
                case JsonValueKind.String:
                    return el.GetString();
                case JsonValueKind.Array:
                    return el.EnumerateArray().Select(ElementToObject).ToList();
                case JsonValueKind.Object:
                    var d = new Dictionary<string, object?>(StringComparer.Ordinal);
                    foreach (var p in el.EnumerateObject()) d[p.Name] = ElementToObject(p.Value);
                    return d;
                default:
                    return el.ToString();
            }
        }
    }
}
