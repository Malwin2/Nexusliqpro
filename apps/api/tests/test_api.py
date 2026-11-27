import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app


class AccessTests(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.password = "test-only-password"
        self.enterContext(patch.dict(os.environ, {"NEXUS_DB_PATH": f"{temp}/test.sqlite3",
                                                  "NEXUS_ADMIN_PASSWORD": self.password,
                                                  "NEXUS_ADMIN_USERNAME": "test-admin",
                                                  "NEXUS_SECURE_COOKIES": "1"}))
        self.client = self.enterContext(TestClient(app, base_url="https://testserver"))
        self.mutation = {"X-Nexus-Request": "1"}

    def sign_in(self):
        return self.client.post("/api/session", headers=self.mutation,
                                json={"username": "test-admin", "password": self.password})

    def test_requires_session_for_all_private_data(self):
        for path in ("/api/session", "/api/headlines", "/api/market", "/api/preferences"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 401)
                self.assertEqual(response.headers["cache-control"], "private, no-store")

    def test_login_csrf_and_revocation(self):
        self.assertEqual(self.client.post("/api/session", json={}).status_code, 403)
        self.assertEqual(self.client.post("/api/session", headers={**self.mutation, "Sec-Fetch-Site": "cross-site"},
                                          json={}).status_code, 403)
        login = self.sign_in()
        self.assertEqual(login.status_code, 200)
        self.assertIn("HttpOnly", login.headers["set-cookie"])
        self.assertIn("Secure", login.headers["set-cookie"])
        token = self.client.cookies.get("nexus_session")
        self.assertEqual(self.client.get("/api/session").json(), {"username": "test-admin"})
        self.assertEqual(self.client.delete("/api/session", headers=self.mutation).status_code, 200)
        self.assertEqual(self.client.get("/api/session", headers={"Cookie": f"nexus_session={token}"}).status_code, 401)

    def test_preferences_are_validated_and_deduplicated(self):
        self.assertEqual(self.sign_in().status_code, 200)
        response = self.client.put("/api/preferences", headers=self.mutation,
                                   json={"favorites": ["BTC", "Not listed", "BTC"], "timezone": "UTC"})
        self.assertEqual(response.json(), {"favorites": ["BTC"], "timezone": "UTC"})
        self.assertEqual(self.client.get("/api/preferences").json(), response.json())

    def test_rejects_unsupported_symbol_and_timeframe(self):
        self.assertEqual(self.sign_in().status_code, 200)
        self.assertEqual(self.client.get("/api/market?market=spot&symbol=XAU&interval=15m").status_code, 422)
        self.assertEqual(self.client.get("/api/market?market=spot&symbol=BTC&interval=2m").status_code, 422)
