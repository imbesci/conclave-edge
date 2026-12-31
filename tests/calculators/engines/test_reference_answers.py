from __future__ import annotations

import copy

from session_svc.calculators.model.normalising import load, normalise

from tests.calculators.engines.helpers import close, in_browser, plain


def test_both_engines_give_the_reference_answers(cases):
    models, wanted = [], []
    for case in cases["expressions"]:
        doc = copy.deepcopy(cases["context"])
        doc["formulas"].append({"name": "answer", "formula": case[0]})
        models.append((load(normalise({**doc, "outputs": ["answer"]})[0]), [{}]))
        wanted.append([{"answer": case[1]}])
    for case in cases["documents"]:
        models.append((load(normalise(case["document"])[0]), [r["values"] for r in case["runs"]]))
        wanted.append([r["expect"] for r in case["runs"]])
    for (model, runs), want, got in zip(models, wanted, in_browser(models), strict=True):
        for values, expect, found in zip(runs, want, got, strict=True):
            here = model.run(model.read_values(values)).values
            for name, answer in expect.items():
                about = (model.formulas[name]["formula"], values)
                assert close(plain(here[name]), answer), ("server", about, here[name], answer)
                assert close(found["values"][name], answer), ("browser", about, found["values"][name], answer)
