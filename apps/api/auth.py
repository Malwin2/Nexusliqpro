import hashlib
import hmac
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

SESSION_AGE = 8 * 60 * 60
ATTEMPT_WINDOW = 15 * 60
MAX_ATTEMPTS = 10
COOKIE_NAME = "nexus_session"


def database_path():
    return Path(os.getenv("NEXUS_DB_PATH", "data/nexus.sqlite3"))


@contextmanager
def database():
    path = database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024**2)


def initialize():
    with database() as db:
        db.execute("PRAGMA journal_mode = WAL")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                salt BLOB NOT NULL,
                password_hash BLOB NOT NULL,
                preferences TEXT NOT NULL DEFAULT '{}'
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash BLOB PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS attempts (
                bucket TEXT PRIMARY KEY,
                window_start INTEGER NOT NULL,
                attempts INTEGER NOT NULL
            );
        """)
        password = os.getenv("NEXUS_ADMIN_PASSWORD", "")
        if not db.execute("SELECT EXISTS(SELECT 1 FROM users)").fetchone()[0]:
            if len(password) < 12:
                raise RuntimeError("Set NEXUS_ADMIN_PASSWORD to at least 12 characters before first startup.")
            username = os.getenv("NEXUS_ADMIN_USERNAME", "admin").strip()
            if not username or len(username) > 64:
                raise RuntimeError("NEXUS_ADMIN_USERNAME must contain 1–64 characters.")
            salt = secrets.token_bytes(16)
            db.execute(
                "INSERT OR IGNORE INTO users(username, salt, password_hash) VALUES (?, ?, ?)",
                (username, salt, password_hash(password, salt)),
            )
    os.chmod(database_path(), 0o600)


def authenticate(username, password, bucket, old_token):
    now = int(time.time())
    with database() as db:
        db.execute("DELETE FROM attempts WHERE window_start <= ?", (now - ATTEMPT_WINDOW,))
        db.execute("""INSERT INTO attempts VALUES (?, ?, 1)
                      ON CONFLICT(bucket) DO UPDATE SET attempts = attempts + 1
                      WHERE attempts < ?""", (bucket, now, MAX_ATTEMPTS + 1))
        attempt = db.execute("SELECT attempts FROM attempts WHERE bucket = ?", (bucket,)).fetchone()[0]
        if attempt > MAX_ATTEMPTS:
            return "limited", None
        row = db.execute("SELECT id, salt, password_hash FROM users WHERE username = ?", (username,)).fetchone()

    actual = password_hash(password, row["salt"] if row else bytes(16))
    if not hmac.compare_digest(actual, row["password_hash"] if row else bytes(64)) or not row:
        return "denied", None

    token = secrets.token_urlsafe(32)
    with database() as db:
        db.execute("DELETE FROM attempts WHERE bucket = ?", (bucket,))
        db.execute("DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?", (now, token_hash(old_token)))
        db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (token_hash(token), row["id"], now + SESSION_AGE))
    return "ok", token


def token_hash(token):
    return hashlib.sha256((token or "").encode()).digest()


def session_user(token):
    if not token or len(token) != 43:
        return None
    with database() as db:
        return db.execute(
            """SELECT users.id, users.username FROM sessions
               JOIN users ON users.id = sessions.user_id
               WHERE token_hash = ? AND expires_at > ?""",
            (token_hash(token), int(time.time())),
        ).fetchone()


def revoke(token):
    if token:
        with database() as db:
            db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(token),))
