"""Puts the shared test database back to how the harness set it up, so that test files never depend on each other."""

from __future__ import annotations

import psycopg
from psycopg import sql

_TABLES = """
select c.relname, array_agg(a.attname::text order by a.attnum) as columns
from pg_class c join pg_attribute a on a.attrelid = c.oid
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
  and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
group by c.relname order by c.relname
"""

_LEFT_ALONE = {"domain_event_cursor"}


class CleanDatabase:
    """Keeps the rows the database starts with in memory and puts exactly those back on request.

    Numbering goes on where it was, and so does each background job's place in the events: the running services remember
    the last event they saw, and a job without a place skips what happened before its next turn."""

    def __init__(self, url: str) -> None:
        self.url = url
        self.rows: dict[str, tuple[list[str], bytes]] = {}
        with psycopg.connect(url, autocommit=True) as conn:
            self.tables = [t for t in conn.execute(_TABLES).fetchall() if t[0] not in _LEFT_ALONE]
            for name, columns in self.tables:
                data = self._read(conn, name, columns)
                if data:
                    self.rows[name] = (columns, data)

    def restore(self) -> None:
        with psycopg.connect(self.url) as conn:
            conn.execute("set local session_replication_role = replica")
            for name, _ in self.tables:
                conn.execute(sql.SQL("delete from {}").format(sql.Identifier(name)))
            for name, (columns, data) in self.rows.items():
                with conn.cursor().copy(self._copy("copy {} ({}) from stdin", name, columns)) as copy:
                    copy.write(data)

    def _read(self, conn: psycopg.Connection, name: str, columns: list[str]) -> bytes:
        with conn.cursor().copy(self._copy("copy (select {1} from {0}) to stdout", name, columns)) as copy:
            return b"".join(copy)

    @staticmethod
    def _copy(statement: str, name: str, columns: list[str]) -> sql.Composed:
        return sql.SQL(statement).format(
            sql.Identifier(name), sql.SQL(", ").join(sql.Identifier(c) for c in columns)
        )
