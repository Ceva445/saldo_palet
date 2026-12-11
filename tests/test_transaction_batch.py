from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.pallet import Pallet
from app.models.transaction import Transaction
from app.models.unit import STANDARD_UNITS, Unit
from app.repositories.area_repo import AreaRepository
from app.repositories.supplier_repo import SupplierRepository
from app.repositories.unit_repo import UnitRepository
from scripts.seed_data import seed_units
from tests.test_permissions import as_role


async def make_masterdata(session, units=2):
    supplier = await SupplierRepository(session).create_one({"name": "S1"})
    area = await AreaRepository(session).create_one({"name": "A1"})
    unit_list = [
        await UnitRepository(session).create_one({"name": f"U{i}"})
        for i in range(units)
    ]
    await session.commit()
    return supplier, area, unit_list


def batch(t_type, supplier, area, lines):
    return {
        "type": t_type,
        "supplier_uuid": str(supplier.uuid),
        "area_uuid": str(area.uuid),
        "date": "2026-12-10",
        "lines": lines,
    }


class TestTransactionBatch:
    @pytest.mark.asyncio
    async def test_receipt_saves_one_transaction_per_line(self, client, session):
        supplier, area, (u1, u2) = await make_masterdata(session)

        res = await client.post(
            "/transactions/batch",
            json=batch(
                "RECEIPT",
                supplier,
                area,
                [
                    {"unit_uuid": str(u1.uuid), "quantity": 5, "comment": "a"},
                    {"unit_uuid": str(u2.uuid), "quantity": 3},
                ],
            ),
        )
        assert res.status_code == 200, res.text

        rows = (await session.execute(select(Transaction))).scalars().all()
        assert sorted(
            (str(r.unit_uuid), r.quantity, r.comment) for r in rows
        ) == sorted([(str(u1.uuid), 5, "a"), (str(u2.uuid), 3, None)])
        assert all(str(r.operation_date) == "2026-12-10" for r in rows)
        stock = {
            str(p.unit_uuid): p.quantity
            for p in (await session.execute(select(Pallet))).scalars()
        }
        # Receiving means we owe the supplier pallets: the balance goes down.
        assert stock == {str(u1.uuid): -5, str(u2.uuid): -3}

    @pytest.mark.asyncio
    async def test_issue_raises_the_balance(self, client, session):
        supplier, area, (u1,) = await make_masterdata(session, units=1)
        res = await client.post(
            "/transactions/batch",
            json=batch(
                "ISSUE", supplier, area, [{"unit_uuid": str(u1.uuid), "quantity": 4}]
            ),
        )
        assert res.status_code == 200, res.text
        pallet = (await session.execute(select(Pallet))).scalar_one()
        assert pallet.quantity == 4

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("quantities", "same_unit"),
        [((5, 0), False), ((5, -2), False), ((1, 2), True)],
    )
    async def test_bad_line_saves_nothing(self, client, session, quantities, same_unit):
        supplier, area, (u1, u2) = await make_masterdata(session)
        second = u1 if same_unit else u2
        res = await client.post(
            "/transactions/batch",
            json=batch(
                "RECEIPT",
                supplier,
                area,
                [
                    {"unit_uuid": str(u1.uuid), "quantity": quantities[0]},
                    {"unit_uuid": str(second.uuid), "quantity": quantities[1]},
                ],
            ),
        )
        assert res.status_code == 400
        assert (await session.execute(select(Transaction))).first() is None

    @pytest.mark.asyncio
    async def test_empty_lines_rejected(self, client, session):
        supplier, area, _ = await make_masterdata(session, units=0)
        res = await client.post(
            "/transactions/batch", json=batch("RECEIPT", supplier, area, [])
        )
        assert res.status_code == 422

    @pytest.mark.asyncio
    async def test_correction_not_allowed_in_batch(self, client, session):
        supplier, area, (u1,) = await make_masterdata(session, units=1)
        res = await client.post(
            "/transactions/batch",
            json=batch(
                "CORRECTION",
                supplier,
                area,
                [{"unit_uuid": str(u1.uuid), "quantity": 1}],
            ),
        )
        assert res.status_code == 400

    @pytest.mark.asyncio
    async def test_viewer_cannot_post_batch(self, client):
        as_role("viewer")
        res = await client.post(
            "/transactions/batch",
            json={
                "type": "ISSUE",
                "supplier_uuid": str(uuid4()),
                "area_uuid": str(uuid4()),
                "lines": [{"unit_uuid": str(uuid4()), "quantity": 1}],
            },
        )
        assert res.status_code == 403


class TestSeedUnits:
    @pytest.mark.asyncio
    async def test_adds_only_missing_units(self, session):
        session.add(Unit(name="eur"))  # same unit, other casing
        await session.flush()

        created = await seed_units(session)
        assert created == [n for n in STANDARD_UNITS if n != "EUR"]
        assert await seed_units(session) == []

        names = set((await session.execute(select(Unit.name))).scalars())
        assert names == {"eur", *created}


class TestDashboardPage:
    @pytest.mark.asyncio
    async def test_has_a_line_per_standard_unit(self, client):
        html = (await client.get("/dashboard")).text
        for name in STANDARD_UNITS:
            # one line in Przyjęcia and one in Wydania
            assert html.count(f'data-unit-name="{name}"') == 2
        assert html.count('data-unit-other="0"') == 2
        assert html.count('class="line-btn add-other"') == 2
