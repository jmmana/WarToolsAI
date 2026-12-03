from __future__ import annotations

import json
import re
import urllib.parse
from typing import Any, Dict, List, Optional

from .._lib.errors import ToolExecutionError
from .._lib.html import html_to_markdown, strip_html
from .._lib.net import safe_fetch_text
from .context import Handler, ToolContext


def web_fetch_markdown(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    max_chars = min(int(inp.get("maxChars") or security.max_output_chars or 16000), 32000)
    include_links = inp.get("includeLinks") is not False
    res = safe_fetch_text(str(inp.get("url") or ""), security)
    title, md = html_to_markdown(res["body"], include_links)
    truncated = len(md) > max_chars
    out = md[:max_chars] if truncated else md
    return {"url": res["finalUrl"], "title": title, "markdown": out, "truncated": truncated, "charCount": len(out)}


def web_fetch_json(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    res = safe_fetch_text(str(inp.get("url") or ""), security, inp.get("headers"), inp.get("timeoutMs"))
    try:
        parsed = json.loads(res["body"])
    except Exception:
        raise ToolExecutionError("INVALID_JSON_RESPONSE", "Remote endpoint did not return valid JSON.")
    return {"statusCode": res["statusCode"], "data": parsed, "contentType": res["contentType"]}


def web_extract_links(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    same_domain_only = bool(inp.get("sameDomainOnly"))
    filter_pattern = str(inp.get("filterPattern") or "")
    res = safe_fetch_text(str(inp.get("url") or ""), security)
    base_host = urllib.parse.urlparse(res["finalUrl"]).hostname or ""
    links: List[Dict[str, str]] = []
    for match in re.finditer(r'<a[^>]*href=["\']([^"\'#][^"\']*)["\'][^>]*>([\s\S]*?)</a>', res["body"], re.IGNORECASE):
        if len(links) >= 100:
            break
        resolved = urllib.parse.urljoin(res["finalUrl"], match.group(1))
        r_host = urllib.parse.urlparse(resolved).hostname or ""
        if same_domain_only and r_host != base_host:
            continue
        text = strip_html(match.group(2))
        if filter_pattern and filter_pattern not in resolved and filter_pattern not in text:
            continue
        links.append({"text": text or resolved, "href": resolved})
    return {"baseUrl": res["finalUrl"], "links": links, "count": len(links)}


def web_extract_metadata(ctx: ToolContext) -> Any:
    inp, security = ctx.input, ctx.security
    res = safe_fetch_text(str(inp.get("url") or ""), security)
    body = res["body"]

    def get_meta(attr: str) -> Optional[str]:
        m = re.search(rf'<meta[^>]+(?:name|property)=["\']{re.escape(attr)}["\'][^>]+content=["\']([^"\']*)["\']', body, re.IGNORECASE)
        return m.group(1) if m else None

    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", body, re.IGNORECASE)
    lang_m = re.search(r'<html[^>]+lang=["\']([^"\']+)["\']', body, re.IGNORECASE)
    return {
        "title": strip_html(title_m.group(1)) if title_m else "",
        "description": get_meta("description") or get_meta("og:description") or "",
        "author": get_meta("author"),
        "publishedAt": get_meta("article:published_time"),
        "language": lang_m.group(1) if lang_m else None,
    }


HANDLERS: Dict[str, Handler] = {
    "web.fetch_markdown": web_fetch_markdown,
    "web.fetch_json": web_fetch_json,
    "web.extract_links": web_extract_links,
    "web.extract_metadata": web_extract_metadata,
}
