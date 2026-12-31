"""Numbers and formulas that do not fit in the unbroken row or column of formulas they are in."""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator
from functools import cached_property

from edge_api.office.workbook_check.cells import _coord, _strip_strings
from edge_api.office.workbook_check.findings import FindingList
from edge_api.office.workbook_check.headings import is_header_row, is_side_of_table, is_top_of_table
from edge_api.office.workbook_check.limits import _PURE_FIXED_LINK_RE, _SUMMARY_START_RE
from edge_api.office.workbook_check.references import Reference, _r1c1_signature
from edge_api.office.workbook_check.workbook import Cell, Sheet, Workbook

_SHORTEST_RUN = 4


def _is_summary(formula: str) -> bool:
    return _SUMMARY_START_RE.match(formula) is not None


def _unbroken(positions: Iterable[int]) -> Iterator[range]:
    """The stretches of positions that follow each other and are long enough to have a pattern."""
    start = end = None
    for position in [*sorted(positions), None]:
        if position is not None and position == end:
            end += 1
            continue
        if start is not None and end - start >= _SHORTEST_RUN:
            yield range(start, end)
        if position is not None:
            start, end = position, position + 1


def check_formula_runs(book: Workbook, findings: FindingList) -> None:
    for sheet in book.sheets.values():
        rows_in_col: dict[int, list[int]] = defaultdict(list)
        cols_in_row: dict[int, list[int]] = defaultdict(list)
        numbers = {cell for cell in sheet.typed if sheet.has_typed_number(*cell)}
        for row, col in {*sheet.formulas, *numbers}:
            rows_in_col[col].append(row)
            cols_in_row[row].append(col)
        for col, rows in rows_in_col.items():
            for run in _unbroken(rows):
                FormulaRun(book, sheet, [(row, col) for row in run], is_along_row=False).check(findings)
        for row, cols in cols_in_row.items():
            for run in _unbroken(cols):
                FormulaRun(book, sheet, [(row, col) for col in run], is_along_row=True).check(findings)


