"""Geospatial and Maps Service Layer.

Enforces:
- Scope enforcement: DAHO gets assigned district; VO/FW gets assigned villages.
- Never trusts client-supplied district or village parameters.
- Verified coordinates only on the map canvas; unverified or missing coordinates appear in 'સ્થાન ઉપલબ્ધ નથી' list.
- Neutral 'ડેટા અપૂરતો / કોઈ રિપોર્ટ નથી' state when zero disease reports exist; NEVER 'safe/green'.
- Suspected and confirmed counts strictly separate (DEC-020).
- Counts only for vaccination coverage; no invented percentage bands or outbreak radii.
"""
import json
import os
import uuid
from typing import Any, Dict, List, Optional, Set
from fastapi import HTTPException, status
from sqlalchemy import case, distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import logger
from app.models.geography import District, Taluka, Village
from app.models.reference import Breed, Species
from app.modules.animals.models import Animal, AnimalExternalIdentifier
from app.modules.authentication.models import User, UserVillageAssignment
from app.modules.authorization.schemas import UserScope
from app.modules.authorization.service import AuthorizationService
from app.modules.disease_surveillance.models import DiseaseReport
from app.modules.farmers.models import Farmer
from app.modules.maps.boundaries import get_village_boundary
from app.modules.maps.schemas import (
    BreedPopulationItem,
    LocationPopulationItem,
    MapAnimalPopulationResponse,
    MapLayersResponse,
    SpeciesPopulationItem,
    VillageAnimalSummaryItem,
    VillageMapPoint,
    VillageSurveillanceMapItem,
    VillageVaccinationMapItem,
)
from app.modules.vaccinations.models import AnimalEvent

_STATIC_DISTRICTS_GEOJSON: Optional[Dict[str, Any]] = None
_STATIC_TALUKAS_GEOJSON: Optional[Dict[str, Any]] = None
_CENTROID_CACHE: Dict[str, Optional[List[float]]] = {}


def _calc_centroid_static(geom: Optional[Dict[str, Any]]) -> Optional[List[float]]:
    if not geom or not isinstance(geom, dict):
        return None
    coords = geom.get("coordinates", [])
    pts = []

    def _extract(c):
        if len(c) >= 2 and isinstance(c[0], (int, float)) and isinstance(c[1], (int, float)):
            pts.append((c[0], c[1]))
        else:
            for sub in c:
                _extract(sub)

    _extract(coords)
    if not pts:
        return None
    return [round(sum(p[0] for p in pts) / len(pts), 5), round(sum(p[1] for p in pts) / len(pts), 5)]


def _get_cached_static_districts() -> Dict[str, Any]:
    global _STATIC_DISTRICTS_GEOJSON
    if _STATIC_DISTRICTS_GEOJSON is None:
        data_path = os.path.join(os.path.dirname(__file__), "data", "gujarat_districts.geojson")
        if os.path.exists(data_path):
            with open(data_path, "r", encoding="utf-8") as f:
                gj = json.load(f)
            for feat in gj.get("features", []):
                props = feat.setdefault("properties", {})
                if "centroid" not in props:
                    props["centroid"] = _calc_centroid_static(feat.get("geometry"))
            _STATIC_DISTRICTS_GEOJSON = gj
        else:
            _STATIC_DISTRICTS_GEOJSON = {"type": "FeatureCollection", "features": []}
    return _STATIC_DISTRICTS_GEOJSON


def _get_cached_static_talukas() -> Optional[Dict[str, Any]]:
    global _STATIC_TALUKAS_GEOJSON
    if _STATIC_TALUKAS_GEOJSON is None:
        base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
        candidates = [
            os.path.join(base_dir, "frontend", "public", "data", "gujarat_talukas.geojson"),
            os.path.join(base_dir, "frontend", "dist", "data", "gujarat_talukas.geojson"),
        ]
        for c_path in candidates:
            if os.path.exists(c_path):
                try:
                    with open(c_path, "r", encoding="utf-8") as f:
                        disk_data = json.load(f)
                    for feat in disk_data.get("features", []):
                        props = feat.setdefault("properties", {})
                        if "centroid" not in props:
                            props["centroid"] = _calc_centroid_static(feat.get("geometry"))
                    _STATIC_TALUKAS_GEOJSON = disk_data
                    break
                except Exception as fe:
                    logger.warning("Could not read disk talukas geojson: %s", fe)
    return _STATIC_TALUKAS_GEOJSON


