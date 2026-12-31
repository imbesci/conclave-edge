from __future__ import annotations

from edge_api.office.workbook_check.arithmetic_checks import check_arithmetic
from edge_api.office.workbook_check.cell_checks import (
    check_circular_references,
    check_error_values,
    check_external_links,
)
from edge_api.office.workbook_check.cells import _preflight_ooxml
from edge_api.office.workbook_check.findings import FindingList, WorkbookReport
from edge_api.office.workbook_check.formula_runs import check_formula_runs
from edge_api.office.workbook_check.limits import MAX_FINDINGS
from edge_api.office.workbook_check.stale_values import check_stale_values
from edge_api.office.workbook_check.totals import check_totals
from edge_api.office.workbook_check.workbook import opened_workbook


def analyze_workbook(data: bytes) -> WorkbookReport:
    """Inspect an ``.xlsx`` workbook for formula, reference, hidden-data, and cached-value issues."""
    _preflight_ooxml(data)
    findings = FindingList()
    with opened_workbook(data) as book:
        check_error_values(book, findings)
        check_external_links(book, findings)
        circular = check_circular_references(book, findings)
        check_formula_runs(book, findings)
        check_totals(book, findings)
        check_arithmetic(book, findings)
        check_stale_values(book, findings, circular)
        found = findings.in_order(book.sheet_names)
        return WorkbookReport(
            findings=[finding.to_dict() for finding in found[:MAX_FINDINGS]],
            formulas=book.formula_count,
            sheets=book.sheet_count,
            truncated=book.truncated or len(found) > MAX_FINDINGS,
        )