class FormulaRun:
    """Cells next to each other in a row or a column that all hold a number or a formula."""

    def __init__(self, book: Workbook, sheet: Sheet, cells: list[Cell], *, is_along_row: bool) -> None:
        self.book = book
        self.sheet = sheet
        self.is_along_row = is_along_row
        self.cells = self._without_totals_at_the_end(cells)
        self.formula_cells = [cell for cell in self.cells if cell in sheet.formulas]

    @cached_property
    def patterns(self) -> dict[Cell, str]:
        return {cell: _r1c1_signature(self.sheet.formulas[cell], *cell) for cell in self.formula_cells}

    @cached_property
    def pattern(self) -> str:
        """The pattern that most of the formulas have."""
        return Counter(self.patterns.values()).most_common(1)[0][0]

    @cached_property
    def pattern_cells(self) -> list[Cell]:
        return [cell for cell in self.formula_cells if self.patterns[cell] == self.pattern]

    @property
    def pattern_formula(self) -> str:
        return self.sheet.formulas[self.pattern_cells[0]]

    def _without_totals_at_the_end(self, cells: list[Cell]) -> list[Cell]:
        formulas = self.sheet.formulas
        others = [cell for cell in cells if cell in formulas and not _is_summary(formulas[cell])]
        while len(cells) >= _SHORTEST_RUN and _is_summary(formulas.get(cells[-1], "")) and len(others) >= 2:
            cells = cells[:-1]
        return cells

    @property
    def _share_with_pattern(self) -> float:
        return len(self.pattern_cells) / len(self.formula_cells)

    def check(self, findings: FindingList) -> None:
        if len(self.cells) < _SHORTEST_RUN or len(self.formula_cells) < 3:
            return
        if len(self.pattern_cells) < 3:
            return
        self._check_typed_over(findings)
        self._check_pattern_breaks(findings)

    def _references(self, cell: Cell) -> list[Reference]:
        return self.book.references(self.sheet.name, cell)

    def _check_typed_over(self, findings: FindingList) -> None:
        if self._share_with_pattern < 0.6 or _PURE_FIXED_LINK_RE.match(self.pattern_formula):
            return
        first_formula = self.cells.index(self.formula_cells[0])
        block_start = first_formula if first_formula >= 2 else 0
        if len(self.formula_cells) / (len(self.cells) - block_start) < 0.6:
            return
        block = f"{_coord(*self.cells[block_start])} to {_coord(*self.cells[-1])}"
        for position in range(block_start, len(self.cells)):
            cell = self.cells[position]
            is_number = cell not in self.sheet.formulas
            if is_number and self._has_formulas_around(position) and not self._starts_the_run(position):
                label = _coord(*cell)
                message = f"{label} is a typed number, but {block} are formulas."
                findings.add("typed_over", "high", self.sheet.name, label, message)

    def _has_formulas_around(self, position: int) -> bool:
        """Formulas on both sides, or on the only side there is if the run has enough of them."""
        cells, formulas = self.cells, self.sheet.formulas
        if position == 0 or position == len(cells) - 1:
            neighbour = cells[1] if position == 0 else cells[-2]
            return neighbour in formulas and len(self.formula_cells) >= 4
        cell = cells[position]
        return self.formula_cells[0] < cell < self.formula_cells[-1]

    def _starts_the_run(self, position: int) -> bool:
        """Whether this number is a proper start: an opening value, or a heading of the row or column."""
        if position != 0:
            return False
        cell = self.cells[0]
        if self.cells[1] in self.sheet.formulas and self._is_opening_value(cell, self.cells[1]):
            return True
        if self.is_along_row:
            return is_side_of_table(self.sheet, *cell)
        return is_header_row(self.sheet, cell[0]) or is_top_of_table(self.sheet, *cell)

    def _is_opening_value(self, cell: Cell, next_cell: Cell) -> bool:
        """Whether a plain number at the start of a period run seeds a same-row or cross-row roll-forward."""
        name = self.sheet.name
        next_refs = self._references(next_cell)
        if any(ref.covers(name, *cell) for ref in next_refs):
            return True
        if not any(self._is_beside(ref, cell) for ref in next_refs):
            return False
        across = 1 if self.is_along_row else 0
        return any(
            other[across] == cell[across] and any(ref.covers(name, *cell) for ref in self._references(other))
            for other in self.sheet.formulas
        )

    def _is_beside(self, ref: Reference, cell: Cell) -> bool:
        """Whether the reference is to the same period: the column in a row, or the row in a column."""
        if self.is_along_row:
            return ref.covers_col(self.sheet.name, cell[1])
        return ref.covers_row(self.sheet.name, cell[0])

    def _check_pattern_breaks(self, findings: FindingList) -> None:
        cells = self.formula_cells
        if len(cells) < 4 or self._share_with_pattern < 0.7:
            return
        for position, cell in enumerate(cells):
            if self.patterns[cell] == self.pattern or self._may_differ(position, cell):
                continue
            label = _coord(*cell)
            message = f"{label} breaks the formula pattern of {_coord(*cells[0])} to {_coord(*cells[-1])}."
            findings.add("pattern_break", "medium", self.sheet.name, label, message)

    def _may_differ(self, position: int, cell: Cell) -> bool:
        formula = self.sheet.formulas[cell]
        are_totals = _is_summary(self.pattern_formula)
        is_at_an_end = position in (0, len(self.formula_cells) - 1)
        if is_at_an_end and _is_summary(formula) and not are_totals:
            return True
        if position == 0 and self._may_differ_at_start(cell, are_totals):
            return True
        return self.is_along_row and are_totals and self._is_ratio_of_totals(cell, formula)

    def _may_differ_at_start(self, cell: Cell, are_totals: bool) -> bool:
        next_refs = self._references(self.formula_cells[1])
        if any(ref.covers(self.sheet.name, *cell) for ref in next_refs):
            return True
        looks_back = ("C[-1]" if self.is_along_row else "R[-1]") in self.pattern
        if looks_back and any(self._is_beside(ref, cell) for ref in next_refs):
            return True
        return are_totals and self._starts_running_total(cell, next_refs)

    def _starts_running_total(self, cell: Cell, next_refs: list[Reference]) -> bool:
        """Whether the cell is `=B2` and the next one totals from there on: `=SUM(B2:C2)`."""
        refs = self._references(cell)
        if len(refs) != 1:
            return False
        first = refs[0]
        is_same_period = first.first_col == cell[1] if self.is_along_row else first.first_row == cell[0]
        if first.size != 1 or not is_same_period:
            return False
        starts_there = [ref for ref in next_refs if ref.area[:3] == first.area[:3]]
        return any(ref.is_along_a_row if self.is_along_row else ref.is_down_a_column for ref in starts_there)

    def _is_ratio_of_totals(self, cell: Cell, formula: str) -> bool:
        if "/" not in _strip_strings(formula):
            return False
        row = cell[0]
        refs = self._references(cell)
        in_same_row = all(
            ref.sheet == self.sheet.name and ref.first_row == ref.last_row == row for ref in refs
        )
        return in_same_row and any(
            ref.first_col == ref.last_col and self.patterns.get((row, ref.first_col)) == self.pattern
            for ref in refs
        )
