"""Edge API integration tests for scenarios: templates, version saving, Excel live export, and governance."""

from __future__ import annotations

import io
import math
import os

import duke_sheets
import psycopg
import pytest
from openpyxl import load_workbook
from session_svc import scenario_templates
from session_svc.scenario_model import load


def as_(who: str) -> dict[str, str]:
    return {"X-Conclave-User": who}


def test_all_built_in_templates_recalculate_identically_in_excel():
    """Every shipped template renders to .xlsx and recalculates to the same numbers in duke-sheets."""
    from edge_api.scenario_workbook import render
    from session_svc.scenario_xlsx import workbook

    tpls = scenario_templates.list_templates()
    assert len(tpls) == 4
    for tpl in tpls:
        model = load(tpl["document"])
        data = render(workbook(model, {}))
        shown = load_workbook(io.BytesIO(data), data_only=True)
        raw = load_workbook(io.BytesIO(data), data_only=False)
        calc = duke_sheets.Workbook.from_bytes(data)
        calc.calculate()

        formula_count = 0
        for idx, name in enumerate(raw.sheetnames):
            ds = calc.get_sheet(idx)
            for row in raw[name].iter_rows():
                for cell in row:
                    if cell.data_type == "f":
                        formula_count += 1
                        expected = shown[name][cell.coordinate].value
                        got = ds.get_calculated_value(cell.coordinate)
                        if isinstance(expected, bool):
                            assert got.as_boolean() is expected, (tpl["template_id"], name, cell.coordinate)
                        elif isinstance(expected, str) or expected is None:
                            assert (got.as_text() or "") == (expected or ""), (tpl["template_id"], name, cell.coordinate)
                        else:
                            assert got.is_number and math.isclose(expected, got.as_number(), rel_tol=1e-6, abs_tol=1e-6), (
                                tpl["template_id"],
                                name,
                                cell.coordinate,
                                expected,
                                str(got),
                            )
        assert formula_count > 10, tpl["template_id"]


