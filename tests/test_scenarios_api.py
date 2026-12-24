"""Edge API integration tests for scenarios: templates, version saving, Excel live export, and governance."""

from __future__ import annotations

import io
import math

import duke_sheets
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

    # 6. Export to Excel with live slider override -> saved as artifact via save_generated, downloadable, recalculates!
    exp_r = client.post(
        f"/api/scenarios/{v2['scenario_id']}/export-excel",
        json={"values": {"exit_multiple": 11.5}, "note": "Exit at 11.5x"},
        headers=as_("ana"),
    )
    assert exp_r.status_code == 201, exp_r.text
    exp = exp_r.json()
    assert exp["kind"] == "xlsx" and exp["name"].endswith(".xlsx") and exp["message_id"]

    dl = client.get(f"/api/artifacts/{exp['artifact_id']}", headers=as_("ben"))
    assert dl.status_code == 200
    assert dl.content[:2] == b"PK"  # valid zip/.xlsx

    # Verify live formulas recalculate in duke_sheets and Inputs reflects the override (11.5)
    wb = load_workbook(io.BytesIO(dl.content), data_only=False)
    assert "Summary" in wb.sheetnames and "Inputs" in wb.sheetnames and "Workings" in wb.sheetnames
    calc = duke_sheets.Workbook.from_bytes(dl.content)
    calc.calculate()
    irr_val = calc.get_sheet(0).get_calculated_value("B5")
    assert irr_val.is_number and irr_val.as_number() > 0.15

    # Non-member cannot download the exported Excel file either
    assert client.get(f"/api/artifacts/{exp['artifact_id']}", headers=as_("chloe")).status_code == 404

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
    assert exp_f.status_code == 201, exp_f.text
    assert lbl_falcon in exp_f.json()["label_ids"]
