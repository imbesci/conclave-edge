from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from tests.helpers import as_user


def test_dynamic_connectors_edge_proxy_and_authz(client):
    """Edge proxies dynamic connector CRUD, write-only secrets, and live MCP catalog refresh to core."""

    class _MockMcpHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def do_POST(self):
            if self.headers.get("Authorization") != "Bearer edge-mcp-secret-99":
                self.send_response(401)
                self.end_headers()
                return
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
            method, mid = body.get("method"), body.get("id", 1)
            result = (
                {"protocolVersion": "2025-03-26", "capabilities": {}}
                if method == "initialize"
                else {
                    "tools": [
                        {"name": "invoice_lookup", "description": "Look up vendor invoices"},
                        {"name": "post_payment", "description": "Post an approved vendor payment"},
                    ]
                }
                if method == "tools/list"
                else {}
            )
            payload = json.dumps({"jsonrpc": "2.0", "id": mid, "result": result}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    srv = ThreadingHTTPServer(("127.0.0.1", 0), _MockMcpHandler)
    mcp_url = f"http://127.0.0.1:{srv.server_address[1]}/mcp"
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        assert (
            client.post(
                "/api/connectors",
                json={"server_id": "erp_demo", "display_name": "ERP Demo", "url": mcp_url},
                headers=as_user("ana"),
            ).status_code
            == 403
        )

        created = client.post(
            "/api/connectors",
            json={
                "server_id": "erp_demo",
                "display_name": "ERP Demo",
                "url": mcp_url,
                "description": "Vendor invoices and payments",
                "instructions": "Verify PO match before posting.",
                "access_mode": "read_write",
                "auth_type": "bearer_secret",
                "is_public_data": True,
                "replay_safe_tools": ["invoice_lookup"],
                "enabled": True,
                "rollout_scope": "global",
            },
            headers=as_user("frank"),
        )
        assert created.status_code == 200, created.text
        c_data = created.json()
        assert (c_data["server_id"], c_data["access_mode"], c_data["auth_type"], c_data["has_secret"]) == (
            "erp_demo",
            "read_write",
            "bearer_secret",
            False,
        )

        assert (
            client.put(
                "/api/connectors/erp_demo/secret",
                json={"token": "edge-mcp-secret-99"},
                headers=as_user("ana"),
            ).status_code
            == 403
        )
        sec = client.put(
            "/api/connectors/erp_demo/secret", json={"token": "edge-mcp-secret-99"}, headers=as_user("frank")
        )
        assert (
            sec.status_code == 200
            and sec.json()["has_secret"] is True
            and "edge-mcp-secret-99" not in sec.text
        )

        assert client.post("/api/connectors/erp_demo/refresh", headers=as_user("ana")).status_code == 403
        ref = client.post("/api/connectors/erp_demo/refresh", headers=as_user("frank"))
        assert ref.status_code == 200 and ref.json()["ok"] is True
        assert [t["name"] for t in ref.json()["tools"]] == ["invoice_lookup", "post_payment"]

        row = next(
            r
            for r in client.get("/api/connectors", headers=as_user("frank")).json()
            if r["server_id"] == "erp_demo"
        )
        assert (
            row["has_secret"] is True
            and len(row["catalog_tools"]) == 2
            and "edge-mcp-secret-99" not in str(row)
        )

        assert client.delete("/api/connectors/erp_demo/secret", headers=as_user("ana")).status_code == 403
        cleared = client.delete("/api/connectors/erp_demo/secret", headers=as_user("frank"))
        assert cleared.status_code == 200 and cleared.json()["has_secret"] is False

        assert client.delete("/api/connectors/erp_demo", headers=as_user("ana")).status_code == 403
        deleted = client.delete("/api/connectors/erp_demo", headers=as_user("frank"))
        assert deleted.status_code == 200 and deleted.json()["deleted"] is True
    finally:
        srv.shutdown()
        srv.server_close()


def test_user_preferences_proxy_and_isolation(client):
    """Server-backed per-user preferences require auth, persist across reads, and isolate users."""
    assert client.get("/api/preferences").status_code == 401
    assert client.patch("/api/preferences", json={"theme": "dark"}).status_code == 401

    d0 = client.get("/api/preferences", headers=as_user("ana"))
    assert d0.status_code == 200, d0.text
    assert (d0.json()["theme"], d0.json()["density"], d0.json()["enter_to_send"]) == (
        "light",
        "comfortable",
        True,
    )

    updated = client.patch(
        "/api/preferences",
        json={
            "theme": "dark",
            "density": "compact",
            "enter_to_send": False,
            "default_model": "google/gemini-4-neon",
            "extras": {"nav_hint": True},
        },
        headers=as_user("ana"),
    )
    assert updated.status_code == 200, updated.text
    u = updated.json()
    assert (u["theme"], u["density"], u["enter_to_send"], u["extras"]) == (
        "dark",
        "compact",
        False,
        {"nav_hint": True},
    )

    again = client.get("/api/preferences", headers=as_user("ana")).json()
    assert again["theme"] == "dark" and again["default_model"] == "google/gemini-4-neon"
    ben_prefs = client.get("/api/preferences", headers=as_user("ben")).json()
    assert ben_prefs["theme"] == "light" and ben_prefs["extras"] == {}

    client.patch(
        "/api/preferences",
        json={
            "theme": "light",
            "density": "comfortable",
            "enter_to_send": True,
            "default_model": "",
            "extras": {"nav_hint": None},
        },
        headers=as_user("ana"),
    ).raise_for_status()
