"""Scenario models & governed Calculator Library APIs: templates, room calculators, personal/shared library,
Temporal promotion approvals, validation, and live-formula Excel export."""

from __future__ import annotations

import re

from fastapi import APIRouter, HTTPException

from edge_api.deps import _ART_ID_RE
from edge_api.routes.features import effective_features_for

router = APIRouter()


_CALC_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{3,80}$")


_PROMO_ID_RE = re.compile(r"^cpr_[a-zA-Z0-9_-]{4,64}$")


_SCEN_CHK = {"scenario_id": (_ART_ID_RE, 404, "calculator not found")}


_CALC_CHK = {"calc_id": (_CALC_ID_RE, 404, "calculator not found")}


_PROMO_CHK = {"request_id": (_PROMO_ID_RE, 404, "promotion request not found")}


async def _require_user_authoring(user: str, space_id: str | None = None) -> None:
    if not (await effective_features_for(user, space_id=space_id)).get("calculators", True):
        raise HTTPException(403, "Calculators are disabled by feature flag policy.")
