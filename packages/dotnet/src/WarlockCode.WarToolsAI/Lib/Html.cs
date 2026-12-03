using System.Text.RegularExpressions;

namespace WarlockCode.WarToolsAI.Lib
{
    internal static class HtmlKit
    {
        internal static string StripHtml(string html)
        {
            var s = Regex.Replace(html, @"<script[\s\S]*?</script>", " ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<style[\s\S]*?</style>", " ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<nav[\s\S]*?</nav>", " ", RegexOptions.IgnoreCase);
            s = Regex.Replace(s, @"<[^>]+>", " ");
            return Regex.Replace(s, @"\s+", " ").Trim();
        }
    }
}
