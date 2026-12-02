from __future__ import annotations

import copy
import json
import os
import time
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional


class KvStore(ABC):
    @abstractmethod
    def get(self, session_id: str, namespace: str, key: str) -> Optional[Dict[str, Any]]: ...

    @abstractmethod
    def set(self, session_id: str, namespace: str, key: str, record: Dict[str, Any]) -> None: ...

    @abstractmethod
    def delete(self, session_id: str, namespace: str, key: str) -> bool: ...

    @abstractmethod
    def list(self, session_id: str, namespace: str, prefix: str = "") -> List[str]: ...

    @abstractmethod
    def list_all_session_kv(self, session_id: str) -> List[Dict[str, Any]]: ...

    @abstractmethod
    def replace_session_kv(self, session_id: str, entries: List[Dict[str, Any]]) -> None: ...

    @abstractmethod
    def get_scratchpad(self, session_id: str) -> Dict[str, Any]: ...

    @abstractmethod
    def save_scratchpad(self, session_id: str, state: Dict[str, Any]) -> None: ...

    @abstractmethod
    def save_checkpoint(self, session_id: str, checkpoint: Dict[str, Any]) -> None: ...

    @abstractmethod
    def load_checkpoint(self, session_id: str, name: str) -> Optional[Dict[str, Any]]: ...

    @abstractmethod
    def list_checkpoints(self, session_id: str) -> List[Dict[str, Any]]: ...

    @abstractmethod
    def clear_session(self, session_id: str) -> None: ...


def _now_ms() -> int:
    return int(time.time() * 1000)


def _empty_scratchpad() -> Dict[str, Any]:
    return {"goal": "", "steps": [], "notes": []}


class MemoryKvStore(KvStore):
    def __init__(self) -> None:
        self.data: Dict[str, Any] = {"kv": {}, "scratchpad": {}, "checkpoints": {}}

    def get(self, session_id: str, namespace: str, key: str) -> Optional[Dict[str, Any]]:
        rec = self.data["kv"].get(session_id, {}).get(namespace, {}).get(key)
        if not rec:
            return None
        exp = rec.get("expiresAtMs")
        if exp is not None and exp <= _now_ms():
            del self.data["kv"][session_id][namespace][key]
            return None
        return rec

    def set(self, session_id: str, namespace: str, key: str, record: Dict[str, Any]) -> None:
        self.data["kv"].setdefault(session_id, {}).setdefault(namespace, {})[key] = copy.deepcopy(record)

    def delete(self, session_id: str, namespace: str, key: str) -> bool:
        ns = self.data["kv"].get(session_id, {}).get(namespace)
        if not ns or key not in ns:
            return False
        del ns[key]
        return True

    def list(self, session_id: str, namespace: str, prefix: str = "") -> List[str]:
        ns = self.data["kv"].get(session_id, {}).get(namespace)
        if not ns:
            return []
        now = _now_ms()
        out: List[str] = []
        for k in list(ns.keys()):
            rec = ns[k]
            exp = rec.get("expiresAtMs")
            if exp is not None and exp <= now:
                del ns[k]
                continue
            if not prefix or k.startswith(prefix):
                out.append(k)
        return out

    def list_all_session_kv(self, session_id: str) -> List[Dict[str, Any]]:
        sess = self.data["kv"].get(session_id, {})
        now = _now_ms()
        out: List[Dict[str, Any]] = []
        for namespace, ns in sess.items():
            for key in list(ns.keys()):
                entry = ns[key]
                exp = entry.get("expiresAtMs")
                if exp is not None and exp <= now:
                    del ns[key]
                    continue
                out.append({"namespace": namespace, "key": key, "entry": copy.deepcopy(entry)})
        return out

    def replace_session_kv(self, session_id: str, entries: List[Dict[str, Any]]) -> None:
        self.data["kv"][session_id] = {}
        for item in entries:
            self.set(session_id, item["namespace"], item["key"], item["entry"])

    def get_scratchpad(self, session_id: str) -> Dict[str, Any]:
        sp = self.data["scratchpad"].get(session_id)
        return copy.deepcopy(sp) if sp else _empty_scratchpad()

    def save_scratchpad(self, session_id: str, state: Dict[str, Any]) -> None:
        self.data["scratchpad"][session_id] = copy.deepcopy(state)

    def save_checkpoint(self, session_id: str, checkpoint: Dict[str, Any]) -> None:
        self.data["checkpoints"].setdefault(session_id, {})[checkpoint["name"]] = copy.deepcopy(checkpoint)

    def load_checkpoint(self, session_id: str, name: str) -> Optional[Dict[str, Any]]:
        cp = self.data["checkpoints"].get(session_id, {}).get(name)
        return copy.deepcopy(cp) if cp else None

    def list_checkpoints(self, session_id: str) -> List[Dict[str, Any]]:
        cps = self.data["checkpoints"].get(session_id, {})
        return [{"name": c["name"], "timestamp": c["timestamp"]} for c in cps.values()]

    def clear_session(self, session_id: str) -> None:
        self.data["kv"].pop(session_id, None)
        self.data["scratchpad"].pop(session_id, None)
        self.data["checkpoints"].pop(session_id, None)


