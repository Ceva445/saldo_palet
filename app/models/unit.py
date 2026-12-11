from sqlalchemy import Boolean, Column, String
from sqlalchemy.orm import relationship

from app.models.base import BaseModel, TimestampMixin, UUIDMixin

# Units that get their own line in the dashboard receipt/release forms (in this
# order). The seed creates any that are missing; every other unit is entered on
# the "Inne" line.
STANDARD_UNITS = ("EUR", "euro uszkodzone", "jednorazowe", "palety LM", "Stojak")


class Unit(BaseModel, UUIDMixin, TimestampMixin):
    __tablename__ = "units"

    name = Column(
        String(100), 
        nullable=False,
        unique=True,)

    pallets = relationship(
        "Pallet",
        back_populates="unit",
    )

    transactions = relationship(
        "Transaction",
        back_populates="unit",
    )