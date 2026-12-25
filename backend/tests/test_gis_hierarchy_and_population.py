"""Automated verification of State -> District -> Taluka -> Village -> Animal GIS hierarchy and analytics."""
import uuid
import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.geography import District, Taluka, Village
from app.models.reference import Species
from app.modules.animals.models import Animal
from app.modules.authentication.models import (
    DahoDistrictAssignment,
    TahoTalukaAssignment,
    UserVillageAssignment,
)
from app.modules.farmers.models import Farmer
from app.modules.maps.service import MapService
from tests.conftest import create_test_user


def _dummy_poly(lng: float, lat: float) -> dict:
    return {
        "type": "Polygon",
        "coordinates": [[
            [lng, lat],
            [lng + 0.02, lat],
            [lng + 0.02, lat + 0.02],
            [lng, lat + 0.02],
            [lng, lat],
        ]],
    }


async def _ensure_species(db: AsyncSession, admin_id: uuid.UUID) -> None:
    for code, gu, en in [
        ("CATTLE", "ગાય", "Cattle"),
        ("BUFFALO", "ભેંસ", "Buffalo"),
        ("GOAT", "બકરી", "Goat"),
        ("SHEEP", "ઘેટાં", "Sheep"),
    ]:
        existing = await db.get(Species, code)
        if not existing:
            db.add(Species(code=code, name_gu=gu, name_en=en, active=True, archived=False))
    await db.flush()