def test_edge_scenarios_end_to_end_and_excel_export_governance(client, stack):
    # Create a private room with Ana and Ben
    room_r = client.post(
        "/api/spaces",
        json={"kind": "private", "name": "Scenario Edge Room", "members": ["ben"]},
        headers=as_("ana"),
    )
    assert room_r.status_code == 201, room_r.text
    space_id = room_r.json()["space_id"]

    # 1. Templates list works for signed-in user
    tpls = client.get("/api/scenarios/templates", headers=as_("ana"))
    assert tpls.status_code == 200
    assert len(tpls.json()) == 4

    # 2. Ana starts a calculator from a template
    created = client.post(
        f"/api/spaces/{space_id}/scenarios",
        json={"template_id": "buyout-irr", "title": "Northwind LBO Model"},
        headers=as_("ana"),
    )
    assert created.status_code == 201, created.text
    v1 = created.json()
    assert v1["version"] == 1 and v1["title"] == "Northwind LBO Model"

    # 3. Appears in room list and user's global scenario list
    room_list = client.get(f"/api/spaces/{space_id}/scenarios", headers=as_("ben")).json()
    assert any(x["scenario_id"] == v1["scenario_id"] for x in room_list)
    all_list = client.get("/api/scenarios", headers=as_("ben")).json()
    assert any(x["scenario_id"] == v1["scenario_id"] for x in all_list)

    # 4. Non-member (Chloe) gets 404, never 403
    assert client.get(f"/api/scenarios/{v1['scenario_id']}", headers=as_("chloe")).status_code == 404
    assert client.post(f"/api/scenarios/{v1['scenario_id']}/export-excel", json={}, headers=as_("chloe")).status_code == 404

    # 5. Ben saves a custom case -> v2 recording Ben
    v2_r = client.post(
        f"/api/scenarios/{v1['scenario_id']}/versions",
        json={
            "cases": [*v1["document"]["cases"], {"name": "Base +1x exit", "values": {"exit_multiple": 11.0}}],
            "note": "Added +1x exit case",
        },
        headers=as_("ben"),
    )
    assert v2_r.status_code == 201, v2_r.text
    v2 = v2_r.json()
    assert v2["version"] == 2 and v2["saved_by"] == "ben"

    # 6. Export to Excel with live slider override -> streams .xlsx download AND saves artifact into room!
    exp_r = client.post(
        f"/api/scenarios/{v2['scenario_id']}/export-excel",
        json={"values": {"exit_multiple": 11.5}, "note": "Exit at 11.5x"},
        headers=as_("ana"),
    )
    assert exp_r.status_code == 200, exp_r.text
    assert "spreadsheetml" in exp_r.headers["content-type"]
    assert exp_r.headers.get("x-conclave-saved") == "true"
    assert "x-conclave-save-reason" not in exp_r.headers
    saved_art_id = exp_r.headers.get("x-conclave-artifact-id")
    assert saved_art_id and saved_art_id.startswith("art_")
    assert exp_r.content[:2] == b"PK"  # valid zip/.xlsx

    dl = client.get(f"/api/artifacts/{saved_art_id}", headers=as_("ben"))
    assert dl.status_code == 200
    assert dl.content == exp_r.content

    # Verify live formulas recalculate in duke_sheets and Inputs reflects the override (11.5)
    wb = load_workbook(io.BytesIO(dl.content), data_only=False)
    assert "Summary" in wb.sheetnames and "Inputs" in wb.sheetnames and "Workings" in wb.sheetnames
    calc = duke_sheets.Workbook.from_bytes(dl.content)
    calc.calculate()
    irr_val = calc.get_sheet(0).get_calculated_value("B5")
    assert irr_val.is_number and irr_val.as_number() > 0.15

    # Non-member cannot download the exported Excel file either
    assert client.get(f"/api/artifacts/{saved_art_id}", headers=as_("chloe")).status_code == 404

    # 7. Labelled scenario export keeps its labels: create a deal-falcon tainted scenario in Ana's personal room,
    #    and verify exported Excel file carries the same label.
    core, sess, pol = stack["core"], stack["session"], stack["policy"]
    lbl_falcon = core.post(f"{pol}/v1/labels:intern", json={"all_of": ["deal-falcon"], "any_of": []}).json()["label_id"]
    # Ensure personal_ana exists
    spaces_ana = client.get("/api/spaces", headers=as_("ana")).json()
    p_ana = next(s["space_id"] for s in spaces_ana if s["kind"] == "personal")
    core.post(
        f"{sess}/v1/agent-definitions",
        json={"role": "lead", "version": 2, "tools": ["scenarios.*", "store1.*", "artifacts.*"]},
    ).raise_for_status()
    tid = core.post(
        f"{sess}/v1/tasks",
        json={"space_id": p_ana, "requested_by": "ana", "agent_role": "lead"},
    ).json()["task_id"]
    core.post(
        f"{sess}/v1/tasks/{tid}/reads",
        json={"server": "store1", "items": [{"label_id": lbl_falcon, "object_ref": "deal-falcon-val", "evidence": {}}]},
    ).raise_for_status()
    tpl = scenario_templates.get_template("covenant-headroom")
    sc_falcon = core.post(f"{sess}/v1/tasks/{tid}/scenarios", json={"document": tpl["document"]}).json()
    assert lbl_falcon in sc_falcon["label_ids"]

    exp_f = client.post(
        f"/api/scenarios/{sc_falcon['scenario_id']}/export-excel",
        json={"values": {"ebitda_change": -15}},
        headers=as_("ana"),
    )
    assert exp_f.status_code == 200, exp_f.text
    assert exp_f.headers.get("x-conclave-saved") == "true"
    falcon_art_id = exp_f.headers.get("x-conclave-artifact-id")
    assert falcon_art_id
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"]) as conn:
        row = conn.execute("select label_ids from artifact where artifact_id = %s", (falcon_art_id,)).fetchone()
    assert row and lbl_falcon in row[0]


