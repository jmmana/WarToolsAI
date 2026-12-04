from __future__ import annotations

import ipaddress
import socket
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

from ..models import SecurityConfig
from .errors import ToolExecutionError


def is_private_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return bool(ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_unspecified or ip.is_reserved)


def domain_matches(hostname: str, patterns: List[str]) -> bool:
    host = hostname.lower()
    for pat in patterns:
        clean = pat.strip().lower()
        if not clean:
            continue
        if clean == "*":
            return True
        if host == clean or host.endswith(f".{clean}"):
            return True
    return False


class _RedirectStop(Exception):
    def __init__(self, location: str) -> None:
        self.location = location


class _NoAutoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        raise _RedirectStop(headers.get("Location") or newurl)


def safe_fetch_text(
    raw_url: str,
    security: SecurityConfig,
    headers: Optional[Dict[str, Any]] = None,
    override_timeout_ms: Optional[float] = None,
) -> Dict[str, Any]:
    try:
        parsed = urllib.parse.urlparse(raw_url)
    except Exception:
        raise ToolExecutionError("INVALID_INPUT", "Provided URL is not valid.")

    if not parsed.scheme or not parsed.netloc:
        raise ToolExecutionError("INVALID_INPUT", "Provided URL is not valid.")

    timeout_ms = min(float(override_timeout_ms or security.timeout_ms or 10000), 15000.0)
    timeout_sec = max(0.01, timeout_ms / 1000.0)
    current_url = raw_url
    opener = urllib.request.build_opener(_NoAutoRedirectHandler())

    for _ in range(4):
        p = urllib.parse.urlparse(current_url)
        if p.scheme not in ("http", "https"):
            raise ToolExecutionError("UNSUPPORTED_PROTOCOL", "Only http and https URLs are permitted.")

        host = (p.hostname or "").lower()
        if security.http_block_domains and domain_matches(host, security.http_block_domains):
            raise ToolExecutionError("DOMAIN_NOT_ALLOWED", f'Domain "{host}" is explicitly blocklisted.')
        if not domain_matches(host, security.http_allow_domains):
            raise ToolExecutionError("DOMAIN_NOT_ALLOWED", f'Domain "{host}" is not in security.httpAllowDomains.')

        allow_test_loopback = bool(security.allow_private_test_loopback)
        is_literal_ip = False
        try:
            ipaddress.ip_address(host)
            is_literal_ip = True
        except ValueError:
            is_literal_ip = False

        if is_literal_ip:
            if is_private_ip(host) and not (allow_test_loopback and host in ("127.0.0.1", "::1")):
                raise ToolExecutionError("PRIVATE_NETWORK_BLOCKED", "Private or loopback IP targets are blocked.")
        else:
            try:
                infos = socket.getaddrinfo(host, None)
                ips = {info[4][0] for info in infos if info[4]}
            except socket.gaierror:
                raise ToolExecutionError("DNS_RESOLUTION_FAILED", f'Could not resolve hostname "{host}".')
            if not ips:
                raise ToolExecutionError("DNS_RESOLUTION_FAILED", f'Could not resolve hostname "{host}".')
            if any(is_private_ip(ip) for ip in ips):
                raise ToolExecutionError("PRIVATE_NETWORK_BLOCKED", "Target resolved to a private or loopback IP.")

        req_headers = {"User-Agent": "WarToolsAI/0.1"}
        if isinstance(headers, dict):
            for k, v in headers.items():
                req_headers[str(k)] = str(v)

        req = urllib.request.Request(current_url, headers=req_headers, method="GET")
        try:
            with opener.open(req, timeout=timeout_sec) as resp:
                max_bytes = max(security.max_output_chars * 4, 64000)
                raw_bytes = resp.read(max_bytes + 1)[:max_bytes]
                content_type = resp.headers.get("Content-Type") or "text/plain"
                return {
                    "statusCode": int(resp.status),
                    "contentType": content_type,
                    "body": raw_bytes.decode("utf-8", errors="replace"),
                    "finalUrl": current_url,
                }
        except _RedirectStop as redir:
            if not redir.location:
                raise ToolExecutionError("REDIRECT_ERROR", "Redirect response missing Location header.")
            current_url = urllib.parse.urljoin(current_url, redir.location)
            continue
        except urllib.error.HTTPError as err:
            if err.code == 429:
                raise ToolExecutionError("RATE_LIMITED", "Remote server answered 429 Too Many Requests.", True, True)
            if err.code in (502, 503, 504):
                raise ToolExecutionError("UPSTREAM_UNAVAILABLE", f"Remote server answered {err.code}.", True, True)
            raise ToolExecutionError("HTTP_REQUEST_FAILED", str(err.reason))
        except urllib.error.URLError as err:
            if isinstance(err.reason, (socket.timeout, TimeoutError)) or "timed out" in str(err.reason).lower():
                raise ToolExecutionError("TIMEOUT", f"HTTP request exceeded {int(timeout_ms)}ms timeout.", True, True)
            raise ToolExecutionError("HTTP_REQUEST_FAILED", str(err.reason), True, True)
        except (socket.timeout, TimeoutError):
            raise ToolExecutionError("TIMEOUT", f"HTTP request exceeded {int(timeout_ms)}ms timeout.", True, True)
        except ToolExecutionError:
            raise
        except Exception as exc:
            if "timed out" in str(exc).lower():
                raise ToolExecutionError("TIMEOUT", f"HTTP request exceeded {int(timeout_ms)}ms timeout.", True, True)
            raise ToolExecutionError("HTTP_REQUEST_FAILED", str(exc), True, True)

    raise ToolExecutionError("TOO_MANY_REDIRECTS", "Exceeded maximum allowed redirects.")
