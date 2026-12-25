"""Pydantic v2 schemas for Maps and Geospatial Services domain."""
import uuid
from datetime import date
from typing import Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class VillageMapPoint(BaseModel):
    """Village geographic data point with official boundary and metadata."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    village_id: uuid.UUID = Field(..., alias="villageId")
    code: str
    name_gu: str = Field(..., alias="nameGu")
    name_en: Optional[str] = Field(None, alias="nameEn")
    taluka_id: Optional[uuid.UUID] = Field(None, alias="talukaId")
    taluka_name_gu: Optional[str] = Field(None, alias="talukaNameGu")
    district_name_gu: Optional[str] = Field(None, alias="districtNameGu")
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    coord_status: str = Field("UNAVAILABLE", alias="coordStatus")
    is_pilot: bool = Field(False, alias="isPilot")
    assigned_vo_name: Optional[str] = Field(None, alias="assignedVoName")
    google_place_id: Optional[str] = Field(None, alias="googlePlaceId")
    formatted_address: Optional[str] = Field(None, alias="formattedAddress")
    boundary_geojson: Optional[Dict] = Field(None, alias="boundaryGeojson")


class VillageSurveillanceMapItem(BaseModel):
    """Surveillance layer metrics per village."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    village_id: uuid.UUID = Field(..., alias="villageId")
    suspected_count: int = Field(0, alias="suspectedCount")
    confirmed_count: int = Field(0, alias="confirmedCount")
    not_confirmed_count: int = Field(0, alias="notConfirmedCount")
    insufficient_count: int = Field(0, alias="insufficientCount")
    latest_report_date: Optional[date] = Field(None, alias="latestReportDate")
    status_label_gu: str = Field(..., alias="statusLabelGu")


class VillageVaccinationMapItem(BaseModel):
    """Vaccination coverage layer metrics per village."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    village_id: uuid.UUID = Field(..., alias="villageId")
    total_vaccinated_count: int = Field(0, alias="totalVaccinatedCount")
    total_registered_animals: int = Field(0, alias="totalRegisteredAnimals")
    coverage_percentage: float = Field(0.0, alias="coveragePercentage")
    pending_vaccinations: int = Field(0, alias="pendingVaccinations")
    threshold_configured: bool = Field(False, alias="thresholdConfigured")
    status_label_gu: str = Field("માહિતી ઉપલબ્ધ નથી", alias="statusLabelGu")


class MapLayersResponse(BaseModel):
    """Consolidated geospatial layers response strictly scope-enforced."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    mapped_villages: List[VillageMapPoint] = Field(..., alias="mappedVillages", description="Only VERIFIED coordinates")
    unmapped_villages: List[VillageMapPoint] = Field(..., alias="unmappedVillages", description="સ્થાન ઉપલબ્ધ નથી list")
    surveillance_layer: Dict[str, VillageSurveillanceMapItem] = Field(..., alias="surveillanceLayer")
    vaccination_layer: Dict[str, VillageVaccinationMapItem] = Field(..., alias="vaccinationLayer")


class SpeciesPopulationItem(BaseModel):
    """Aggregated species-level animal count and percentage share."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    species_code: str
    name_gu: str
    name_en: str
    count: int = 0
    percentage: float = 0.0


class LocationPopulationItem(BaseModel):
    """Sub-location (taluka or village) animal count breakdown with per-species counts."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    location_id: uuid.UUID
    code: Optional[str] = None
    name_gu: str
    name_en: str
    total_animals: int = 0
    species_counts: Dict[str, int] = Field(default_factory=dict)


class BreedPopulationItem(BaseModel):
    """Breed-level animal count derived from configured breed master data."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    breed_id: Optional[uuid.UUID] = None
    breed_name_gu: str
    breed_name_en: str
    species_code: str
    count: int = 0
    percentage: float = 0.0


class VillageAnimalSummaryItem(BaseModel):
    """Registered active animal item shown for an authorized selected village."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: uuid.UUID
    animal_code: Optional[str] = None
    bharat_pashudhan_tag: Optional[str] = None
    species_code: str
    species_name_gu: str
    breed_name_gu: Optional[str] = None
    sex: str = "UNKNOWN"
    age_months_estimate: Optional[int] = None
    farmer_name: Optional[str] = None


class MapAnimalPopulationResponse(BaseModel):
    """Strict parent-child scoped animal population analytics for map drawers."""
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    scope_level: str
    district_id: Optional[uuid.UUID] = None
    district_name_gu: Optional[str] = None
    taluka_id: Optional[uuid.UUID] = None
    taluka_name_gu: Optional[str] = None
    village_id: Optional[uuid.UUID] = None
    village_name_gu: Optional[str] = None
    species_filter: Optional[str] = None
    total_animals: int = 0
    species_breakdown: List[SpeciesPopulationItem] = Field(default_factory=list)
    taluka_breakdown: List[LocationPopulationItem] = Field(default_factory=list)
    village_breakdown: List[LocationPopulationItem] = Field(default_factory=list)
    breed_breakdown: List[BreedPopulationItem] = Field(default_factory=list)
    village_animals: List[VillageAnimalSummaryItem] = Field(default_factory=list)
    village_animals_truncated: bool = False


