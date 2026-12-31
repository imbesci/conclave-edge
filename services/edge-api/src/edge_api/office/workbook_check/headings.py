"""Which numbers are headings: years, periods, on/off switches, and the sides of a table of results."""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field

from edge_api.office.workbook_check.cells import _is_number, _is_year_header, _parse_cell_ref
from edge_api.office.workbook_check.limits import _STEP_ONE_FORMULA_RE, _SWITCH_LABEL_RE
from edge_api.office.workbook_check.workbook import Sheet


@dataclass
class RowContents:
    texts: int = 0
    years: int = 0
    numbers: list[float] = field(default_factory=list)
    steps: int = 0
    formula_years: int = 0
    other_formulas: int = 0
    has_switch_label: bool = False


def _adds_one_to_the_left(formula: str, row: int, col: int) -> bool:
    match = _STEP_ONE_FORMULA_RE.match(formula)
    parsed = _parse_cell_ref(match.group(1)) if match else None
    return parsed is not None and parsed[3] == row and parsed[1] == col - 1


def _row_contents(sheet: Sheet, row: int) -> RowContents:
    found = RowContents()
    for col in sheet.cols_in_row.get(row, ()):
        formula = sheet.formulas.get((row, col))
        value = sheet.typed.get((row, col))
        if formula is not None:
            if _adds_one_to_the_left(formula, row, col):
                found.steps += 1
            elif _is_year_header(sheet.shown.get((row, col))):
                found.formula_years += 1
            else:
                found.other_formulas += 1
        elif isinstance(value, str) and value.strip():
            found.texts += 1
            found.has_switch_label |= col <= 2 and bool(_SWITCH_LABEL_RE.search(value))
        elif _is_year_header(value):
            found.years += 1
        elif _is_number(value):
            found.numbers.append(float(value))
    return found


def _are_whole(numbers: list[float], most: int) -> bool:
    return all(number.is_integer() and 0 <= number <= most for number in numbers)


def _count_up(numbers: list[float]) -> bool:
    return all(after - before == 1 for before, after in itertools.pairwise(numbers))


def is_header_row(sheet: Sheet, row: int) -> bool:
    found = _row_contents(sheet, row)
    numbers = found.numbers
    if found.other_formulas:
        return False
    if found.steps >= 2:
        starts_with_year = found.years >= 1 and not numbers
        starts_with_period = not found.years and len(numbers) == 1 and _are_whole(numbers, 10)
        if starts_with_year or starts_with_period:
            return True
    if found.formula_years >= 2 and not numbers:
        return True
    if found.steps or found.formula_years:
        return False
    if not numbers:
        return found.texts >= 2 or found.years >= 2
    if found.years:
        return False
    enough = 2 if found.texts else 3
    are_periods = len(numbers) >= enough and _are_whole(numbers, 100) and _count_up(numbers)
    are_switches = found.has_switch_label and len(numbers) >= 2 and _are_whole(numbers, 1)
    return are_periods or are_switches


def _typed_numbers_around(sheet: Sheet, row: int, col: int, down: int, right: int) -> list[tuple[int, int]]:
    """The unbroken line of typed numbers through this cell, in the direction (`down`, `right`)."""
    line = [(row, col)]
    for way in (-1, 1):
        at = (row + way * down, col + way * right)
        while sheet.has_typed_number(*at):
            line.append(at)
            at = (at[0] + way * down, at[1] + way * right)
    return line


def is_top_of_table(sheet: Sheet, row: int, col: int) -> bool:
    """Row of plain numbers forming the top axis of a 2D formula grid (e.g., sensitivity column headers)."""
    line = _typed_numbers_around(sheet, row, col, down=0, right=1)
    below = sum((r + 1, c) in sheet.formulas for r, c in line)
    above = sum((r - 1, c) in sheet.formulas for r, c in line)
    return len(line) >= 2 and below >= 2 and above == 0


def is_side_of_table(sheet: Sheet, row: int, col: int) -> bool:
    """Column of plain numbers forming the left axis or input column beside a 2D formula grid."""
    line = _typed_numbers_around(sheet, row, col, down=1, right=0)
    to_the_right = sum((r, c + 1) in sheet.formulas for r, c in line)
    to_the_left = sum((r, c - 1) in sheet.formulas for r, c in line)
    return len(line) >= 2 and to_the_right >= 2 and to_the_left == 0