@pytest.mark.asyncio
async def test_district_taluka_village_hierarchy_isolation(db_session: AsyncSession):
    """Ensure selecting any taluka under a district returns strictly its own villages with zero cross-taluka leakage."""
    admin = create_test_user(role="SYS_ADMIN")
    db_session.add(admin)

    dist_a = District(code=f"DA_{uuid.uuid4().hex[:6]}", name_gu="જિલ્લો અ", name_en="District Alpha", active=True)
    dist_b = District(code=f"DB_{uuid.uuid4().hex[:6]}", name_gu="જિલ્લો બ", name_en="District Beta", active=True)
    db_session.add_all([dist_a, dist_b])
    await db_session.flush()

    tal_a1 = Taluka(
        district_id=dist_a.id,
        code=f"TA1_{uuid.uuid4().hex[:6]}",
        name_gu="તાલુકો અ-૧",
        name_en="Taluka Alpha One",
        boundary_geojson=_dummy_poly(70.1, 22.4),
    )
    tal_a2 = Taluka(
        district_id=dist_a.id,
        code=f"TA2_{uuid.uuid4().hex[:6]}",
        name_gu="તાલુકો અ-૨",
        name_en="Taluka Alpha Two",
        boundary_geojson=_dummy_poly(70.4, 22.5),
    )
    tal_b1 = Taluka(
        district_id=dist_b.id,
        code=f"TB1_{uuid.uuid4().hex[:6]}",
        name_gu="તાલુકો બ-૧",
        name_en="Taluka Beta One",
        boundary_geojson=_dummy_poly(71.1, 21.8),
    )
    db_session.add_all([tal_a1, tal_a2, tal_b1])
    await db_session.flush()

    v_a1 = Village(
        district_id=dist_a.id,
        taluka_id=tal_a1.id,
        code=f"VA1_{uuid.uuid4().hex[:6]}",
        name_gu="ગામ અ-૧",
        name_en="Village A1",
        coord_status="VERIFIED",
        boundary_geojson=_dummy_poly(70.12, 22.42),
        active=True,
    )
    v_a2 = Village(
        district_id=dist_a.id,
        taluka_id=tal_a2.id,
        code=f"VA2_{uuid.uuid4().hex[:6]}",
        name_gu="ગામ અ-૨",
        name_en="Village A2",
        coord_status="VERIFIED",
        boundary_geojson=_dummy_poly(70.42, 22.52),
        active=True,
    )
    v_b1 = Village(
        district_id=dist_b.id,
        taluka_id=tal_b1.id,
        code=f"VB1_{uuid.uuid4().hex[:6]}",
        name_gu="ગામ બ-૧",
        name_en="Village B1",
        coord_status="VERIFIED",
        boundary_geojson=_dummy_poly(71.12, 21.82),
        active=True,
    )
    db_session.add_all([v_a1, v_a2, v_b1])
    await db_session.commit()

    svc = MapService(db_session)

    # 1. District A talukas must only contain Taluka A1 and A2
    t_gj = await svc.get_district_talukas_geojson(dist_a.id, current_user=admin)
    t_ids = {f["properties"]["taluka_id"] for f in t_gj["features"]}
    assert t_ids == {str(tal_a1.id), str(tal_a2.id)}

    # 2. Selecting Taluka A2 must return ONLY Village A2, never A1 or B1
    v_gj = await svc.get_taluka_villages_geojson(tal_a2.id, current_user=admin, district_id=dist_a.id)
    v_ids = {f["properties"]["village_id"] for f in v_gj["features"]}
    assert v_ids == {str(v_a2.id)}
    assert all(f["properties"]["taluka_id"] == str(tal_a2.id) for f in v_gj["features"])

    # 3. Parent district mismatch must raise HTTP 400
    with pytest.raises(HTTPException) as exc:
        await svc.get_taluka_villages_geojson(tal_a2.id, current_user=admin, district_id=dist_b.id)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_rbac_geo_scope_on_map_endpoints(db_session: AsyncSession):
    """Verify DAHO, multi-taluka TAHO, and VO scopes cannot query outside their authorized territories."""
    admin = create_test_user(role="SYS_ADMIN")
    daho = create_test_user(role="DAHO")
    taho = create_test_user(role="TAHO")
    vo = create_test_user(role="VET_OFFICER")
    db_session.add_all([admin, daho, taho, vo])

    dist_a = District(code=f"R_DA_{uuid.uuid4().hex[:6]}", name_gu="રાજકોટ", name_en="Dist A", active=True)
    dist_b = District(code=f"R_DB_{uuid.uuid4().hex[:6]}", name_gu="અમદાવાદ", name_en="Dist B", active=True)
    db_session.add_all([dist_a, dist_b])
    await db_session.flush()

    tal_a1 = Taluka(
        district_id=dist_a.id,
        code=f"R_TA1_{uuid.uuid4().hex[:6]}",
        name_gu="તાલુકો ૧",
        name_en="Tal A1",
        boundary_geojson=_dummy_poly(70.5, 22.1),
    )
    tal_a2 = Taluka(
        district_id=dist_a.id,
        code=f"R_TA2_{uuid.uuid4().hex[:6]}",
        name_gu="તાલુકો ૨",
        name_en="Tal A2",
        boundary_geojson=_dummy_poly(70.7, 22.2),
    )
    tal_b1 = Taluka(
        district_id=dist_b.id,
        code=f"R_TB1_{uuid.uuid4().hex[:6]}",
        name_gu="તાલુકો ૩",
        name_en="Tal B1",
        boundary_geojson=_dummy_poly(72.1, 23.0),
    )
    db_session.add_all([tal_a1, tal_a2, tal_b1])
    await db_session.flush()

    v_a1 = Village(
        district_id=dist_a.id,
        taluka_id=tal_a1.id,
        code=f"R_VA1_{uuid.uuid4().hex[:6]}",
        name_gu="ગામ ૧",
        name_en="Vil A1",
        coord_status="VERIFIED",
        boundary_geojson=_dummy_poly(70.51, 22.11),
        active=True,
    )
    v_a1_other = Village(
        district_id=dist_a.id,
        taluka_id=tal_a1.id,
        code=f"R_VA2_{uuid.uuid4().hex[:6]}",
        name_gu="ગામ ૨",
        name_en="Vil A1 Other",
        coord_status="VERIFIED",
        boundary_geojson=_dummy_poly(70.55, 22.15),
        active=True,
    )
    db_session.add_all([v_a1, v_a1_other])
    await db_session.flush()

    db_session.add(DahoDistrictAssignment(daho_user_id=daho.id, district_id=dist_a.id, assigned_by=admin.id))
    # Multi-taluka TAHO assignment across Taluka A1 and Taluka B1
    db_session.add_all([
        TahoTalukaAssignment(taho_user_id=taho.id, taluka_id=tal_a1.id, assigned_by=admin.id),
        TahoTalukaAssignment(taho_user_id=taho.id, taluka_id=tal_b1.id, assigned_by=admin.id),
        UserVillageAssignment(user_id=vo.id, village_id=v_a1.id, role_in_village="VET_OFFICER", assigned_by=admin.id),
    ])
    await db_session.commit()

    svc = MapService(db_session)

    # DAHO cannot fetch Dist B talukas
    with pytest.raises(HTTPException) as exc_daho:
        await svc.get_district_talukas_geojson(dist_b.id, current_user=daho)
    assert exc_daho.value.status_code == 403

    # Multi-taluka TAHO can access assigned Taluka A1, blocked from unassigned Taluka A2
    ok_gj = await svc.get_taluka_villages_geojson(tal_a1.id, current_user=taho)
    assert len(ok_gj["features"]) == 2
    with pytest.raises(HTTPException) as exc_taho:
        await svc.get_taluka_villages_geojson(tal_a2.id, current_user=taho)
    assert exc_taho.value.status_code == 403

    # VO assigned only to v_a1 cannot see v_a1_other
    vo_gj = await svc.get_taluka_villages_geojson(tal_a1.id, current_user=vo)
    assert {f["properties"]["village_id"] for f in vo_gj["features"]} == {str(v_a1.id)}


