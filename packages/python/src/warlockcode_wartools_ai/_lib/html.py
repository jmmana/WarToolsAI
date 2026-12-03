from __future__ import annotations

import html as html_lib
import re
from typing import Tuple


def strip_html(raw_html: str) -> str:
    s = re.sub(r"<script[\s\S]*?</script>", " ", raw_html, flags=re.IGNORECASE)
    s = re.sub(r"<style[\s\S]*?</style>", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"<nav[\s\S]*?</nav>", " ", s, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def html_to_markdown(raw_html: str, include_links: bool = True) -> Tuple[str, str]:
    title_match = re.search(r"<title[^>]*>([\s\S]*?)</title>", raw_html, flags=re.IGNORECASE)
    title = strip_html(title_match.group(1)) if title_match else "Untitled"
    clean = re.sub(r"<script[\s\S]*?</script>", "", raw_html, flags=re.IGNORECASE)
    clean = re.sub(r"<style[\s\S]*?</style>", "", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<nav[\s\S]*?</nav>", "", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<h1[^>]*>([\s\S]*?)</h1>", r"\n# \1\n", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<h2[^>]*>([\s\S]*?)</h2>", r"\n## \1\n", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<h3[^>]*>([\s\S]*?)</h3>", r"\n### \1\n", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<li[^>]*>([\s\S]*?)</li>", r"\n- \1", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<p[^>]*>([\s\S]*?)</p>", r"\n\1\n", clean, flags=re.IGNORECASE)
    if include_links:
        clean = re.sub(r'<a[^>]*href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>', r"[\2](\1)", clean, flags=re.IGNORECASE)
    clean = re.sub(r"<[^>]+>", "", clean)
    clean = html_lib.unescape(clean)
    clean = re.sub(r"\n{3,}", "\n\n", clean).strip()
    return title, clean