def test_scenario_excel_export_downloads_with_reason_and_audit_on_late_joiner_and_archived_room(client, monkeypatch):
    """When a late joiner or archived room prevents saving into the room, Excel export still streams a valid
    live-formula download with one plain-English reason header, tells the person before they click, keeps
    identical access checks, and writes the same scenario_export audit entry."""
    # 1. Late joiner in private room
    sid = client.post(
        "/api/spaces",
        json={"name": "Late Joiner Calc Export", "members": ["ben"]},
        headers=as_("ana"),
    ).json()["space_id"]
    sc_id = client.post(
        f"/api/spaces/{sid}/scenarios",
        json={"template_id": "rate-shock", "title": "Pre-Join Rate Model"},
        headers=as_("ana"),
    ).json()["scenario_id"]

    before = client.get(f"/api/scenarios/{sc_id}", headers=as_("ana")).json()
    assert before["can_save_export"] is True and before["export_save_reason"] == ""

    client.post(f"/api/spaces/{sid}/members", json={"principal_id": "chloe"}, headers=as_("ana")).raise_for_status()

    # Known before clicking
    after = client.get(f"/api/scenarios/{sc_id}", headers=as_("ana")).json()
    assert after["can_save_export"] is False
    expected_late = "Someone joined this room after this calculator was created, so the Excel file can't be saved in the room."
    assert after["export_save_reason"] == expected_late

    # Late joiner cannot export (404)
    assert client.post(f"/api/scenarios/{sc_id}/export-excel", json={"values": {}}, headers=as_("chloe")).status_code == 404

    # Earlier member downloads valid live-formula .xlsx with plain reason + audit entry
    exp = client.post(f"/api/scenarios/{sc_id}/export-excel", json={"values": {"rate_shock": 250}}, headers=as_("ana"))
    assert exp.status_code == 200, exp.text
    assert "spreadsheetml" in exp.headers["content-type"]
    assert exp.headers.get("x-conclave-saved") == "false"
    assert "x-conclave-artifact-id" not in exp.headers
    assert exp.headers.get("x-conclave-save-reason") == expected_late
    assert exp.content[:2] == b"PK"
    calc = duke_sheets.Workbook.from_bytes(exp.content)
    calc.calculate()
    assert calc.get_sheet(0).get_calculated_value("B5").is_number

    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"]) as conn:
        audit_cnt = conn.execute(
            """select count(*) from audit_event
               where stream = 'scenario_export'
                 and record->>'scenario_id' = %s
                 and record->>'exported_by' = 'ana'
                 and record->>'artifact_id' is null""",
            (sc_id,),
        ).fetchone()[0]
    assert audit_cnt >= 1

    # 2. Race fallback: even if plan returned can_save=True before a concurrent join made save fail 409,
    #    edge still returns 200 OK .xlsx download with X-Conclave-Saved: false and plain reason!
    from edge_api import deps as edge_deps

    real_core = edge_deps.svc.core

    async def racing_core(method, path, **kw):
        res = await real_core(method, path, **kw)
        if path.endswith("/workbook-plan"):
            res = {**res, "can_save": True, "save_reason": ""}
        return res

    monkeypatch.setattr(edge_deps.svc, "core", racing_core)
    raced = client.post(f"/api/scenarios/{sc_id}/export-excel", json={"values": {}}, headers=as_("ana"))
    assert raced.status_code == 200, raced.text
    assert raced.headers.get("x-conclave-saved") == "false"
    assert "x-conclave-artifact-id" not in raced.headers
    assert "Someone joined this room" in (raced.headers.get("x-conclave-save-reason") or "")
    assert "Download it instead" not in (raced.headers.get("x-conclave-save-reason") or "")
    assert raced.content[:2] == b"PK"
    monkeypatch.undo()

    # 3. Archived personal room: pre-click reason, valid .xlsx download, audit entry, read-only edit flag.
    client.post("/api/personal/sessions", json={"name": "Keep Active Calc"}, headers=as_("ana")).raise_for_status()
    arch_space = client.post(
        "/api/personal/sessions", json={"name": "Archive Calc Space"}, headers=as_("ana")
    ).json()["space_id"]
    arch_sc = client.post(
        f"/api/spaces/{arch_space}/scenarios",
        json={"template_id": "rate-shock", "title": "Archived Rate Model"},
        headers=as_("ana"),
    ).json()["scenario_id"]
    client.patch(f"/api/spaces/{arch_space}", json={"archived": True}, headers=as_("ana")).raise_for_status()

    arch_det = client.get(f"/api/scenarios/{arch_sc}", headers=as_("ana")).json()
    expected_arch = "This room is archived, so the Excel file can't be saved in the room."
    assert arch_det["archived"] is True and arch_det["can_edit"] is False
    assert arch_det["can_save_export"] is False and arch_det["export_save_reason"] == expected_arch

    arch_exp = client.post(f"/api/scenarios/{arch_sc}/export-excel", json={"values": {}}, headers=as_("ana"))
    assert arch_exp.status_code == 200, arch_exp.text
    assert arch_exp.headers.get("x-conclave-saved") == "false"
    assert "x-conclave-artifact-id" not in arch_exp.headers
    assert arch_exp.headers.get("x-conclave-save-reason") == expected_arch
    assert arch_exp.content[:2] == b"PK"
    with psycopg.connect(os.environ["CONCLAVE_APP_DB_URL"]) as conn:
        arch_cnt = conn.execute(
            """select count(*) from audit_event
               where stream = 'scenario_export'
                 and record->>'scenario_id' = %s
                 and record->>'exported_by' = 'ana'""",
            (arch_sc,),
        ).fetchone()[0]
    assert arch_cnt >= 1