class JsonFileKvStore(KvStore):
    def __init__(self, file_path: str) -> None:
        self.file_path = Path(file_path).resolve()
        self.mem = MemoryKvStore()
        self._reload()

    def _reload(self) -> None:
        if not self.file_path.exists():
            return
        try:
            raw = json.loads(self.file_path.read_text(encoding="utf-8"))
            fresh = MemoryKvStore()
            for sid, namespaces in (raw.get("kv") or {}).items():
                entries = []
                for ns, keys in namespaces.items():
                    for k, rec in keys.items():
                        entries.append({"namespace": ns, "key": k, "entry": rec})
                fresh.replace_session_kv(sid, entries)
            for sid, sp in (raw.get("scratchpad") or {}).items():
                fresh.save_scratchpad(sid, sp)
            for sid, cps in (raw.get("checkpoints") or {}).items():
                for cp in cps.values():
                    fresh.save_checkpoint(sid, cp)
            self.mem = fresh
        except Exception:
            self.mem = MemoryKvStore()

    def _persist(self) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        self.file_path.write_text(json.dumps(self.mem.data, indent=2), encoding="utf-8")

    def get(self, session_id: str, namespace: str, key: str) -> Optional[Dict[str, Any]]:
        return self.mem.get(session_id, namespace, key)

    def set(self, session_id: str, namespace: str, key: str, record: Dict[str, Any]) -> None:
        self.mem.set(session_id, namespace, key, record)
        self._persist()

    def delete(self, session_id: str, namespace: str, key: str) -> bool:
        ok = self.mem.delete(session_id, namespace, key)
        if ok:
            self._persist()
        return ok

    def list(self, session_id: str, namespace: str, prefix: str = "") -> List[str]:
        return self.mem.list(session_id, namespace, prefix)

    def list_all_session_kv(self, session_id: str) -> List[Dict[str, Any]]:
        return self.mem.list_all_session_kv(session_id)

    def replace_session_kv(self, session_id: str, entries: List[Dict[str, Any]]) -> None:
        self.mem.replace_session_kv(session_id, entries)
        self._persist()

    def get_scratchpad(self, session_id: str) -> Dict[str, Any]:
        return self.mem.get_scratchpad(session_id)

    def save_scratchpad(self, session_id: str, state: Dict[str, Any]) -> None:
        self.mem.save_scratchpad(session_id, state)
        self._persist()

    def save_checkpoint(self, session_id: str, checkpoint: Dict[str, Any]) -> None:
        self.mem.save_checkpoint(session_id, checkpoint)
        self._persist()

    def load_checkpoint(self, session_id: str, name: str) -> Optional[Dict[str, Any]]:
        return self.mem.load_checkpoint(session_id, name)

    def list_checkpoints(self, session_id: str) -> List[Dict[str, Any]]:
        return self.mem.list_checkpoints(session_id)

    def clear_session(self, session_id: str) -> None:
        self.mem.clear_session(session_id)
        self._persist()


class TraceSink(ABC):
    @abstractmethod
    def record(self, session_id: str, event: Dict[str, Any]) -> int: ...

    @abstractmethod
    def export(self, session_id: str) -> List[Dict[str, Any]]: ...

    @abstractmethod
    def clear(self, session_id: str) -> None: ...


class MemoryTraceSink(TraceSink):
    def __init__(self) -> None:
        self._events: Dict[str, List[Dict[str, Any]]] = {}

    def record(self, session_id: str, event: Dict[str, Any]) -> int:
        bucket = self._events.setdefault(session_id, [])
        bucket.append(event)
        return len(bucket)

    def export(self, session_id: str) -> List[Dict[str, Any]]:
        return list(self._events.get(session_id, []))

    def clear(self, session_id: str) -> None:
        self._events.pop(session_id, None)


class FileTraceSink(TraceSink):
    def __init__(
        self,
        file_path: str,
        on_event: Optional[Callable[[str, Dict[str, Any]], None]] = None,
    ) -> None:
        self.file_path = Path(file_path).resolve()
        self._inner = MemoryTraceSink()
        self._on_event = on_event

    def record(self, session_id: str, event: Dict[str, Any]) -> int:
        count = self._inner.record(session_id, event)
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        with open(self.file_path, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"sessionId": session_id, **event}) + os.linesep)
        if self._on_event:
            self._on_event(session_id, event)
        return count

    def export(self, session_id: str) -> List[Dict[str, Any]]:
        return self._inner.export(session_id)

    def clear(self, session_id: str) -> None:
        self._inner.clear(session_id)
