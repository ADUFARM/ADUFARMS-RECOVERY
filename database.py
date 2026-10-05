"""Database access that works on SQLite (local development) and PostgreSQL (production, e.g. Vercel + Neon).

* ``DATABASE_URL`` (or ``POSTGRES_URL``, which Vercel's Postgres integrations provide) -> PostgreSQL.
* Otherwise -> a local SQLite file, exactly as before.

The application keeps writing SQLite-style SQL (``?`` placeholders, ``row["column"]`` access). On SQLite nothing changes:
``connect`` returns a plain ``sqlite3`` connection. On PostgreSQL ``PgConnection`` adapts the same calls:
placeholders, the handful of SQLite-only functions, ``PRAGMA table_info`` and row access by name *and* position.
"""
from __future__ import annotations

import os
import re
import sqlite3

import atexit
import threading

try:  # psycopg is only needed for PostgreSQL
    import psycopg
    from psycopg.adapt import Loader
except ImportError:  # pragma: no cover - SQLite-only installs
    psycopg = None
    Loader = object
try:
    from psycopg_pool import ConnectionPool
except ImportError:  # pragma: no cover - the pool is an optimisation; without it connections are opened per call
    ConnectionPool = None

# Tuples so they can be used directly: ``except (*database.Error, ValueError):``
IntegrityError = (sqlite3.IntegrityError,) + ((psycopg.IntegrityError,) if psycopg else ())
OperationalError = (sqlite3.OperationalError,) + ((psycopg.OperationalError,) if psycopg else ())
Error = (sqlite3.Error,) + ((psycopg.Error,) if psycopg else ())


def configured_url() -> str | None:
    """The PostgreSQL URL from the environment, or None when running on SQLite."""
    url = (os.environ.get("DATABASE_URL") or os.environ.get("POSTGRES_URL") or "").strip()
    if not url:
        return None
    if url.startswith("postgres://"):                      # old scheme still handed out by some providers
        url = "postgresql://" + url[len("postgres://"):]
    if not url.startswith("postgresql://"):
        raise RuntimeError("DATABASE_URL must be a PostgreSQL URL (postgresql://...). "
                           "Leave it unset to use the local SQLite file.")
    if psycopg is None:
        raise RuntimeError("DATABASE_URL is set but the 'psycopg' package is not installed.")
    return url


def is_postgres() -> bool:
    return configured_url() is not None


def backend_name() -> str:
    return "postgresql" if is_postgres() else "sqlite"


def connect(sqlite_path, timeout: float = 30.0):
    url = configured_url()
    if url:
        return PgConnection(url)
    conn = sqlite3.connect(sqlite_path, timeout=timeout)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


# --------------------------------------------------------------------------------------------------------------
# PostgreSQL adapter
# --------------------------------------------------------------------------------------------------------------
class Row(tuple):
    """A result row readable by position (``row[0]``) and by column name (``row["total"]``), like ``sqlite3.Row``."""

    _index: dict = {}
    _names: tuple = ()

    def __getitem__(self, key):
        if isinstance(key, str):
            return tuple.__getitem__(self, self._index[key.lower()])
        return tuple.__getitem__(self, key)

    def keys(self):
        return list(self._names)


_row_classes: dict = {}


def _row_factory(cursor):
    names = tuple(column.name for column in (cursor.description or ()))
    cls = _row_classes.get(names)
    if cls is None:
        cls = type("PgRow", (Row,), {"_index": {name.lower(): i for i, name in enumerate(names)}, "_names": names})
        _row_classes[names] = cls
    return lambda values: cls(values)


class _FloatLoader(Loader):
    """Return NUMERIC (e.g. AVG of integers) as float, matching what SQLite gives the application."""

    def load(self, data):
        return float(data)


