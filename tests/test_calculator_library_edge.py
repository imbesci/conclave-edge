"""Edge API end-to-end tests for the Governed Calculator Library, 3-flag hierarchy, and Promotion Inbox flow."""

from __future__ import annotations

import os

import psycopg


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def _sql(q: str, *args):
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"], autocommit=True) as conn:
        conn.execute(q, args)


def _custom_doc(title: str = "Desk Custom Waterfall") -> dict:
    return {
        "title": title,
        "description": "Custom net return calculation",
        "inputs": [
            {"name": "gross", "label": "Gross return", "type": "percent", "default": 16, "min": 0, "max": 50},
            {"name": "fee", "label": "Mgmt fee", "type": "percent", "default": 2, "min": 0, "max": 5},
        ],
        "formulas": [
            {"name": "net", "label": "Net return", "formula": "gross - fee", "format": "percent", "decimals": 2}
        ],
        "outputs": [
            {"name": "net", "label": "Net return", "format": "percent", "decimals": 2, "good": ">= 10", "headline": True}
        ],
    }


def test_edge_calculator_library_three_layers_and_feature_flags(client, stack):
    try:
        # 1. Validate dry-run endpoint catches bad formulas & passes valid ones
        bad_val = client.post(
            "/api/calculators/validate",
            json={"document": {**_custom_doc(), "formulas": [{"name": "net", "formula": "gross / unknown_var", "format": "percent"}]}},
            headers=as_("ana"),
        )
        assert bad_val.status_code == 200
        assert bad_val.json()["valid"] is False
        assert bad_val.json()["problems"]

        good_val = client.post(
            "/api/calculators/validate",
            json={
                "document": _custom_doc(),
                "test_cases": [{"name": "Base", "inputs": {}, "expect": {"net": {"value": 14.0, "tolerance": 0.01}}}],
            },
            headers=as_("ana"),
        )
        assert good_val.status_code == 200
        assert good_val.json()["valid"] is True
        assert good_val.json()["test_results"]["all_passed"] is True

        # 2. Layer 1: Ana creates a personal calculator from scratch
        created = client.post(
            "/api/calculators",
            json={
                "slug": "edge-desk-waterfall",
                "document": _custom_doc(),
                "when_to_use": "Use for Credit desk custom net returns",
                "test_cases": [{"name": "Base", "inputs": {}, "expect": {"net": {"value": 14.0, "tolerance": 0.01}}}],
            },
            headers=as_("ana"),
        )
        assert created.status_code == 201, created.text
        calc_id = created.json()["calc_id"]
        assert created.json()["scope"] == "personal"
        assert created.json()["agent_discoverable"] is False

        # Zero-god-mode: Ben (even if admin) cannot see Ana's personal calculator
        assert client.get(f"/api/calculators/{calc_id}", headers=as_("ben")).status_code == 404

        # 3. Layer 2: Ana toggles agent_discoverable ON
        toggled = client.patch(
            f"/api/calculators/{calc_id}",
            json={"agent_discoverable": True},
            headers=as_("ana"),
        )
        assert toggled.status_code == 200
        assert toggled.json()["agent_discoverable"] is True

        # 4. Layer 3: Ana submits promotion to Credit division (assuming seeded credit division exists)
        lib_list = client.get("/api/calculators", headers=as_("ana")).json()
        assert lib_list["divisions"], "expected at least one division for Ana"
        div_id = lib_list["divisions"][0]["division_id"]

        promo = client.post(
            f"/api/calculators/{calc_id}/promotions",
            json={
                "target_scope": "division",
                "target_division_id": div_id,
                "target_slug": "edge-desk-waterfall",
                "desired_agent_discoverable": True,
                "desired_required_for": ["Net LP return"],
                "rationale": "Promote vetted formula to division",
            },
            headers=as_("ana"),
        )
        assert promo.status_code == 201, promo.text
        req_id = promo.json()["request"]["request_id"]
        assert promo.json()["request"]["status"] == "pending"
        assert promo.json()["request"]["desired_required_for"] == ["Net LP return"]

        # Inspect promotion preview
        preview = client.get(f"/api/calculator-promotions/{req_id}", headers=as_("ana"))
        assert preview.status_code == 200
        assert preview.json()["working"]

        # Grant a second user division_admin / platform_admin to test Inbox + approval
        _sql(
            "insert into principal_role (principal_id, role, scope_id) values ('ben', 'platform_admin', '*') on conflict do nothing"
        )
        inbox = client.get("/api/inbox", headers=as_("ben")).json()
        assert any(p["request_id"] == req_id for p in inbox.get("calculator_promotions") or [])
        cnt = client.get("/api/calculator-promotions/count", headers=as_("ben")).json()
        assert cnt["count"] >= 1

        # Ben approves -> published to division!
        dec = client.post(
            f"/api/calculator-promotions/{req_id}/decide",
            json={"allow": True, "reason": "Looks good"},
            headers=as_("ben"),
        )
        assert dec.status_code == 200, dec.text
        assert dec.json()["applied"] is True
        pub_id = dec.json()["request"]["applied_calc_id"]

        # 5. Disable `calculators.user_authoring` -> Ana cannot create new custom calculators,
        #    but CAN still instantiate the approved division calculator into a room!
        _sql("update feature_flag set default_enabled = false where feature_key = 'calculators.user_authoring'")
        from edge_api.routes.features import invalidate_feature_cache

        invalidate_feature_cache()

        assert client.post("/api/calculators", json={"document": _custom_doc("Blocked")}, headers=as_("ana")).status_code == 403

        room = client.post(
            "/api/spaces",
            json={"kind": "private", "name": "Calc Flag Test Room", "members": []},
            headers=as_("ana"),
        ).json()["space_id"]
        inst = client.post(
            f"/api/calculators/{pub_id}/instantiate",
            json={"space_id": room},
            headers=as_("ana"),
        )
        assert inst.status_code == 201, inst.text
    finally:
        _sql("delete from principal_role where principal_id = 'ben' and role = 'platform_admin'")
        _sql("update feature_flag set default_enabled = true, kill_switched = false where feature_key in ('calculators', 'calculators.agents', 'calculators.user_authoring')")
        from edge_api.routes.features import invalidate_feature_cache

        invalidate_feature_cache()