def test_edge_passes_base_version_overwrite_newer_and_409_conflict_body(client):
    room_r = client.post(
        "/api/spaces",
        json={"kind": "private", "name": "Conflict Edge Room", "members": ["ben"]},
        headers=as_("ana"),
    )
    assert room_r.status_code == 201, room_r.text
    space_id = room_r.json()["space_id"]

    v1 = client.post(
        f"/api/spaces/{space_id}/scenarios",
        json={"template_id": "rate-shock", "title": "Edge Conflict Calc"},
        headers=as_("ana"),
    ).json()
    v2_r = client.post(
        f"/api/scenarios/{v1['scenario_id']}/versions",
        json={"defaults": {"rate_shock": 100}, "base_version": 1},
        headers=as_("ben"),
    )
    assert v2_r.status_code == 201 and v2_r.json()["version"] == 2

    # Stale base_version=1 must reach core and edge must pass through the full 409 JSON detail.
    conflict = client.post(
        f"/api/scenarios/{v1['scenario_id']}/versions",
        json={"defaults": {"rate_shock": 200}, "base_version": 1},
        headers=as_("ana"),
    )
    assert conflict.status_code == 409, conflict.text
    detail = conflict.json()["detail"]
    assert detail["code"] == "newer_version"
    assert detail["version"] == 2
    assert detail["saved_by"]
    assert detail["saved_at"]
    assert "saved version 2 while you were editing." in detail["message"]

    # overwrite_newer=True reaches core and saves v3.
    v3_r = client.post(
        f"/api/scenarios/{v1['scenario_id']}/versions",
        json={"defaults": {"rate_shock": 200}, "base_version": 1, "overwrite_newer": True},
        headers=as_("ana"),
    )
    assert v3_r.status_code == 201 and v3_r.json()["version"] == 3


@pytest.mark.parametrize("what", ["scenarios", "diagrams"])
def test_the_list_across_rooms_asks_core_once(monkeypatch, what):
    import asyncio

    from edge_api.routes import diagrams

    asked = []

    async def core(method, path, **kw):
        asked.append((method, path, kw["params"]))
        return []

    monkeypatch.setattr(diagrams.svc, "core", core)
    asyncio.run(diagrams.list_my_space_resources(what, "ana", q="lbo", limit=999))
    asyncio.run(diagrams.list_my_space_resources(what, "ana"))
    assert asked == [
        ("GET", f"/v1/{what}", {"viewer": "ana", "limit": 200, "q": "lbo"}),
        ("GET", f"/v1/{what}", {"viewer": "ana", "limit": 100}),
    ]


def test_edge_remove_room_calculator(client):
    room_r = client.post(
        "/api/spaces",
        json={"kind": "private", "name": "Remove Calc Edge Room", "members": ["ben"]},
        headers=as_("ana"),
    )
    assert room_r.status_code == 201, room_r.text
    space_id = room_r.json()["space_id"]

    v1 = client.post(
        f"/api/spaces/{space_id}/scenarios",
        json={"template_id": "rate-shock", "title": "Edge Removable Calc"},
        headers=as_("ana"),
    ).json()
    v2 = client.post(
        f"/api/scenarios/{v1['scenario_id']}/versions",
        json={"defaults": {"rate_shock": 50}, "note": "v2"},
        headers=as_("ben"),
    ).json()

    assert client.get(f"/api/scenarios/{v2['scenario_id']}", headers=as_("ana")).json()["can_remove"] is True
    assert client.get(f"/api/scenarios/{v2['scenario_id']}", headers=as_("ben")).json()["can_remove"] is False

    # Outsider gets 404; non-owner peer gets 403.
    assert client.delete(f"/api/scenarios/{v2['scenario_id']}", headers=as_("chloe")).status_code == 404
    assert client.delete(f"/api/scenarios/{v2['scenario_id']}", headers=as_("ben")).status_code == 403

    # Creator / room owner removes it via Edge API.
    rm = client.delete(f"/api/scenarios/{v2['scenario_id']}", headers=as_("ana"))
    assert rm.status_code == 200, rm.text
    assert rm.json()["removed"] is True
    assert rm.json()["versions_removed"] == 2

    # Disappears from detail, room scenario list, global list, and room artifacts list.
    assert client.get(f"/api/scenarios/{v2['scenario_id']}", headers=as_("ana")).status_code == 404
    assert not any(
        x["series_id"] == v1["series_id"]
        for x in client.get(f"/api/spaces/{space_id}/scenarios", headers=as_("ana")).json()
    )
    assert not any(
        x["series_id"] == v1["series_id"]
        for x in client.get("/api/scenarios", headers=as_("ana")).json()
    )
    assert not any(
        a["series_id"] == v1["series_id"]
        for a in client.get(f"/api/spaces/{space_id}/artifacts", headers=as_("ana")).json()
    )
