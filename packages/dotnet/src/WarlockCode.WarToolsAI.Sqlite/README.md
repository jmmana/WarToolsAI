# WarlockCode.WarToolsAI.Sqlite

Optional SQLite backend for `IKvStore` in [WarlockCode.WarToolsAI](https://github.com/jmmana/WarToolsAI). It lives in its own package so the core keeps zero dependencies.

```csharp
using WarlockCode.WarToolsAI;
using WarlockCode.WarToolsAI.Sqlite;

var store = new SqliteKvStore("data/wartools.db");
// pass `store` wherever an IKvStore is accepted
```

Namespaces and sessions are columns, TTL entries are purged on open and before list operations, and an FTS5 index is kept in sync when SQLite was built with FTS5 (`FtsAvailable`; otherwise callers fall back to scan + BM25). The schema (version 1) is shared with the Node and Python implementations.
