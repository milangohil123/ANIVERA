/**
 * PashuRakshak Inference & Analytics API Service Layer
 * Interfaces strictly with PostgreSQL-backed /api/v1/analytics endpoints.
 */
import { cachedJsonFetch } from './adminService';

export interface AnalyticsMetadata {
  districts: Array<{ id: string; code: string; name_en: string; name_gu: string }>;
  talukas: Array<{ id: string; district_id: string; code: string; name_en: string; name_gu: string }>;
  programmes: Array<{ code: string; name_en: string; name_gu: string }>;
  vaccines: Array<{ code: string; name_en: string; name_gu: string; disease_code: string }>;
  diseases: Array<{ code: string; name_en: string; name_gu: string; color?: string }>;
  species: Array<{ code: string; name_en: string; name_gu: string }>;
  user_role: string;
  can_select_all_districts: boolean;
}

export interface VaccinationAnalyticsParams {
  programme_code?: string;
  vaccine_code?: string;
  disease_code?: string;
  start_date?: string;
  end_date?: string;
  district_ids?: string[];
  taluka_ids?: string[];
  village_ids?: string[];
  species_codes?: string[];
}

export interface VaccinationAnalyticsResponse {
  kpis: {
    total_eligible_animals: number;
    vaccinated_animals: number;
    pending_animals: number;
    coverage_percentage: number;
    total_programmes: number;
    total_doses_administered: number;
  };
  filters_applied: Record<string, any>;
  graphs: {
    coverage: {
      eligible: number;
      vaccinated: number;
      pending: number;
      coverage_pct: number;
      total_doses: number;
    };
    programme_progress: Array<{
      programme_code: string;
      programme_name: string;
      vaccinated_count: number;
      pending_count: number;
      total_target: number;
      coverage_pct: number;
    }>;
    district_comparison: Array<{
      district_id: string;
      district_name_gu: string;
      district_name_en: string;
      eligible_count: number;
      vaccinated_count: number;
      pending_count: number;
      coverage_pct: number;
    }>;
    species_comparison: Array<{
      species_code: string;
      species_name_gu: string;
      species_name_en: string;
      eligible_count: number;
      vaccinated_count: number;
      pending_count: number;
      coverage_pct: number;
    }>;
    time_trend: Array<{
      period: string;
      label: string;
      value: number;
      cumulative: number;
    }>;
  };
}

export interface DiseaseAnalyticsParams {
  disease_code?: string;
  status?: string;
  start_date?: string;
  end_date?: string;
  district_ids?: string[];
  taluka_ids?: string[];
  village_ids?: string[];
  species_codes?: string[];
}

export interface DiseaseAnalyticsResponse {
  kpis: {
    total_disease_reports: number;
    confirmed_cases: number;
    pending_disease_reports: number;
    completed_verified_cases: number;
    distinct_diseases_count: number;
  };
  filters_applied: Record<string, any>;
  graphs: {
    disease_wise_reports: Array<{
      disease_code: string;
      disease_name_gu: string;
      disease_name_en: string;
      total_cases: number;
      confirmed_cases: number;
      suspected_cases: number;
      percentage: number;
    }>;
    cases_trend: Array<{
      period: string;
      label: string;
      total_reports: number;
      confirmed_cases: number;
      suspected_cases: number;
    }>;
    district_comparison: Array<{
      district_id: string;
      district_name_gu: string;
      district_name_en: string;
      total_cases: number;
      confirmed_cases: number;
      pending_cases: number;
    }>;
    species_distribution: Array<{
      species_code: string;
      species_name_gu: string;
      case_count: number;
      percentage: number;
    }>;
    status_breakdown: Array<{
      status: string;
      label_gu: string;
      count: number;
      percentage: number;
    }>;
    regional_hotspots: Array<{
      taluka_id: string;
      taluka_name_gu: string;
      district_name_gu: string;
      case_count: number;
      confirmed_count: number;
      risk_level: 'HIGH' | 'MODERATE' | 'LOW';
    }>;
  };
}

function buildQueryString(params: Record<string, any>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      value.forEach((v) => {
        if (v) query.append(key, String(v));
      });
    } else {
      query.append(key, String(value));
    }
  }
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

export const analyticsService = {
  async getMetadata(apiBaseUrl: string, _token: string): Promise<AnalyticsMetadata> {
    try {
      return await cachedJsonFetch<AnalyticsMetadata>(apiBaseUrl, `/api/v1/analytics/metadata`, {}, 120000);
    } catch {
      return cachedJsonFetch<AnalyticsMetadata>(apiBaseUrl, `/api/v1/reports/analytics/metadata`, {}, 120000);
    }
  },

  async getVaccinationAnalytics(
    apiBaseUrl: string,
    _token: string,
    params: VaccinationAnalyticsParams = {}
  ): Promise<VaccinationAnalyticsResponse> {
    const qs = buildQueryString(params);
    try {
      return await cachedJsonFetch<VaccinationAnalyticsResponse>(apiBaseUrl, `/api/v1/analytics/vaccination${qs}`, {}, 30000);
    } catch {
      return cachedJsonFetch<VaccinationAnalyticsResponse>(apiBaseUrl, `/api/v1/reports/analytics/vaccination${qs}`, {}, 30000);
    }
  },

  async getDiseaseAnalytics(
    apiBaseUrl: string,
    _token: string,
    params: DiseaseAnalyticsParams = {}
  ): Promise<DiseaseAnalyticsResponse> {
    const qs = buildQueryString(params);
    try {
      return await cachedJsonFetch<DiseaseAnalyticsResponse>(apiBaseUrl, `/api/v1/analytics/disease${qs}`, {}, 30000);
    } catch {
      return cachedJsonFetch<DiseaseAnalyticsResponse>(apiBaseUrl, `/api/v1/reports/analytics/disease${qs}`, {}, 30000);
    }
  },
};
