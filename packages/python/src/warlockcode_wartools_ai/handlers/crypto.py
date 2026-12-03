from __future__ import annotations

import base64
import hashlib
import os
import time
import uuid
from typing import Any, Dict, List

from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def crypto_hash(ctx: ToolContext) -> Any:
    inp = ctx.input
    algo = str(inp.get("algorithm") or "sha256").lower()
    if algo not in {"sha256", "sha384", "sha512"}:
        raise ToolExecutionError("INVALID_INPUT", "algorithm must be sha256, sha384, or sha512.")
    enc = "base64" if inp.get("encoding") == "base64" else "utf8"
    raw_content = str(inp.get("content") or "")
    data_bytes = base64.b64decode(raw_content) if enc == "base64" else raw_content.encode("utf-8")
    digest = hashlib.new(algo, data_bytes).digest()
    return {"algorithm": algo, "hex": digest.hex(), "base64": base64.b64encode(digest).decode("ascii")}


def crypto_uuid(ctx: ToolContext) -> Any:
    inp = ctx.input
    version = inp.get("version")
    if version is None:
        version = "v4"
    if not isinstance(version, str) or version not in ("v4", "v7", "ulid"):
        raise ToolExecutionError("INVALID_INPUT", "version must be v4, v7, or ulid.")
    count = max(1, min(int(inp.get("count") or 1), 50))
    ids: List[str] = []
    for _ in range(count):
        if version == "v7":
            ts_ms = int(time.time() * 1000)
            rand = bytearray(os.urandom(16))
            rand[0:6] = ts_ms.to_bytes(6, "big")
            rand[6] = (rand[6] & 0x0F) | 0x70
            rand[8] = (rand[8] & 0x3F) | 0x80
            h = rand.hex()
            ids.append(f"{h[0:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:32]}")
        elif version == "ulid":
            alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
            t = int(time.time() * 1000)
            tp = ""
            for _ in range(10):
                tp = alphabet[t % 32] + tp
                t //= 32
            rp = "".join(alphabet[b % 32] for b in os.urandom(16))
            ids.append(tp + rp)
        else:
            ids.append(str(uuid.uuid4()))
    return {"ids": ids}


HANDLERS: Dict[str, Handler] = {
    "crypto.hash": crypto_hash,
    "crypto.uuid": crypto_uuid,
}
