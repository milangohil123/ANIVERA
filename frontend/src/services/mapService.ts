/**
 * PashuRakshak Botad — Geospatial and Maps API Client.
 */

export interface VillageMapPoint {
  villageId: string;
  code: string;
  nameGu: string;
  nameEn: string;
  talukaId: string;
  talukaNameGu?: string;
  districtNameGu?: string;
  latitude?: number;
  longitude?: number;
  coordStatus: 'VERIFIED' | 'UNVERIFIED' | 'UNAVAILABLE';
  isPilot: boolean;
  assignedVoName?: string | null;
  googlePlaceId?: string | null;
  formattedAddress?: string | null;
  boundaryGeojson?: any;
}

export interface VillageSurveillanceMapItem {
  villageId: string;
  suspectedCount: number;
  confirmedCount: number;
  notConfirmedCount: number;
  insufficientCount: number;
  latestReportDate?: string;
  statusLabelGu: string;
}

export interface VillageVaccinationMapItem {
  villageId: string;
  totalVaccinatedCount: number;
  totalRegisteredAnimals: number;
  coveragePercentage?: number;
  pendingVaccinations?: number;
  thresholdConfigured: boolean;
  statusLabelGu: string;
}

export interface MapLayersResponse {
  mappedVillages: VillageMapPoint[];
  unmappedVillages: VillageMapPoint[];
  surveillanceLayer: Record<string, VillageSurveillanceMapItem>;
  vaccinationLayer: Record<string, VillageVaccinationMapItem>;
}

import { cachedJsonFetch } from './adminService';

export const mapService = {
  async getLayers(apiBaseUrl: string, _token: string, includeGeometry = false): Promise<MapLayersResponse> {
    const qs = includeGeometry ? '?include_geometry=true' : '';
    return cachedJsonFetch<MapLayersResponse>(
      apiBaseUrl,
      `/api/v1/maps/layers${qs}`,
      {},
      60000
    );
  },
};