@pytest.mark.asyncio
async def test_animal_population_analytics_parent_child_aggregation(db_session: AsyncSession):
    """Validate SQL aggregation totals match exact district/taluka/village animal populations and exclude INACTIVE."""
    admin = create_test_user(role="SYS_ADMIN")
    db_session.add(admin)
    await db_session.flush()
    await _ensure_species(db_session, admin.id)

    dist = District(code=f"P_D_{uuid.uuid4().hex[:6]}", name_gu="જામનગર ટેસ્ટ", name_en="Pop Dist", active=True)
    db_session.add(dist)
    await db_session.flush()

    tal_with_animals = Taluka(district_id=dist.id, code=f"P_T1_{uuid.uuid4().hex[:6]}", name_gu="ધ્રોલ ટેસ્ટ", name_en="Pop Tal 1")
    tal_empty = Taluka(district_id=dist.id, code=f"P_T2_{uuid.uuid4().hex[:6]}", name_gu="ખાલી તાલુકો", name_en="Empty Tal")
    db_session.add_all([tal_with_animals, tal_empty])
    await db_session.flush()

    v1 = Village(district_id=dist.id, taluka_id=tal_with_animals.id, code=f"P_V1_{uuid.uuid4().hex[:6]}", name_gu="ગામ ૧", name_en="Pop V1", active=True)
    v2 = Village(district_id=dist.id, taluka_id=tal_empty.id, code=f"P_V2_{uuid.uuid4().hex[:6]}", name_gu="ગામ ૨", name_en="Pop V2", active=True)
    db_session.add_all([v1, v2])
    await db_session.flush()

    farmer = Farmer(
        full_name="Test Farmer",
        name_norm="test farmer",
        village_id=v1.id,
        registration_path="FIELD_WORKER_APP",
        registered_by=admin.id,
    )
    db_session.add(farmer)
    await db_session.flush()

    animals = [
        Animal(species_code="CATTLE", farmer_id=farmer.id, village_id=v1.id, status="ACTIVE", submission_source="FW_MOBILE", created_by=admin.id),
        Animal(species_code="CATTLE", farmer_id=farmer.id, village_id=v1.id, status="ACTIVE", submission_source="FW_MOBILE", created_by=admin.id),
        Animal(species_code="BUFFALO", farmer_id=farmer.id, village_id=v1.id, status="ACTIVE", submission_source="FW_MOBILE", created_by=admin.id),
        Animal(species_code="GOAT", farmer_id=farmer.id, village_id=v1.id, status="ACTIVE", submission_source="FW_MOBILE", created_by=admin.id),
        Animal(species_code="CATTLE", farmer_id=farmer.id, village_id=v1.id, status="INACTIVE", submission_source="FW_MOBILE", created_by=admin.id),
    ]
    db_session.add_all(animals)
    await db_session.commit()

    svc = MapService(db_session)

    # District level -> 4 ACTIVE animals (2 CATTLE, 1 BUFFALO, 1 GOAT; INACTIVE excluded)
    dist_res = await svc.get_animal_population_analytics(admin, district_id=dist.id)
    assert dist_res.total_animals == 4
    sp_map = {s.species_code: s.count for s in dist_res.species_breakdown}
    assert sp_map.get("CATTLE") == 2
    assert sp_map.get("BUFFALO") == 1
    assert sp_map.get("GOAT") == 1
    assert sum(t.total_animals for t in dist_res.taluka_breakdown) == 4

    # Empty taluka -> 0 animals cleanly
    empty_res = await svc.get_animal_population_analytics(admin, district_id=dist.id, taluka_id=tal_empty.id)
    assert empty_res.total_animals == 0
    assert len(empty_res.village_breakdown) == 1
    assert empty_res.village_breakdown[0].total_animals == 0

    # Village level with species filter -> returns only matching species in village_animals
    v1_res = await svc.get_animal_population_analytics(
        admin,
        district_id=dist.id,
        taluka_id=tal_with_animals.id,
        village_id=v1.id,
        species_code="CATTLE",
    )
    assert v1_res.total_animals == 4
    assert len(v1_res.village_animals) == 2
    assert all(a.species_code == "CATTLE" for a in v1_res.village_animals)
