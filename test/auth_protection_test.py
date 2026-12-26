"""Local SQLite tests. No live services or credentials."""
import re
import sqlite3
import tempfile
import unittest

from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

ROOT = Path(__file__).resolve().parents[1]
NOW = 1700000000000
STEP = NOW // 30000

SOURCE = (
    ROOT / "src/security/auth-protection.mjs"
).read_text()


def sql(name):
    match = re.search(
        r"export const " + name + r" = `([^`]+)`;",
        SOURCE
    )
    if not match:
        raise AssertionError("Missing SQL operation")
    return match.group(1)


RESERVE = sql("RESERVE_ATTEMPT_SQL")
CONSUME = sql("CONSUME_TOTP_SQL")
PRUNE = sql("PRUNE_ATTEMPTS_SQL")


class AuthProtectionTests(unittest.TestCase):

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

        self.path = Path(self.tmp.name) / "test.sqlite"
        self.db = self.connect()
        self.addCleanup(self.db.close)

        for name in (
            "0001_auth_foundation.sql",
            "0002_auth_protection.sql"
        ):
            self.db.executescript(
                (ROOT / "migrations" / name).read_text()
            )

    def connect(self):
        db = sqlite3.connect(
            self.path,
            timeout=15,
            isolation_level=None
        )
        db.execute("PRAGMA foreign_keys = ON")
        return db

    def activate(self):
        self.db.execute(
            "INSERT INTO liora_owner"
            "(id,user_handle,created_at) VALUES(1,?,?)",
            (bytes(32), NOW)
        )

        self.db.execute(
            "INSERT INTO liora_passkeys"
            "(credential_id,owner_id,public_key_cose,created_at)"
            " VALUES('test_key',1,?,?)",
            (b"test-only", NOW)
        )

        self.db.execute(
            "INSERT INTO liora_totp"
            "(owner_id,key_id,nonce,secret_ciphertext,enrolled_at)"
            " VALUES(1,'test-key',?,?,?)",
            (bytes(12), bytes(36), NOW)
        )

        self.db.execute(
            "UPDATE liora_owner SET status='active'"
        )

    def params(self, step=STEP, now=NOW):
        return (
            step, "test-key", bytes(12),
            bytes(36), NOW, now
        )

    def reserve(self, purpose="totp_verification", now=NOW):
        return self.db.execute(
            RESERVE, (purpose, now)
        ).fetchall()

    def parallel(self, statement, params, count):
        barrier = Barrier(count)

        def worker(_):
            db = self.connect()
            try:
                barrier.wait(timeout=10)
                return len(
                    db.execute(statement, params).fetchall()
                )
            finally:
                db.close()

        with ThreadPoolExecutor(max_workers=count) as pool:
            return list(pool.map(worker, range(count)))

    def test_empty_attempt_ledger(self):
        self.assertEqual(
            self.db.execute(
                "SELECT COUNT(*) FROM liora_auth_attempts"
            ).fetchone()[0], 0
        )

    def test_five_attempt_limit(self):
        for _ in range(5):
            self.assertEqual(len(self.reserve()), 1)
        self.assertEqual(self.reserve(), [])

    def test_rolling_window_expiration(self):
        for _ in range(5):
            self.reserve()

        self.assertEqual(
            self.reserve(now=NOW + 299999), []
        )
        self.assertEqual(
            len(self.reserve(now=NOW + 300000)), 1
        )

    def test_separate_factor_limits(self):
        for _ in range(5):
            self.reserve()

        self.assertEqual(
            len(self.reserve("passkey_assertion")), 1
        )

    def test_invalid_purpose_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.reserve("invalid")

    def test_invalid_time_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.reserve(now=-1)

    def test_concurrent_attempts_cannot_exceed_limit(self):
        results = self.parallel(
            RESERVE, ("totp_verification", NOW), 12
        )
        self.assertEqual(sum(results), 5)

    def test_rate_limit_survives_new_connection(self):
        for _ in range(5):
            self.reserve()

        db = self.connect()
        try:
            self.assertEqual(
                db.execute(
                    RESERVE, ("totp_verification", NOW)
                ).fetchall(), []
            )
        finally:
            db.close()

    def test_counter_consumed_only_once(self):
        self.activate()

        self.assertEqual(
            self.db.execute(
                CONSUME, self.params()
            ).fetchall(), [(STEP,)]
        )
        self.assertEqual(
            self.db.execute(
                CONSUME, self.params()
            ).fetchall(), []
        )

    def test_concurrent_counter_reuse(self):
        self.activate()

        results = self.parallel(
            CONSUME, self.params(), 8
        )
        self.assertEqual(sum(results), 1)

    def test_disabled_owner_rejected(self):
        self.activate()
        self.db.execute(
            "UPDATE liora_owner SET status='disabled'"
        )

        self.assertEqual(
            self.db.execute(
                CONSUME, self.params()
            ).fetchall(), []
        )

    def test_revoked_factor_rejected(self):
        self.activate()
        self.db.execute(
            "UPDATE liora_totp SET revoked_at=?", (NOW,)
        )

        self.assertEqual(
            self.db.execute(
                CONSUME, self.params()
            ).fetchall(), []
        )

    def test_replaced_factor_rejected(self):
        self.activate()
        self.db.execute(
            "UPDATE liora_totp SET nonce=?", (b"x" * 12,)
        )

        self.assertEqual(
            self.db.execute(
                CONSUME, self.params()
            ).fetchall(), []
        )

    def test_expired_counter_rejected(self):
        self.activate()

        self.assertEqual(
            self.db.execute(
                CONSUME, self.params(step=STEP - 2)
            ).fetchall(), []
        )

    def test_future_counter_rejected(self):
        self.activate()

        self.assertEqual(
            self.db.execute(
                CONSUME, self.params(step=STEP + 2)
            ).fetchall(), []
        )

    def test_older_counter_rejected(self):
        self.activate()

        self.db.execute(
            CONSUME, self.params()
        ).fetchall()

        self.assertEqual(
            self.db.execute(
                CONSUME, self.params(step=STEP - 1)
            ).fetchall(), []
        )

    def test_cleanup_preserves_recent_attempts(self):
        self.reserve(now=NOW - 86400001)
        self.reserve(now=NOW)

        self.db.execute(PRUNE, (NOW,))

        self.assertEqual(
            self.db.execute(
                "SELECT attempted_at FROM liora_auth_attempts"
            ).fetchall(), [(NOW,)]
        )


if __name__ == "__main__":
    unittest.main()
