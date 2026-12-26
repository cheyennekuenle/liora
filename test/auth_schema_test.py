"""Schema-only tests against a fresh in-memory SQLite database; no network."""
import sqlite3
import unittest
from pathlib import Path

MIGRATION = Path(__file__).resolve().parents[1] / "migrations/0001_auth_foundation.sql"
NOW = 1700000000000

class AuthSchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.executescript(MIGRATION.read_text())

    def rejects(self, sql, params=()):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(sql, params)

    def owner(self):
        self.db.execute("INSERT INTO liora_owner(id,user_handle,created_at) VALUES(1,?,?)",
                        (bytes(32), NOW))

    def passkey(self):
        self.db.execute("INSERT INTO liora_passkeys(credential_id,owner_id,public_key_cose,created_at) VALUES('example_key',1,?,?)",
                        (b"test-only-cose", NOW))

    def totp(self):
        self.db.execute("INSERT INTO liora_totp(owner_id,key_id,nonce,secret_ciphertext,enrolled_at) VALUES(1,'test-key',?,?,?)",
                        (bytes(12), bytes(32), NOW))

    def activate(self):
        self.owner()
        self.passkey()
        self.totp()
        self.db.execute("UPDATE liora_owner SET status='active' WHERE id=1")

    def session(self, token="a"*64, expires=NOW+3600000, totp_at=NOW):
        return ("INSERT INTO liora_sessions(token_hash,owner_id,credential_id,passkey_verified_at,totp_verified_at,issued_at,expires_at) VALUES(?,1,'example_key',?,?,?,?)",
                (token,NOW,totp_at,NOW,expires))

    def test_empty_schema(self):
        for table in ("liora_owner","liora_passkeys","liora_totp","liora_auth_challenges","liora_sessions"):
            self.assertEqual(self.db.execute("SELECT COUNT(*) FROM "+table).fetchone()[0],0)
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(),[])
        self.assertEqual(self.db.execute("PRAGMA integrity_check").fetchone()[0],"ok")

    def test_only_one_owner_and_valid_handle(self):
        self.rejects("INSERT INTO liora_owner(id,user_handle,created_at) VALUES(2,?,?)",(bytes(32),NOW))
        self.rejects("INSERT INTO liora_owner(id,user_handle,created_at) VALUES(1,?,?)",(bytes(4),NOW))
        self.owner()
        self.rejects("INSERT INTO liora_owner(id,user_handle,created_at) VALUES(1,?,?)",(b"x"*32,NOW))

    def test_cannot_create_active_owner_directly(self):
        self.rejects("INSERT INTO liora_owner(id,user_handle,status,created_at) VALUES(1,?,'active',?)",(bytes(32),NOW))

    def test_activation_requires_both_factors(self):
        self.owner()
        self.rejects("UPDATE liora_owner SET status='active' WHERE id=1")
        self.passkey()
        self.rejects("UPDATE liora_owner SET status='active' WHERE id=1")
        self.totp()
        self.db.execute("UPDATE liora_owner SET status='active' WHERE id=1")
        self.assertEqual(self.db.execute("SELECT status FROM liora_owner").fetchone()[0],"active")

    def test_foreign_keys(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.passkey()

    def test_totp_nonce_length_required(self):
        self.owner()
        self.rejects("INSERT INTO liora_totp(owner_id,key_id,nonce,secret_ciphertext,enrolled_at) VALUES(1,'test',?,?,?)",(bytes(11),bytes(32),NOW))

    def test_totp_step_cannot_regress(self):
        self.owner(); self.totp()
        self.db.execute("UPDATE liora_totp SET last_accepted_step=123 WHERE owner_id=1")
        self.rejects("UPDATE liora_totp SET last_accepted_step=122 WHERE owner_id=1")
        self.rejects("UPDATE liora_totp SET last_accepted_step=NULL WHERE owner_id=1")

    def test_challenge_expiry_and_consumption(self):
        self.owner()
        sql="INSERT INTO liora_auth_challenges(challenge_hash,owner_id,purpose,created_at,expires_at) VALUES(?,1,'passkey_assertion',?,?)"
        self.rejects(sql,("b"*64,NOW,NOW+300001))
        self.db.execute(sql,("b"*64,NOW,NOW+300000))
        self.rejects("UPDATE liora_auth_challenges SET consumed_at=?",(NOW+300000,))
        self.db.execute("UPDATE liora_auth_challenges SET consumed_at=?",(NOW+1,))
        self.rejects("UPDATE liora_auth_challenges SET consumed_at=NULL")
        self.rejects("UPDATE liora_auth_challenges SET consumed_at=?",(NOW+2,))

    def test_pending_owner_cannot_get_session(self):
        self.owner(); self.passkey(); self.totp()
        self.rejects(*self.session())

    def test_valid_session_and_unique_hash(self):
        self.activate()
        self.db.execute(*self.session())
        self.rejects(*self.session())

    def test_session_rejects_raw_or_invalid_digest_and_expiry(self):
        self.activate()
        self.rejects(*self.session(token="not-a-hash"))
        self.rejects(*self.session(token="z"*64))
        self.rejects(*self.session(expires=NOW+3600001))
        self.rejects(*self.session(expires=NOW))
        self.rejects(*self.session(totp_at=NOW-1))

    def test_revoked_passkey_blocks_new_session(self):
        self.activate()
        self.db.execute("UPDATE liora_passkeys SET revoked_at=?",(NOW,))
        self.rejects(*self.session())

    def test_revoked_totp_blocks_new_session(self):
        self.activate()
        self.db.execute("UPDATE liora_totp SET revoked_at=?",(NOW,))
        self.rejects(*self.session())

    def test_disabled_owner_blocks_new_session(self):
        self.activate()
        self.db.execute("UPDATE liora_owner SET status='disabled' WHERE id=1")
        self.rejects(*self.session())

if __name__ == "__main__":
    unittest.main()
