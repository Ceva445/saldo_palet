from datetime import date as DateType
from uuid import UUID

from pydantic import BaseModel, Field


class TransactionCreate(BaseModel):
    type: str

    supplier_uuid: UUID
    area_uuid: UUID
    unit_uuid: UUID

    quantity: int
    comment: str | None = None
    # User-selected operation date; defaults to today on the server if omitted.
    date: DateType | None = None


class TransactionBatchLine(BaseModel):
    unit_uuid: UUID
    quantity: int
    comment: str | None = None


class TransactionBatchCreate(BaseModel):
    """Several units for one area, supplier and date, saved all-or-nothing."""

    type: str

    supplier_uuid: UUID
    area_uuid: UUID
    date: DateType | None = None

    lines: list[TransactionBatchLine] = Field(min_length=1)


class TransactionResponse(BaseModel):
    uuid: UUID

    type: str

    supplier_uuid: UUID
    area_uuid: UUID
    unit_uuid: UUID
    user_uuid: UUID

    quantity: int
    comment: str | None

    model_config = {
        "from_attributes": True
    }