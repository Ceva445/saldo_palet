from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel


class StockReportItem(BaseModel):
    supplier_uuid: UUID
    supplier_name: str

    area_uuid: UUID
    area_name: str

    quantity: int


class TransactionReportItem(BaseModel):
    transaction_uuid: UUID

    type: str

    supplier_name: str
    area_name: str
    unit_name: str

    quantity: int

    created_at: str


class AddedTransaction(BaseModel):
    """A transaction as other systems read it (MONOLIT takes the day's ones)."""

    uuid: UUID
    # When it was entered ("Data_dodania") and the day the user gave ("Data").
    created_at: datetime
    operation_date: date
    # RECEIPT (IN), ISSUE (OUT) or CORRECTION (signed)
    type: str
    quantity: int
    unit: str
    area: str
    supplier: str