_BEGIN_IMMEDIATE = re.compile(r"^\s*BEGIN\s+IMMEDIATE\s*;?\s*$", re.I)
_PRAGMA = re.compile(r"^\s*PRAGMA\s+(\w+)\s*(?:\(\s*(\w+)\s*\))?\s*(?:=\s*\w+)?\s*;?\s*$", re.I)
_JULIANDAY = re.compile(r"julianday\(\s*([^()]+?)\s*\)", re.I)
_WEEKDAY_NUM = re.compile(r"CAST\(\s*strftime\(\s*'%w'\s*,\s*([^(),]+?)\s*\)\s+AS\s+INTEGER\s*\)", re.I)
_WEEK_START = re.compile(r"date\(\s*([^(),]+?)\s*,\s*'weekday 0'\s*,\s*'-6 days'\s*\)", re.I)
_LIKE = re.compile(r"\bLIKE\b", re.I)
_DDL = re.compile(r"^\s*(CREATE\s+TABLE|ALTER\s+TABLE)", re.I | re.M)


_MINMAX = re.compile(r"\b(max|min)\(", re.I)


def _scalar_minmax(sql: str) -> str:
    """SQLite's two-argument MAX(a, b) / MIN(a, b) are GREATEST / LEAST in PostgreSQL. Aggregates MAX(col) stay as they are."""
    out, pos = [], 0
    quoted = [m.span() for m in re.finditer(r"'(?:[^']|'')*'", sql)]
    for match in _MINMAX.finditer(sql):
        if match.start() < pos or any(a <= match.start() < b for a, b in quoted):
            continue                                   # inside a call already rewritten, or inside a string literal
        depth, commas, i = 1, 0, match.end()
        while i < len(sql) and depth:
            ch = sql[i]
            if ch == "'":                              # skip string literals
                i = sql.index("'", i + 1)
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            elif ch == "," and depth == 1:
                commas += 1
            i += 1
        if commas == 1:
            inner = _scalar_minmax(sql[match.end():i - 1])
            out.append(sql[pos:match.start()] + ("GREATEST(" if match.group(1).lower() == "max" else "LEAST(") + inner + ")")
            pos = i
    out.append(sql[pos:])
    return "".join(out)


WRITE_LOCK_ID = 7270001   # arbitrary application-wide advisory lock number


def translate(sql: str) -> str:
    """Rewrite one SQLite-flavoured statement for PostgreSQL (placeholders are converted separately)."""
    s = sql
    s = _WEEKDAY_NUM.sub(r"CAST(EXTRACT(DOW FROM (\1)::date) AS INTEGER)", s)      # strftime('%w') -> Sunday=0
    s = _WEEK_START.sub(r"to_char(date_trunc('week', (\1)::date), 'YYYY-MM-DD')", s)  # Monday of that week
    s = _JULIANDAY.sub(r"(\1)::date", s)                                             # date - date = whole days
    s = _LIKE.sub("ILIKE", s)                                                        # SQLite LIKE ignores case
    s = _scalar_minmax(s)
    if _DDL.search(s):
        s = re.sub(r"INTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT", "SERIAL PRIMARY KEY", s, flags=re.I)
        s = re.sub(r"\bREAL\b", "DOUBLE PRECISION", s, flags=re.I)
        s = re.sub(r"\bBLOB\b", "BYTEA", s, flags=re.I)
    return s


def _placeholders(sql: str) -> str:
    return sql.replace("%", "%%").replace("?", "%s")


class _EmptyCursor:
    rowcount = 0
    lastrowid = None
    description = None

    def __init__(self, rows=()):
        self._rows = list(rows)

    def fetchone(self):
        return self._rows.pop(0) if self._rows else None

    def fetchall(self):
        rows, self._rows = self._rows, []
        return rows

    def __iter__(self):
        return iter(self.fetchall())


class PgCursor:
    lastrowid = None  # use ``INSERT ... RETURNING id`` instead; works on SQLite 3.35+ and PostgreSQL

    def __init__(self, cursor):
        self._cursor = cursor

    @property
    def rowcount(self):
        return self._cursor.rowcount

    @property
    def description(self):
        return self._cursor.description

    def fetchone(self):
        return self._cursor.fetchone() if self._cursor.description else None

    def fetchall(self):
        return self._cursor.fetchall() if self._cursor.description else []

    def fetchmany(self, size=None):
        return self._cursor.fetchmany(size) if size else self._cursor.fetchmany()

    def __iter__(self):
        return iter(self.fetchall())


