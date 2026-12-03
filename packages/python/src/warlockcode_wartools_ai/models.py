from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

try:
    from pydantic import BaseModel, ConfigDict, Field

    class _BaseSchema(BaseModel):
        model_config = ConfigDict(populate_by_name=True, extra="allow")

    class SecurityConfig(_BaseSchema):
        fs_root: str = Field(default="./workspace", alias="fsRoot")
        http_allow_domains: List[str] = Field(default_factory=list, alias="httpAllowDomains")
        http_block_domains: List[str] = Field(default_factory=list, alias="httpBlockDomains")
        allow_private_test_loopback: bool = Field(default=False, alias="allowPrivateTestLoopback")
        max_output_chars: int = Field(default=16000, alias="maxOutputChars")
        timeout_ms: int = Field(default=10000, alias="timeoutMs")

    class WarToolError(_BaseSchema):
        code: str
        message: str
        recoverable: bool = True

    class WarToolMeta(_BaseSchema):
        duration_ms: int = Field(default=1, alias="durationMs")
        approval_id: Optional[str] = Field(default=None, alias="approvalId")
        approval_expires_at: Optional[str] = Field(default=None, alias="approvalExpiresAt")
        truncated: bool = False

    class WarToolEnvelope(_BaseSchema):
        def model_dump(self, *args: Any, **kwargs: Any) -> Dict[str, Any]:  # type: ignore[override]
            d = super().model_dump(*args, **kwargs)
            meta = d.get("meta")
            if isinstance(meta, dict):
                for k in ("approvalId", "approvalExpiresAt", "approval_id", "approval_expires_at"):
                    if k in meta and meta[k] is None:
                        del meta[k]
            return d

        ok: bool
        tool: str
        data: Optional[Any] = None
        error: Optional[WarToolError] = None
        meta: WarToolMeta

except ImportError:
    @dataclass
    class SecurityConfig:  # type: ignore[no-redef]
        fs_root: str = "./workspace"
        http_allow_domains: List[str] = field(default_factory=list)
        http_block_domains: List[str] = field(default_factory=list)
        allow_private_test_loopback: bool = False
        max_output_chars: int = 16000
        timeout_ms: int = 10000

        @classmethod
        def from_dict(cls, raw: Optional[Dict[str, Any]]) -> "SecurityConfig":
            raw = raw or {}
            return cls(
                fs_root=raw.get("fsRoot", raw.get("fs_root", "./workspace")),
                http_allow_domains=list(raw.get("httpAllowDomains", raw.get("http_allow_domains", [])) or []),
                http_block_domains=list(raw.get("httpBlockDomains", raw.get("http_block_domains", [])) or []),
                allow_private_test_loopback=bool(
                    raw.get("allowPrivateTestLoopback", raw.get("allow_private_test_loopback", False))
                ),
                max_output_chars=int(raw.get("maxOutputChars", raw.get("max_output_chars", 16000))),
                timeout_ms=int(raw.get("timeoutMs", raw.get("timeout_ms", 10000))),
            )

    @dataclass
    class WarToolError:  # type: ignore[no-redef]
        code: str
        message: str
        recoverable: bool = True

        def model_dump(self, by_alias: bool = True) -> Dict[str, Any]:
            return {"code": self.code, "message": self.message, "recoverable": self.recoverable}

    @dataclass
    class WarToolMeta:  # type: ignore[no-redef]
        duration_ms: int = 1
        approval_id: Optional[str] = None
        approval_expires_at: Optional[str] = None
        truncated: bool = False

        def model_dump(self, by_alias: bool = True) -> Dict[str, Any]:
            out: Dict[str, Any] = {"durationMs": self.duration_ms, "truncated": self.truncated}
            if self.approval_id is not None:
                out["approvalId"] = self.approval_id
            if self.approval_expires_at is not None:
                out["approvalExpiresAt"] = self.approval_expires_at
            return out

    @dataclass
    class WarToolEnvelope:  # type: ignore[no-redef]
        ok: bool
        tool: str
        data: Optional[Any]
        error: Optional[WarToolError]
        meta: WarToolMeta

        def model_dump(self, by_alias: bool = True) -> Dict[str, Any]:
            return {
                "ok": self.ok,
                "tool": self.tool,
                "data": self.data,
                "error": self.error.model_dump(by_alias=by_alias) if self.error else None,
                "meta": self.meta.model_dump(by_alias=by_alias),
            }


def coerce_security_config(raw: Any) -> SecurityConfig:
    if isinstance(raw, SecurityConfig):
        return raw
    if hasattr(SecurityConfig, "model_validate"):
        return SecurityConfig.model_validate(raw or {})  # type: ignore[attr-defined]
    return SecurityConfig.from_dict(raw if isinstance(raw, dict) else {})  # type: ignore[attr-defined]
