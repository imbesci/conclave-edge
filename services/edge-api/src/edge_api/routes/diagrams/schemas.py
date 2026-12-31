from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class CreateDiagramBody(BaseModel):
    template_id: str | None = Field(default=None, max_length=64)
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    document: dict[str, Any] | None = None
    post_message: bool = True


class SaveDiagramVersionBody(BaseModel):
    document: dict[str, Any] | None = None
    elements: list[dict[str, Any]] | None = None
    app_state: dict[str, Any] | None = None
    title: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    note: str = Field(default="", max_length=500)
    post_message: bool = False
    base_version: int | None = Field(default=None, ge=1)
    overwrite_newer: bool = False
    restore_version: bool = False
    sender_client_id: str | None = Field(default=None, max_length=64)
