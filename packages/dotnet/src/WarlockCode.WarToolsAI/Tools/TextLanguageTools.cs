using System;
using System.Collections.Generic;
using System.Text.Json;
using WarlockCode.WarToolsAI.Lib;

namespace WarlockCode.WarToolsAI.Tools
{
    internal static class TextLanguageTools
    {
        private const int MaxChars = 200000;

        private static readonly string[] Langs = { "en", "es", "pt", "fr", "de", "it" };

        private static readonly Dictionary<string, HashSet<string>> StopSets = new Dictionary<string, HashSet<string>>
        {
            ["en"] = Words("the and of to is are was with that this for you it have be at from hello thanks"),
            ["es"] = Words("el los las y en es su al pero muy esta son hola gracias no"),
            ["pt"] = Words("o os as em um uma com nao mais sao voce ele ela obrigado ola do da dos das"),
            ["fr"] = Words("le les une des et est dans pour pas qui vous nous avec sur bonjour merci"),
            ["de"] = Words("der die das und ist nicht ein eine mit von zu den dem auf ich sie wir hallo danke"),
            ["it"] = Words("il gli di che non per sono ma questo ciao grazie del della"),
        };

        private static readonly string[] MarkerLangs = { "es", "pt", "de", "fr", "it" };
        private static readonly Dictionary<string, string> Markers = new Dictionary<string, string>
        {
            ["es"] = "ñ¿¡",
            ["pt"] = "ãõ",
            ["de"] = "ßäöü",
            ["fr"] = "êëîôûœ",
            ["it"] = "ìòù",
        };

        private static readonly HashSet<string> UrgencyHigh = Words(
            "urgent urgente urgence urgencia urgentemente emergency emergencia asap immediately inmediatamente immediatement sofort dringend subito critical critico critique kritisch");
        private static readonly HashSet<string> UrgencyMedium = Words(
            "important importante wichtig soon pronto bientot presto bald priority prioridad prioridade");

        private static HashSet<string> Words(string s) => new HashSet<string>(s.Split(' '), StringComparer.Ordinal);

        public static void Register(Dictionary<string, ToolHandler> map)
        {
            map["text.detect_language"] = ToolRegistry.Sync(Detect);
        }

        private static object Detect(ToolContext ctx)
        {
            if (!ctx.Input.TryGetValue("text", out var t) || t.ValueKind != JsonValueKind.String
                || string.IsNullOrWhiteSpace(t.GetString()) || t.GetString()!.Length > MaxChars)
                throw new ToolExecutionException("INVALID_INPUT", "text must be a non-empty string (max " + MaxChars + " chars).");
            var text = t.GetString()!;
            var tokens = TextKit.Tokenize(text);
            var scores = new Dictionary<string, int>();
            foreach (var l in Langs)
            {
                var s = 0;
                foreach (var tok in tokens) if (StopSets[l].Contains(tok)) s++;
                scores[l] = s;
            }
            var lower = text.ToLowerInvariant();
            foreach (var ch in lower)
                foreach (var l in MarkerLangs)
                    if (Markers[l].IndexOf(ch) >= 0) scores[l] += 2;
            var best = "und";
            var bestScore = 0;
            var total = 0;
            foreach (var l in Langs)
            {
                total += scores[l];
                if (scores[l] > bestScore) { bestScore = scores[l]; best = l; }
            }
            double confidence = bestScore == 0 ? 0 : TextKit.Round4((double)(bestScore * Math.Min(bestScore, 3)) / (total * 3));
            var urgency = "low";
            var bangs = 0;
            foreach (var ch in text) if (ch == '!') bangs++;
            var high = false;
            var medium = false;
            foreach (var tok in tokens)
            {
                if (UrgencyHigh.Contains(tok)) high = true;
                if (UrgencyMedium.Contains(tok)) medium = true;
            }
            if (high) urgency = "high";
            else if (bangs >= 3 || medium) urgency = "medium";
            var res = new Dictionary<string, object?>();
            res["language"] = best;
            res["confidence"] = confidence;
            res["urgency"] = urgency;
            return res;
        }
    }
}