_pools: dict = {}
_pool_lock = threading.Lock()


def _configure(conn):
    conn.adapters.register_loader("numeric", _FloatLoader)


def _pool_for(url: str):
    """One small pool per database URL. Opening a TLS connection to a hosted database is slow (hundreds of
    milliseconds), and a page can use several connections, so warm serverless instances reuse them."""
    if ConnectionPool is None or os.environ.get("ADUFARMS_DB_POOL", "1") == "0":
        return None
    pool = _pools.get(url)
    if pool is None:
        with _pool_lock:
            pool = _pools.get(url)
            if pool is None:
                pool = ConnectionPool(
                    url, min_size=0, max_size=int(os.environ.get("ADUFARMS_DB_POOL_MAX", "6")), open=True, timeout=20,
                    max_idle=240, max_lifetime=1800, check=ConnectionPool.check_connection, configure=_configure,
                    kwargs={"row_factory": _row_factory, "prepare_threshold": None, "connect_timeout": 15})
                _pools[url] = pool
    return pool


def close_pools():
    for pool in list(_pools.values()):
        try:
            pool.close(timeout=2)
        except Exception:  # noqa: BLE001
            pass
    _pools.clear()


atexit.register(close_pools)


class PgConnection:
    """The slice of the ``sqlite3.Connection`` API this application uses, backed by PostgreSQL."""

    is_postgres = True

    def __init__(self, url: str):
        self._pool = _pool_for(url)
        if self._pool is not None:
            self._conn = self._pool.getconn()
        else:
            self._conn = psycopg.connect(url, row_factory=_row_factory, prepare_threshold=None, connect_timeout=15)
            _configure(self._conn)

    # sqlite3 compatibility: the row factory is fixed, assigning to it is harmless
    @property
    def row_factory(self):
        return None

    @row_factory.setter
    def row_factory(self, _value):
        pass

    def execute(self, sql, params=()):
        pragma = _PRAGMA.match(sql)
        if pragma:
            return self._pragma(pragma.group(1).lower(), pragma.group(2))
        if _BEGIN_IMMEDIATE.match(sql):
            # SQLite's "BEGIN IMMEDIATE" means one writer at a time. Take a transaction-scoped advisory lock to get the
            # same guarantee (no overselling stock, no double-spent payments) without an explicit BEGIN.
            cursor = self._conn.cursor()
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", (WRITE_LOCK_ID,))
            return PgCursor(cursor)
        cursor = self._conn.cursor()
        cursor.execute(_placeholders(translate(sql)), tuple(params or ()))
        return PgCursor(cursor)

    def executemany(self, sql, seq_of_params):
        cursor = self._conn.cursor()
        cursor.executemany(_placeholders(translate(sql)), [tuple(p) for p in seq_of_params])
        return PgCursor(cursor)

    def executescript(self, script):
        """Run several statements at once (schema creation)."""
        self._conn.execute(translate(script))

    def _pragma(self, name, argument):
        if name == "table_info" and argument:
            cursor = self._conn.cursor()
            cursor.execute("SELECT ordinal_position - 1 AS cid, column_name AS name, data_type AS type "
                           "FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = %s "
                           "ORDER BY ordinal_position", (argument.lower(),))
            return PgCursor(cursor)
        if name == "integrity_check":
            return _EmptyCursor([("ok",)])
        return _EmptyCursor()          # foreign_keys / journal_mode / ... are SQLite-only tuning knobs

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        conn, self._conn = self._conn, None
        if conn is None:
            return
        try:
            if self._pool is not None:
                try:
                    conn.rollback()            # discard anything uncommitted (reads leave a transaction open)
                finally:
                    self._pool.putconn(conn)
            else:
                conn.close()
        except Exception:  # noqa: BLE001 - closing must never raise into a request
            pass

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if exc_type:
            self.rollback()
        else:
            self.commit()
        return False