class MapService:
    """Service providing scope-filtered geodata and aggregated map layers."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.authz = AuthorizationService(db)

    async def get_map_layers(
        self,
        current_user: User,
        client_ip: Optional[str] = None,
        include_geometry: bool = False,
    ) -> MapLayersResponse:
        """Fetch scope-filtered map layers for DAHO / VO / FW."""
        try:
            scope = await self.authz.get_user_scope(current_user)

            if current_user.role in ("SUPER_ADMIN", "SYS_ADMIN"):
                # State-level administrators have statewide visibility
                v_stmt = select(Village).where(Village.active == True).order_by(Village.name_gu)
            elif current_user.role == "DAHO":
                if not scope.assigned_district_ids:
                    return MapLayersResponse(
                        mappedVillages=[],
                        unmappedVillages=[],
                        surveillanceLayer={},
                        vaccinationLayer={}
                    )
                # All villages in assigned district
                v_stmt = select(Village).where(
                    Village.district_id.in_(scope.assigned_district_ids),
                    Village.active == True
                ).order_by(Village.name_gu)
            elif current_user.role in ("VET_OFFICER", "VO", "FIELD_WORKER", "FW"):
                if not scope.assigned_village_ids:
                    return MapLayersResponse(
                        mappedVillages=[],
                        unmappedVillages=[],
                        surveillanceLayer={},
                        vaccinationLayer={}
                    )
                v_stmt = select(Village).where(
                    Village.id.in_(scope.assigned_village_ids),
                    Village.active == True
                ).order_by(Village.name_gu)
            elif current_user.role in ("DAIRY_STAFF", "COOPERATIVE"):
                if not scope.cooperative_village_ids:
                    return MapLayersResponse(
                        mappedVillages=[],
                        unmappedVillages=[],
                        surveillanceLayer={},
                        vaccinationLayer={}
                    )
                v_stmt = select(Village).where(
                    Village.id.in_(scope.cooperative_village_ids),
                    Village.active == True
                ).order_by(Village.name_gu)
            else:
                return MapLayersResponse(
                    mappedVillages=[],
                    unmappedVillages=[],
                    surveillanceLayer={},
                    vaccinationLayer={}
                )

            all_villages = list((await self.db.execute(v_stmt)).scalars().all())
            mapped_list: List[VillageMapPoint] = []
            unmapped_list: List[VillageMapPoint] = []
            surveillance_dict: Dict[str, VillageSurveillanceMapItem] = {}
            vaccination_dict: Dict[str, VillageVaccinationMapItem] = {}

            if not all_villages:
                return MapLayersResponse(
                    mappedVillages=[],
                    unmappedVillages=[],
                    surveillanceLayer={},
                    vaccinationLayer={}
                )

            village_ids = [v.id for v in all_villages]
            taluka_ids = list({v.taluka_id for v in all_villages if v.taluka_id})
            district_ids = list({v.district_id for v in all_villages if v.district_id})

            # Fetch Taluka & District names
            taluka_map: Dict[uuid.UUID, str] = {}
            if taluka_ids:
                t_res = await self.db.execute(select(Taluka.id, Taluka.name_gu).where(Taluka.id.in_(taluka_ids)))
                taluka_map = {r[0]: r[1] for r in t_res.fetchall()}

            district_map: Dict[uuid.UUID, str] = {}
            if district_ids:
                d_res = await self.db.execute(select(District.id, District.name_gu).where(District.id.in_(district_ids)))
                district_map = {r[0]: r[1] for r in d_res.fetchall()}

            # Fetch assigned VOs for these villages
            vo_map: Dict[uuid.UUID, str] = {}
            if village_ids:
                vo_stmt = (
                    select(UserVillageAssignment.village_id, User.full_name)
                    .join(User, User.id == UserVillageAssignment.user_id)
                    .where(
                        UserVillageAssignment.village_id.in_(village_ids),
                        UserVillageAssignment.ended_at.is_(None),
                        User.role.in_(["VET_OFFICER", "VO"])
                    )
                )
                for row in (await self.db.execute(vo_stmt)).fetchall():
                    vo_map[row[0]] = row[1]

            # 1. Separate mapped vs unmapped; omit large boundary polygons unless explicitly requested
            for v in all_villages:
                is_verified = (v.coord_status == "VERIFIED" and v.latitude is not None and v.longitude is not None)
                boundary = (getattr(v, "boundary_geojson", None) or get_village_boundary(v.name_gu, v.code)) if include_geometry else None

                pt = VillageMapPoint(
                    villageId=v.id,
                    code=v.code,
                    nameGu=v.name_gu,
                    nameEn=v.name_en or v.name_gu or v.code,
                    talukaId=v.taluka_id,
                    talukaNameGu=taluka_map.get(v.taluka_id, "બોટાદ"),
                    districtNameGu=district_map.get(v.district_id, "બોટાદ"),
                    latitude=float(v.latitude) if v.latitude else None,
                    longitude=float(v.longitude) if v.longitude else None,
                    coordStatus=v.coord_status or "UNAVAILABLE",
                    isPilot=bool(v.is_pilot),
                    assignedVoName=vo_map.get(v.id),
                    googlePlaceId=getattr(v, "google_place_id", None),
                    formattedAddress=getattr(v, "formatted_address", None),
                    boundaryGeojson=boundary
                )
                if is_verified:
                    mapped_list.append(pt)
                else:
                    unmapped_list.append(pt)

            # 2. Disease Surveillance aggregation per village
            surv_rows = {}
            if village_ids:
                surv_stmt = (
                    select(
                        DiseaseReport.village_id,
                        func.count(
                            case((DiseaseReport.status.in_(["SUBMITTED", "UNDER_REVIEW", "SUSPECTED", "NEEDS_MORE_INFORMATION"]), 1))
                        ).label("suspected"),
                        func.count(
                            case((DiseaseReport.status == "CONFIRMED", 1))
                        ).label("confirmed"),
                        func.count(
                            case((DiseaseReport.status == "NOT_CONFIRMED", 1))
                        ).label("not_confirmed"),
                        func.count(
                            case((DiseaseReport.status == "INSUFFICIENT_INFORMATION", 1))
                        ).label("insufficient"),
                        func.max(DiseaseReport.report_date).label("latest_date")
                    )
                    .where(
                        DiseaseReport.village_id.in_(village_ids),
                        DiseaseReport.duplicate_of.is_(None)
                    )
                    .group_by(DiseaseReport.village_id)
                )
                surv_rows = {r.village_id: r for r in (await self.db.execute(surv_stmt)).all()}

            # 3. Vaccination Coverage aggregation per village
            vac_rows = {}
            if village_ids:
                vac_stmt = (
                    select(
                        AnimalEvent.village_id,
                        func.count(distinct(AnimalEvent.animal_id)).label("vaccinated")
                    )
                    .where(
                        AnimalEvent.village_id.in_(village_ids),
                        AnimalEvent.event_type == "VACCINATION"
                    )
                    .group_by(AnimalEvent.village_id)
                )
                vac_rows = {r.village_id: r.vaccinated for r in (await self.db.execute(vac_stmt)).all()}

            # 4. Animal totals per village
            anim_rows = {}
            if village_ids:
                anim_stmt = (
                    select(
                        Animal.village_id,
                        func.count(Animal.id).label("total")
                    )
                    .where(
                        Animal.village_id.in_(village_ids),
                        Animal.status == "ACTIVE"
                    )
                    .group_by(Animal.village_id)
                )
                anim_rows = {r.village_id: r.total for r in (await self.db.execute(anim_stmt)).all()}

            # Populate dictionaries
            for v in all_villages:
                v_key = str(v.id)
                sr = surv_rows.get(v.id)

                if sr and (sr.suspected > 0 or sr.confirmed > 0 or sr.not_confirmed > 0):
                    surv_item = VillageSurveillanceMapItem(
                        villageId=v.id,
                        suspectedCount=sr.suspected,
                        confirmedCount=sr.confirmed,
                        notConfirmedCount=sr.not_confirmed,
                        insufficientCount=sr.insufficient,
                        latestReportDate=sr.latest_date,
                        statusLabelGu="રિપોર્ટ નોંધાયેલ"
                    )
                else:
                    # MANDATORY INVARIANT: NEVER show 'safe/disease-free'; use neutral state
                    surv_item = VillageSurveillanceMapItem(
                        villageId=v.id,
                        suspectedCount=0,
                        confirmedCount=0,
                        notConfirmedCount=0,
                        insufficientCount=0,
                        latestReportDate=None,
                        statusLabelGu="ડેટા અપૂરતો / કોઈ રિપોર્ટ નથી"
                    )
                surveillance_dict[v_key] = surv_item

                vac_count = vac_rows.get(v.id, 0)
                anim_count = anim_rows.get(v.id, 0)
                pct = round((vac_count / anim_count) * 100, 1) if anim_count > 0 else 0.0
                pending = max(0, anim_count - vac_count)

                if anim_count == 0:
                    vac_status_label = "માહિતી ઉપલબ્ધ નથી"
                elif pct >= 80.0:
                    vac_status_label = f"ઉચ્ચ રસીકરણ કવરેજ ({pct}%)"
                elif pct >= 60.0:
                    vac_status_label = f"મધ્યમ રસીકરણ કવરેજ ({pct}%)"
                else:
                    vac_status_label = f"ઓછું રસીકરણ કવરેજ ({pct}%)"

                vaccination_dict[v_key] = VillageVaccinationMapItem(
                    villageId=v.id,
                    totalVaccinatedCount=vac_count,
                    totalRegisteredAnimals=anim_count,
                    coveragePercentage=pct,
                    pendingVaccinations=pending,
                    thresholdConfigured=True if anim_count > 0 else False,
                    statusLabelGu=vac_status_label
                )

            return MapLayersResponse(
                mappedVillages=mapped_list,
                unmappedVillages=unmapped_list,
                surveillanceLayer=surveillance_dict,
                vaccinationLayer=vaccination_dict
            )
        except Exception as exc:
            logger.exception("Failed to get map layers for user %s (%s): %s", getattr(current_user, "id", None), getattr(current_user, "role", None), exc)
            return MapLayersResponse(
                mappedVillages=[],
                unmappedVillages=[],
                surveillanceLayer={},
                vaccinationLayer={}
            )

    async def _resolve_gis_access(
        self,
        current_user: Optional[User],
    ) -> tuple[bool, str, Optional[UserScope], Set[uuid.UUID], Set[uuid.UUID], Set[uuid.UUID]]:
        """Resolve caller RBAC geographic scope for GIS boundaries and population analytics."""
        if current_user is None:
            return True, "SUPER_ADMIN", None, set(), set(), set()

        role_upper = (current_user.role or "").upper()
        scope = await self.authz.get_user_scope(current_user)
        if role_upper in ("SUPER_ADMIN", "SYS_ADMIN", "ADMIN"):
            return True, role_upper, scope, set(), set(), set()

        allowed_districts = set(scope.assigned_district_ids)
        allowed_talukas = set(scope.assigned_taluka_ids)
        allowed_villages = set(scope.assigned_village_ids)
        if role_upper in ("DAIRY_STAFF", "COOP", "COOPERATIVE"):
            allowed_villages |= set(scope.cooperative_village_ids)

        return False, role_upper, scope, allowed_districts, allowed_talukas, allowed_villages

    async def get_gujarat_state_geojson(self, current_user: Optional[User] = None) -> Dict[str, Any]:
        """Return official Gujarat state district boundaries GeoJSON enriched with live database properties."""
        from app.models.geography import CustomJurisdiction, District, Taluka, Village
        from app.modules.authentication.models import DahoDistrictAssignment, User

        is_statewide, role_upper, _scope, allowed_districts, allowed_talukas, allowed_villages = await self._resolve_gis_access(current_user)
        allowed_district_strs: Optional[Set[str]] = None
        if not is_statewide:
            scoped_dist_ids = set(allowed_districts)
            if role_upper == "TAHO" and allowed_talukas:
                t_dist_rows = (await self.db.execute(select(Taluka.district_id).where(Taluka.id.in_(allowed_talukas)))).scalars().all()
                scoped_dist_ids |= set(t_dist_rows)
            if allowed_villages and not scoped_dist_ids:
                v_dist_rows = (await self.db.execute(select(Village.district_id).where(Village.id.in_(allowed_villages)))).scalars().all()
                scoped_dist_ids |= set(v_dist_rows)
            allowed_district_strs = {str(did).lower() for did in scoped_dist_ids}

        cached_gj = _get_cached_static_districts()
        if not cached_gj.get("features"):
            return {"type": "FeatureCollection", "features": []}

        # 1. Fetch all active districts & active DAHO assignments first
        dist_stmt = select(District).where(District.active == True)
        districts = list((await self.db.execute(dist_stmt)).scalars().all())

        asgn_stmt = (
            select(DahoDistrictAssignment, User)
            .join(User, User.id == DahoDistrictAssignment.daho_user_id)
            .where(DahoDistrictAssignment.ended_at.is_(None))
        )
        asgn_rows = (await self.db.execute(asgn_stmt)).all()
        asgn_by_dist = {a[0].district_id: (a[0], a[1]) for a in asgn_rows}

        # 2. Fetch Taluka and Village counts per district
        t_counts_stmt = select(Taluka.district_id, func.count(Taluka.id)).group_by(Taluka.district_id)
        t_counts = dict((await self.db.execute(t_counts_stmt)).all())

        v_counts_stmt = select(Village.district_id, func.count(Village.id)).where(Village.active == True).group_by(Village.district_id)
        v_counts = dict((await self.db.execute(v_counts_stmt)).all())

        db_by_name = {}
        for d in districts:
            k = d.name_en.strip().lower()
            if k not in db_by_name:
                db_by_name[k] = d
            else:
                # Prefer canonical district with actual talukas / villages
                curr_cnt = t_counts.get(db_by_name[k].id, 0)
                new_cnt = t_counts.get(d.id, 0)
                if new_cnt > curr_cnt or (new_cnt == curr_cnt and d.code.upper() in [k.upper(), k.upper().replace(" ", "_")]):
                    db_by_name[k] = d

        # 4. Fetch active custom jurisdictions
        cj_stmt = select(CustomJurisdiction).where(CustomJurisdiction.status == "ACTIVE")
        custom_jurs = {cj.district_id: cj for cj in (await self.db.execute(cj_stmt)).scalars().all()}

        # 5. Enrich shallow-copied feature shells (preserving cached static geometry objects without mutating cache)
        enriched_features = []
        for feature in cached_gj.get("features", []):
            p = dict(feature.get("properties", {}))
            dname = (p.get("district") or p.get("name") or p.get("DISTRICT") or "").strip().lower()
            d_rec = db_by_name.get(dname)
            if d_rec:
                asgn_info = asgn_by_dist.get(d_rec.id)
                t_cnt = t_counts.get(d_rec.id, 0)
                v_cnt = v_counts.get(d_rec.id, 0)
                cj = custom_jurs.get(d_rec.id)

                p["district_id"] = str(d_rec.id)
                p["code"] = d_rec.code
                p["name_en"] = d_rec.name_en
                p["name_gu"] = d_rec.name_gu
                p["name_hi"] = p.get("name_hi") or d_rec.name_en
                p["status"] = "ASSIGNED" if asgn_info else "UNASSIGNED"
                p["taluka_count"] = t_cnt
                p["village_count"] = v_cnt
                p["has_custom_boundary"] = bool(cj)
                p["custom_boundary_version"] = cj.version if cj else None

                if asgn_info:
                    asgn, daho_u = asgn_info
                    p["daho_id"] = str(daho_u.id)
                    p["daho_name"] = daho_u.full_name
                    p["daho_username"] = daho_u.username
                    p["daho_status"] = daho_u.status
                    p["assigned_at"] = asgn.assigned_at.isoformat() if asgn.assigned_at else ""
                else:
                    p["daho_id"] = None
                    p["daho_name"] = None
                    p["daho_username"] = None
                    p["daho_status"] = None
                    p["assigned_at"] = None

            dist_id_val = str(p.get("district_id") or "").lower()
            if allowed_district_strs is not None and dist_id_val not in allowed_district_strs:
                continue

            enriched_features.append({
                "type": feature.get("type", "Feature"),
                "id": feature.get("id"),
                "geometry": feature.get("geometry"),
                "properties": p,
            })

        return {"type": "FeatureCollection", "features": enriched_features}

    @staticmethod
    def _calc_centroid(geom: Optional[Dict[str, Any]], cache_key: Optional[str] = None) -> Optional[List[float]]:
        if cache_key and cache_key in _CENTROID_CACHE:
            return _CENTROID_CACHE[cache_key]
        res = _calc_centroid_static(geom)
        if cache_key:
            _CENTROID_CACHE[cache_key] = res
        return res

    async def get_district_talukas_geojson(
        self,
        district_id: Optional[uuid.UUID] = None,
        current_user: Optional[User] = None,
    ) -> Dict[str, Any]:
        """Return official Taluka boundary polygons inside the specified District (or authorized scope) as GeoJSON."""
        from app.models.geography import District, Taluka, Village

        is_statewide, role_upper, _scope, allowed_districts, allowed_talukas, allowed_villages = await self._resolve_gis_access(current_user)

        # Resolve effective scope constraints for non-statewide users
        scoped_taluka_ids: Optional[Set[uuid.UUID]] = None
        if not is_statewide:
            if role_upper == "DAHO":
                if not allowed_districts or (district_id is not None and district_id not in allowed_districts):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user is not assigned to this district",
                    )
            elif role_upper == "TAHO":
                scoped_taluka_ids = set(allowed_talukas)
                if not scoped_taluka_ids and allowed_districts:
                    t_ids = (await self.db.execute(select(Taluka.id).where(Taluka.district_id.in_(allowed_districts)))).scalars().all()
                    scoped_taluka_ids = set(t_ids)
                if not scoped_taluka_ids:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user has no assigned talukas",
                    )
                if district_id is not None:
                    matching = (
                        await self.db.execute(
                            select(Taluka.id).where(Taluka.id.in_(scoped_taluka_ids), Taluka.district_id == district_id)
                        )
                    ).scalars().all()
                    if not matching and district_id not in allowed_districts:
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail="Access denied: user lacks authority for this district",
                        )
            else:
                # VO / FW / COOP / DAIRY_STAFF
                if not allowed_villages:
                    return {"type": "FeatureCollection", "features": []}
                v_t_rows = (
                    await self.db.execute(
                        select(Village.taluka_id, Village.district_id).where(Village.id.in_(allowed_villages), Village.active == True)
                    )
                ).all()
                scoped_taluka_ids = {r[0] for r in v_t_rows if r[0]}
                allowed_v_dists = {r[1] for r in v_t_rows if r[1]}
                if district_id is not None and district_id not in allowed_v_dists:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user lacks authority for this district",
                    )

        t_filters = []
        v_filters = [Village.active == True]
        if district_id is not None:
            t_filters.append(Taluka.district_id == district_id)
            v_filters.append(Village.district_id == district_id)
        else:
            t_filters.append(Taluka.boundary_geojson.isnot(None))
            if not is_statewide and role_upper == "DAHO":
                t_filters.append(Taluka.district_id.in_(allowed_districts))
                v_filters.append(Village.district_id.in_(allowed_districts))

        if scoped_taluka_ids is not None:
            t_filters.append(Taluka.id.in_(scoped_taluka_ids))
            v_filters.append(Village.taluka_id.in_(scoped_taluka_ids))

        if not is_statewide and role_upper not in ("DAHO", "TAHO") and allowed_villages:
            v_filters.append(Village.id.in_(allowed_villages))

        t_stmt = (
            select(
                Taluka,
                District.name_en.label("district_name"),
                District.name_gu.label("district_name_gu"),
            )
            .join(District, Taluka.district_id == District.id)
            .where(*t_filters)
            .order_by(Taluka.name_en)
        )
        v_counts_stmt = (
            select(Village.taluka_id, func.count(Village.id))
            .where(*v_filters)
            .group_by(Village.taluka_id)
        )
        v_ver_stmt = (
            select(Village.taluka_id, func.count(Village.id))
            .where(*v_filters, Village.coord_status == "VERIFIED")
            .group_by(Village.taluka_id)
        )

        taluka_rows = list((await self.db.execute(t_stmt)).all())
        v_counts = dict((await self.db.execute(v_counts_stmt)).all())
        v_ver_counts = dict((await self.db.execute(v_ver_stmt)).all())

        # Query active real TAHO assignments from database
        from app.modules.authentication.models import TahoTalukaAssignment
        asgn_stmt = select(TahoTalukaAssignment.taluka_id).where(TahoTalukaAssignment.ended_at.is_(None))
        assigned_taluka_ids = set(str(tid).lower() for tid in (await self.db.execute(asgn_stmt)).scalars().all() if tid)

        assigned_taluka_codes = set()
        assigned_taluka_names = set()
        if assigned_taluka_ids:
            try:
                t_asgn_stmt = select(Taluka.id, Taluka.code, Taluka.name_en, Taluka.name_gu).where(
                    Taluka.id.in_([uuid.UUID(tid) for tid in assigned_taluka_ids])
                )
                for r in (await self.db.execute(t_asgn_stmt)).all():
                    if r[1]:
                        assigned_taluka_codes.add(r[1].upper())
                    if r[2]:
                        assigned_taluka_names.add(r[2].strip().upper())
                    if r[3]:
                        assigned_taluka_names.add(r[3].strip())
            except Exception as e:
                logger.warning("Error fetching assigned taluka details: %s", e)

        features = []
        for row in taluka_rows:
            if len(row) >= 3:
                t, d_name, d_name_gu = row[0], row[1], row[2]
            elif len(row) == 2:
                t, d_name, d_name_gu = row[0], row[1], ""
            else:
                t = row[0]
                d_name, d_name_gu = "", ""
            if not t.boundary_geojson:
                continue
            v_cnt = v_counts.get(t.id, 0)
            v_ver = v_ver_counts.get(t.id, 0)
            centroid = self._calc_centroid(t.boundary_geojson, f"t:{t.id}")
            t_id_str = str(t.id).lower()
            is_assigned = bool(
                t_id_str in assigned_taluka_ids or
                (t.code and t.code.upper() in assigned_taluka_codes) or
                (t.name_en and t.name_en.strip().upper() in assigned_taluka_names) or
                (t.name_gu and t.name_gu.strip() in assigned_taluka_names)
            )
            features.append({
                "type": "Feature",
                "id": str(t.id),
                "geometry": t.boundary_geojson,
                "properties": {
                    "taluka_id": str(t.id),
                    "district_id": str(t.district_id),
                    "district_name": d_name,
                    "district_name_en": d_name,
                    "district_name_gu": d_name_gu or d_name,
                    "code": t.code,
                    "name_en": t.name_en,
                    "name_gu": t.name_gu,
                    "centroid": centroid,
                    "village_count": v_cnt,
                    "verified_village_count": v_ver,
                    "has_boundary": True,
                    "is_assigned": is_assigned,
                    "status": "ASSIGNED" if is_assigned else "UNASSIGNED",
                }
            })

        # Use in-memory cached static talukas fallback ONLY when statewide (or district empty) and strictly obeying scope & district_id
        if is_statewide and ((district_id is None and len(features) < 50) or (district_id is not None and len(features) == 0)):
            disk_data = _get_cached_static_talukas()
            if disk_data:
                disk_feats = disk_data.get("features", [])
                if district_id:
                    dist_str = str(district_id).lower()
                    disk_feats = [df for df in disk_feats if str(df.get("properties", {}).get("district_id") or "").lower() == dist_str]
                enriched_disk_feats = []
                for df in disk_feats:
                    p = dict(df.get("properties", {}))
                    t_id = str(p.get("taluka_id") or df.get("id") or "").lower()
                    t_code = str(p.get("code") or "").upper()
                    t_name_en = str(p.get("name_en") or "").strip().upper()
                    t_name_gu = str(p.get("name_gu") or "").strip()
                    is_asgn = bool(
                        t_id in assigned_taluka_ids or
                        (t_code and t_code in assigned_taluka_codes) or
                        (t_name_en and t_name_en in assigned_taluka_names) or
                        (t_name_gu and t_name_gu in assigned_taluka_names)
                    )
                    p["is_assigned"] = is_asgn
                    p["status"] = "ASSIGNED" if is_asgn else "UNASSIGNED"
                    enriched_disk_feats.append({
                        "type": df.get("type", "Feature"),
                        "id": df.get("id"),
                        "geometry": df.get("geometry"),
                        "properties": p,
                    })
                if enriched_disk_feats:
                    return {"type": "FeatureCollection", "features": enriched_disk_feats}

        return {
            "type": "FeatureCollection",
            "features": features
        }

    async def get_district_villages_geojson(
        self,
        district_id: uuid.UUID,
        current_user: Optional[User] = None,
    ) -> Dict[str, Any]:
        """Return official Village boundary polygons inside the specified District within authorized scope."""
        from app.models.geography import District, Taluka, Village

        is_statewide, role_upper, _scope, allowed_districts, allowed_talukas, allowed_villages = await self._resolve_gis_access(current_user)
        v_filters = [
            Village.district_id == district_id,
            Taluka.district_id == district_id,
            Village.active == True,
            Village.boundary_geojson.isnot(None),
        ]

        if not is_statewide:
            if role_upper == "DAHO":
                if district_id not in allowed_districts:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user is not assigned to this district",
                    )
            elif role_upper == "TAHO":
                if not allowed_talukas:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user has no assigned talukas",
                    )
                v_filters.append(Village.taluka_id.in_(allowed_talukas))
            else:
                if not allowed_villages:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user has no assigned villages",
                    )
                v_filters.append(Village.id.in_(allowed_villages))

        v_stmt = (
            select(
                Village,
                Taluka.name_en.label("taluka_name"),
                Taluka.name_gu.label("taluka_name_gu"),
                District.name_en.label("district_name"),
                District.name_gu.label("district_name_gu")
            )
            .join(Taluka, Village.taluka_id == Taluka.id)
            .join(District, Village.district_id == District.id)
            .where(*v_filters)
            .order_by(Village.name_en)
        )
        village_rows = list((await self.db.execute(v_stmt)).all())

        features = []
        for row in village_rows:
            if len(row) >= 5:
                v, t_name, t_name_gu, d_name, d_name_gu = row[0], row[1], row[2], row[3], row[4]
            elif len(row) >= 3:
                v, t_name, d_name = row[0], row[1], row[2]
                t_name_gu, d_name_gu = t_name, d_name
            elif len(row) == 2:
                v, t_name = row[0], row[1]
                t_name_gu, d_name, d_name_gu = t_name, "", ""
            else:
                v = row[0]
                t_name, t_name_gu, d_name, d_name_gu = "", "", "", ""

            centroid = [float(v.longitude), float(v.latitude)] if (v.longitude is not None and v.latitude is not None) else self._calc_centroid(v.boundary_geojson, f"v:{v.id}")
            features.append({
                "type": "Feature",
                "id": str(v.id),
                "geometry": v.boundary_geojson,
                "properties": {
                    "village_id": str(v.id),
                    "taluka_id": str(v.taluka_id),
                    "taluka_name": t_name,
                    "taluka_name_en": t_name,
                    "taluka_name_gu": t_name_gu or t_name,
                    "district_id": str(v.district_id),
                    "district_name": d_name,
                    "district_name_en": d_name,
                    "district_name_gu": d_name_gu or d_name,
                    "code": v.code,
                    "name_en": v.name_en,
                    "name_gu": v.name_gu,
                    "census_code": v.census_code,
                    "latitude": float(v.latitude) if v.latitude is not None else None,
                    "longitude": float(v.longitude) if v.longitude is not None else None,
                    "centroid": centroid,
                    "coord_status": v.coord_status,
                    "has_boundary": True,
                }
            })

        return {
            "type": "FeatureCollection",
            "features": features
        }

    async def get_taluka_villages_geojson(
        self,
        taluka_id: uuid.UUID,
        current_user: Optional[User] = None,
        district_id: Optional[uuid.UUID] = None,
    ) -> Dict[str, Any]:
        """Return official Village boundary polygons inside the exact Taluka within authorized scope."""
        from app.models.geography import District, Taluka, Village

        taluka_rec = (await self.db.execute(select(Taluka).where(Taluka.id == taluka_id))).scalar_one_or_none()
        if not taluka_rec:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected taluka does not exist",
            )

        if district_id is not None and taluka_rec.district_id != district_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected taluka does not belong to the specified district",
            )

        is_statewide, role_upper, _scope, allowed_districts, allowed_talukas, allowed_villages = await self._resolve_gis_access(current_user)
        v_filters = [
            Village.taluka_id == taluka_rec.id,
            Village.district_id == taluka_rec.district_id,
            Village.active == True,
            Village.boundary_geojson.isnot(None),
        ]

        if not is_statewide:
            if role_upper == "DAHO":
                if taluka_rec.district_id not in allowed_districts:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: taluka is outside your assigned district",
                    )
            elif role_upper == "TAHO":
                if taluka_rec.id not in allowed_talukas:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user is not assigned to this taluka",
                    )
            else:
                if not allowed_villages:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: user has no assigned villages",
                    )
                v_filters.append(Village.id.in_(allowed_villages))

        v_stmt = (
            select(
                Village,
                Taluka.name_en.label("taluka_name"),
                Taluka.name_gu.label("taluka_name_gu"),
                District.name_en.label("district_name"),
                District.name_gu.label("district_name_gu")
            )
            .join(Taluka, Village.taluka_id == Taluka.id)
            .join(District, Village.district_id == District.id)
            .where(*v_filters)
            .order_by(Village.name_en)
        )
        village_rows = list((await self.db.execute(v_stmt)).all())

        features = []
        for row in village_rows:
            if len(row) >= 5:
                v, t_name, t_name_gu, d_name, d_name_gu = row[0], row[1], row[2], row[3], row[4]
            elif len(row) >= 3:
                v, t_name, d_name = row[0], row[1], row[2]
                t_name_gu, d_name_gu = t_name, d_name
            elif len(row) == 2:
                v, t_name = row[0], row[1]
                t_name_gu, d_name, d_name_gu = t_name, "", ""
            else:
                v = row[0]
                t_name, t_name_gu, d_name, d_name_gu = "", "", "", ""

            centroid = [float(v.longitude), float(v.latitude)] if (v.longitude is not None and v.latitude is not None) else self._calc_centroid(v.boundary_geojson, f"v:{v.id}")
            features.append({
                "type": "Feature",
                "id": str(v.id),
                "geometry": v.boundary_geojson,
                "properties": {
                    "village_id": str(v.id),
                    "taluka_id": str(v.taluka_id),
                    "taluka_name": t_name,
                    "taluka_name_en": t_name,
                    "taluka_name_gu": t_name_gu or t_name,
                    "district_id": str(v.district_id),
                    "district_name": d_name,
                    "district_name_en": d_name,
                    "district_name_gu": d_name_gu or d_name,
                    "code": v.code,
                    "name_en": v.name_en,
                    "name_gu": v.name_gu,
                    "census_code": v.census_code,
                    "latitude": float(v.latitude) if v.latitude is not None else None,
                    "longitude": float(v.longitude) if v.longitude is not None else None,
                    "centroid": centroid,
                    "coord_status": v.coord_status,
                    "has_boundary": True,
                }
            })

        return {
            "type": "FeatureCollection",
            "features": features
        }

    async def get_animal_population_analytics(
        self,
        current_user: Optional[User],
        district_id: Optional[uuid.UUID] = None,
        taluka_id: Optional[uuid.UUID] = None,
        village_id: Optional[uuid.UUID] = None,
        species_code: Optional[str] = None,
    ) -> MapAnimalPopulationResponse:
        """Compute strict parent-child & RBAC scoped animal population analytics via SQL aggregation."""
        is_statewide, role_upper, _scope, allowed_districts, allowed_talukas, allowed_villages = await self._resolve_gis_access(current_user)

        district_name_gu: Optional[str] = None
        taluka_name_gu: Optional[str] = None
        village_name_gu: Optional[str] = None
        effective_district_id = district_id
        effective_taluka_id = taluka_id
        effective_village_id = village_id

        # 1. Validate strict parent-child hierarchy IDs
        if effective_village_id is not None:
            v_rec = (
                await self.db.execute(
                    select(Village).where(Village.id == effective_village_id, Village.active == True)
                )
            ).scalar_one_or_none()
            if not v_rec:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Village not found or inactive")
            if effective_taluka_id is not None and v_rec.taluka_id != effective_taluka_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Selected village does not belong to the specified taluka",
                )
            if effective_district_id is not None and v_rec.district_id != effective_district_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Selected village does not belong to the specified district",
                )
            effective_taluka_id = v_rec.taluka_id
            effective_district_id = v_rec.district_id
            village_name_gu = v_rec.name_gu
            scope_level = "VILLAGE"
        elif effective_taluka_id is not None:
            t_rec = (await self.db.execute(select(Taluka).where(Taluka.id == effective_taluka_id))).scalar_one_or_none()
            if not t_rec:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Taluka not found")
            if effective_district_id is not None and t_rec.district_id != effective_district_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Selected taluka does not belong to the specified district",
                )
            effective_district_id = t_rec.district_id
            taluka_name_gu = t_rec.name_gu
            scope_level = "TALUKA"
        elif effective_district_id is not None:
            d_rec = (await self.db.execute(select(District).where(District.id == effective_district_id))).scalar_one_or_none()
            if not d_rec:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="District not found")
            district_name_gu = d_rec.name_gu
            scope_level = "DISTRICT"
        else:
            scope_level = "STATE"

        # Resolve parent names cleanly when drilling deep
        if effective_taluka_id is not None and taluka_name_gu is None:
            taluka_name_gu = (
                await self.db.execute(select(Taluka.name_gu).where(Taluka.id == effective_taluka_id))
            ).scalar_one_or_none()
        if effective_district_id is not None and district_name_gu is None:
            district_name_gu = (
                await self.db.execute(select(District.name_gu).where(District.id == effective_district_id))
            ).scalar_one_or_none()

        # 2. Enforce RBAC geographic access & construct SQL Village filters
        village_scope_filters = [Village.active == True]
        taluka_scope_filters = []

        if effective_district_id is not None:
            village_scope_filters.append(Village.district_id == effective_district_id)
            taluka_scope_filters.append(Taluka.district_id == effective_district_id)
        if effective_taluka_id is not None:
            village_scope_filters.append(Village.taluka_id == effective_taluka_id)
        if effective_village_id is not None:
            village_scope_filters.append(Village.id == effective_village_id)

        if not is_statewide:
            if role_upper == "DAHO":
                if not allowed_districts:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: no assigned districts")
                if effective_district_id is not None and effective_district_id not in allowed_districts:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: district out of scope")
                village_scope_filters.append(Village.district_id.in_(allowed_districts))
                taluka_scope_filters.append(Taluka.district_id.in_(allowed_districts))
            elif role_upper == "TAHO":
                if not allowed_talukas:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: no assigned talukas")
                if effective_taluka_id is not None and effective_taluka_id not in allowed_talukas:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: taluka out of scope")
                village_scope_filters.append(Village.taluka_id.in_(allowed_talukas))
                taluka_scope_filters.append(Taluka.id.in_(allowed_talukas))
            else:
                if not allowed_villages:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: no assigned villages")
                if effective_village_id is not None and effective_village_id not in allowed_villages:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: village out of scope")
                village_scope_filters.append(Village.id.in_(allowed_villages))
                # Restrict talukas for COOP/VO/FW to talukas owning their authorized villages
                v_taluka_ids = (
                    await self.db.execute(
                        select(distinct(Village.taluka_id)).where(Village.id.in_(allowed_villages), Village.active == True)
                    )
                ).scalars().all()
                if v_taluka_ids:
                    taluka_scope_filters.append(Taluka.id.in_(v_taluka_ids))
                else:
                    taluka_scope_filters.append(Taluka.id.is_(None))

        normalized_species = species_code.strip().upper() if species_code and species_code.strip() else None

        # 3. Fetch configured Species master rows
        species_rows = (
            await self.db.execute(
                select(Species).where(Species.active == True, Species.archived == False).order_by(Species.code)
            )
        ).scalars().all()
        species_meta: Dict[str, tuple[str, str]] = {
            s.code.upper(): (s.name_gu, s.name_en) for s in species_rows if s.code
        }

        # 4. Aggregate species counts in one SQL GROUP BY query
        sp_stmt = (
            select(Animal.species_code, func.count(Animal.id))
            .join(Village, Animal.village_id == Village.id)
            .where(*village_scope_filters, Animal.status == "ACTIVE")
            .group_by(Animal.species_code)
        )
        raw_sp_counts: Dict[str, int] = {}
        for sp_code, cnt in (await self.db.execute(sp_stmt)).all():
            code_norm = str(sp_code or "OTHER").strip().upper()
            raw_sp_counts[code_norm] = raw_sp_counts.get(code_norm, 0) + int(cnt or 0)

        total_animals = sum(raw_sp_counts.values())

        canonical_order = ["CATTLE", "BUFFALO", "GOAT", "SHEEP"]
        all_codes: List[str] = [c for c in canonical_order if c in species_meta or c in raw_sp_counts]
        for c in sorted(species_meta.keys()):
            if c not in all_codes:
                all_codes.append(c)
        for c in sorted(raw_sp_counts.keys()):
            if c not in all_codes:
                all_codes.append(c)

        species_breakdown: List[SpeciesPopulationItem] = []
        for code in all_codes:
            cnt = raw_sp_counts.get(code, 0)
            pct = round((cnt / total_animals) * 100.0, 1) if total_animals > 0 else 0.0
            meta = species_meta.get(code, (code, code.title()))
            species_breakdown.append(
                SpeciesPopulationItem(
                    species_code=code,
                    name_gu=meta[0],
                    name_en=meta[1],
                    count=cnt,
                    percentage=pct,
                )
            )

        # 5. Sub-location breakdown: Taluka-wise (when District level) or Village-wise (when Taluka level)
        taluka_breakdown: List[LocationPopulationItem] = []
        village_breakdown: List[LocationPopulationItem] = []

        if scope_level == "DISTRICT":
            t_list = (
                await self.db.execute(select(Taluka).where(*taluka_scope_filters).order_by(Taluka.name_en))
            ).scalars().all()
            t_map: Dict[uuid.UUID, Dict[str, Any]] = {
                t.id: {
                    "location_id": t.id,
                    "code": t.code,
                    "name_gu": t.name_gu,
                    "name_en": t.name_en,
                    "species_counts": {},
                }
                for t in t_list
            }
            t_agg_filters = [*village_scope_filters, Animal.status == "ACTIVE"]
            if normalized_species:
                t_agg_filters.append(func.upper(Animal.species_code) == normalized_species)
            t_agg_stmt = (
                select(Village.taluka_id, Animal.species_code, func.count(Animal.id))
                .join(Village, Animal.village_id == Village.id)
                .where(*t_agg_filters)
                .group_by(Village.taluka_id, Animal.species_code)
            )
            for t_id, sp_c, cnt in (await self.db.execute(t_agg_stmt)).all():
                if t_id in t_map:
                    sc = str(sp_c or "OTHER").strip().upper()
                    t_map[t_id]["species_counts"][sc] = t_map[t_id]["species_counts"].get(sc, 0) + int(cnt or 0)

            for item in t_map.values():
                tot = sum(item["species_counts"].values())
                taluka_breakdown.append(
                    LocationPopulationItem(
                        location_id=item["location_id"],
                        code=item["code"],
                        name_gu=item["name_gu"],
                        name_en=item["name_en"],
                        total_animals=tot,
                        species_counts=item["species_counts"],
                    )
                )
            taluka_breakdown.sort(key=lambda x: (-x.total_animals, x.name_en))

        elif scope_level == "TALUKA":
            v_list = (
                await self.db.execute(select(Village).where(*village_scope_filters).order_by(Village.name_en))
            ).scalars().all()
            v_map: Dict[uuid.UUID, Dict[str, Any]] = {
                v.id: {
                    "location_id": v.id,
                    "code": v.code,
                    "name_gu": v.name_gu,
                    "name_en": v.name_en,
                    "species_counts": {},
                }
                for v in v_list
            }
            v_agg_filters = [*village_scope_filters, Animal.status == "ACTIVE"]
            if normalized_species:
                v_agg_filters.append(func.upper(Animal.species_code) == normalized_species)
            v_agg_stmt = (
                select(Village.id, Animal.species_code, func.count(Animal.id))
                .join(Village, Animal.village_id == Village.id)
                .where(*v_agg_filters)
                .group_by(Village.id, Animal.species_code)
            )
            for v_id, sp_c, cnt in (await self.db.execute(v_agg_stmt)).all():
                if v_id in v_map:
                    sc = str(sp_c or "OTHER").strip().upper()
                    v_map[v_id]["species_counts"][sc] = v_map[v_id]["species_counts"].get(sc, 0) + int(cnt or 0)

            for item in v_map.values():
                tot = sum(item["species_counts"].values())
                village_breakdown.append(
                    LocationPopulationItem(
                        location_id=item["location_id"],
                        code=item["code"],
                        name_gu=item["name_gu"],
                        name_en=item["name_en"],
                        total_animals=tot,
                        species_counts=item["species_counts"],
                    )
                )
            village_breakdown.sort(key=lambda x: (-x.total_animals, x.name_en))

        # 6. Breed-wise breakdown (only when real breed_id master records exist for scoped animals)
        breed_filters = [*village_scope_filters, Animal.status == "ACTIVE", Animal.breed_id.isnot(None)]
        if normalized_species:
            breed_filters.append(func.upper(Animal.species_code) == normalized_species)
        breed_stmt = (
            select(Breed.id, Breed.name_gu, Breed.name_en, Animal.species_code, func.count(Animal.id))
            .join(Village, Animal.village_id == Village.id)
            .join(Breed, Animal.breed_id == Breed.id)
            .where(*breed_filters)
            .group_by(Breed.id, Breed.name_gu, Breed.name_en, Animal.species_code)
            .order_by(func.count(Animal.id).desc())
        )
        breed_rows = list((await self.db.execute(breed_stmt)).all())
        breed_total = sum(int(r[4] or 0) for r in breed_rows)
        breed_breakdown = [
            BreedPopulationItem(
                breed_id=b_id,
                breed_name_gu=b_gu or b_en,
                breed_name_en=b_en or b_gu,
                species_code=str(sp_c or "").upper(),
                count=int(cnt or 0),
                percentage=round((int(cnt or 0) / breed_total) * 100.0, 1) if breed_total > 0 else 0.0,
            )
            for b_id, b_gu, b_en, sp_c, cnt in breed_rows
        ]

        # 7. Registered village animal list (authorized callers viewing a selected village)
        village_animals: List[VillageAnimalSummaryItem] = []
        village_animals_truncated = False
        if scope_level == "VILLAGE" and effective_village_id is not None:
            can_read_animals = (
                is_statewide
                or _scope is None
                or _scope.has_any_permission("animal.read", "analytics.read", "campaign.read", "vaccination.read")
                or role_upper in ("DAHO", "TAHO", "VET_OFFICER", "VO", "FIELD_WORKER", "FW", "DAIRY_STAFF", "COOP", "COOPERATIVE")
            )
            if can_read_animals:
                va_filters = [*village_scope_filters, Animal.status == "ACTIVE"]
                if normalized_species:
                    va_filters.append(func.upper(Animal.species_code) == normalized_species)

                tag_subq = (
                    select(
                        AnimalExternalIdentifier.animal_id,
                        func.max(AnimalExternalIdentifier.id_value).label("tag_value"),
                    )
                    .where(
                        AnimalExternalIdentifier.status == "ACTIVE",
                        AnimalExternalIdentifier.id_type == "BHARAT_PASHUDHAN",
                    )
                    .group_by(AnimalExternalIdentifier.animal_id)
                    .subquery()
                )
                va_stmt = (
                    select(
                        Animal,
                        Farmer.full_name.label("farmer_name"),
                        Breed.name_gu.label("breed_name_gu"),
                        tag_subq.c.tag_value.label("tag_value"),
                    )
                    .join(Village, Animal.village_id == Village.id)
                    .outerjoin(Farmer, Animal.farmer_id == Farmer.id)
                    .outerjoin(Breed, Animal.breed_id == Breed.id)
                    .outerjoin(tag_subq, tag_subq.c.animal_id == Animal.id)
                    .where(*va_filters)
                    .order_by(Animal.created_at.desc())
                    .limit(101)
                )
                va_rows = list((await self.db.execute(va_stmt)).all())
                if len(va_rows) > 100:
                    village_animals_truncated = True
                    va_rows = va_rows[:100]

                for a_obj, f_name, b_gu, tag_val in va_rows:
                    sc_norm = str(a_obj.species_code or "OTHER").strip().upper()
                    sp_gu = species_meta.get(sc_norm, (sc_norm, sc_norm))[0]
                    village_animals.append(
                        VillageAnimalSummaryItem(
                            id=a_obj.id,
                            animal_code=a_obj.animal_code,
                            bharat_pashudhan_tag=tag_val,
                            species_code=sc_norm,
                            species_name_gu=sp_gu,
                            breed_name_gu=b_gu,
                            sex=a_obj.sex,
                            age_months_estimate=a_obj.age_months_estimate,
                            farmer_name=f_name,
                        )
                    )

        return MapAnimalPopulationResponse(
            scope_level=scope_level,
            district_id=effective_district_id,
            district_name_gu=district_name_gu,
            taluka_id=effective_taluka_id,
            taluka_name_gu=taluka_name_gu,
            village_id=effective_village_id,
            village_name_gu=village_name_gu,
            species_filter=normalized_species,
            total_animals=total_animals,
            species_breakdown=species_breakdown,
            taluka_breakdown=taluka_breakdown,
            village_breakdown=village_breakdown,
            breed_breakdown=breed_breakdown,
            village_animals=village_animals,
            village_animals_truncated=village_animals_truncated,
        )



