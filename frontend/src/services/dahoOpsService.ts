/**
 * PashuRakshak Botad — Operations Service for DAHO & Veterinary Portals.
 *
 * Coordinates:
 * - Campaigns (/api/v1/campaigns)
 * - Veterinary Camps (/api/v1/veterinary-camps)
 * - Vaccine Inventory (/api/v1/vaccine-inventory)
 * - Disease Surveillance (/api/v1/disease-reports)
 */
import { authService } from './authService';
import { apiCache } from '../utils/apiCache';

async function authFetch(apiBaseUrl: string, path: string, options: RequestInit = {}): Promise<Response> {
  const method = (options.method || 'GET').toUpperCase();
  const isMutation = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method);

  let token = await authService.getValidAccessToken(apiBaseUrl);
  if (!token) {
    const session = authService.getSession();
    token = session?.accessToken || '';
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...(options.headers as Record<string, string> || {}),
  };

  let res = await fetch(`${apiBaseUrl}${path}`, { ...options, headers });

  if (res.status === 401) {
    try {
      const refreshed = await authService.refreshAccessToken(apiBaseUrl);
      headers.Authorization = `Bearer ${refreshed}`;
      res = await fetch(`${apiBaseUrl}${path}`, { ...options, headers });
    } catch (e) {
      console.warn('Session refresh failed during ops request:', e);
    }
  }

  if (isMutation && res.ok) {
    apiCache.invalidate();
  }

  return res;
}

export async function cachedJsonFetch<T>(
  apiBaseUrl: string,
  path: string,
  options: RequestInit = {},
  ttlMs: number = 30000
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET') {
    const res = await authFetch(apiBaseUrl, path, options);
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, `HTTP ${res.status}`));
    }
    return res.json();
  }

  const session = authService.getSession();
  const userPrefix = session?.user?.id || 'guest';
  const fullUrl = `${apiBaseUrl}${path}`;

  return apiCache.fetchWithCache<T>(
    fullUrl,
    async () => {
      const res = await authFetch(apiBaseUrl, path, options);
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(formatApiError(err, `HTTP ${res.status}`));
      }
      return res.json();
    },
    { ttlMs, userTokenPrefix: userPrefix }
  );
}

export interface SpeciesOption {
  code: string;
  name_gu: string;
  name_en: string;
}

export interface TalukaOption {
  id: string;
  code: string;
  name_gu: string;
  name_en: string;
}

export interface VillageWithVO {
  id: string;
  code: string;
  name_gu: string;
  name_en: string;
  taluka_id: string;
  taluka_name_gu?: string;
  taluka_name_en?: string;
  assigned_vo?: {
    user_id: string;
    full_name: string;
    username?: string;
    designation?: string;
  } | null;
}

export interface CampaignCreationMeta {
  species: SpeciesOption[];
  talukas: TalukaOption[];
  villages: VillageWithVO[];
  default_programmes: string[];
}

export interface MonitoringVillageItem {
  village_id: string;
  village_code: string;
  village_name_gu: string;
  village_name_en: string;
  taluka_name?: string | null;
  assigned_vo?: {
    user_id: string;
    full_name: string;
    username?: string;
    designation?: string;
  } | null;
  vo_acceptance_status: 'PENDING_ACCEPTANCE' | 'ACCEPTED' | 'REJECTED' | 'UNASSIGNED';
  rejection_reason?: string | null;
  assigned_at?: string | null;
  eligible_count: number;
  vaccinated_count: number;
  remaining_count: number;
  completion_percentage: number;
  assigned_fws: Array<{
    user_id: string;
    full_name: string;
    username?: string;
    designation?: string;
  }>;
  verification_status?: string | null;
  completion_notes?: string | null;
  evidence_photo_urls?: string[];
}

export interface GeographicDistributionItem {
  unit_id: string;
  code: string;
  name_gu: string;
  name_en: string;
  level: 'DISTRICT' | 'TALUKA' | 'VILLAGE';
  eligible_count: number;
  vaccinated_count: number;
  remaining_count: number;
  completion_percentage: number;
  total_villages_count: number;
}

export interface SpeciesDistributionItem {
  species_code: string;
  species_name_gu: string;
  species_name_en: string;
  eligible_count: number;
  vaccinated_count: number;
  remaining_count: number;
  completion_percentage: number;
}

export interface VaccineStockDemandAnalysis {
  disease_code: string;
  vaccine_code?: string;
  vaccine_name?: string;
  required_doses: number;
  current_stock_doses: number;
  shortage_doses: number;
  is_sufficient: boolean;
  advisory_message_gu: string;
}

export interface CampaignEligibleAnimal {
  animal_id: string;
  animal_code: string;
  tag_number?: string | null;
  species_code: string;
  species_name_gu: string;
  sex: string;
  age_months?: number | null;
  farmer_id: string;
  farmer_name: string;
  farmer_mobile?: string | null;
  village_id: string;
  village_name_gu: string;
  taluka_name_gu?: string | null;
  district_name_gu?: string | null;
  is_vaccinated: boolean;
  vaccinated_date?: string | null;
}

export interface CampaignEligibleAnimalsResponse {
  items: CampaignEligibleAnimal[];
  total_count: number;
  page: number;
  page_size: number;
}

export interface CampaignMonitoringData {
  campaign_id: string;
  campaign_code: string;
  campaign_name: string;
  disease_code?: string;
  campaign_status: string;
  start_date?: string | null;
  end_date?: string | null;
  planned_target_count?: number | null;
  actual_eligible_count: number;
  total_vaccinated_count: number;
  total_remaining_count: number;
  overall_completion_percentage: number;
  assigned_villages_count?: number;
  in_progress_villages_count?: number;
  submitted_villages_count?: number;
  verified_villages_count?: number;
  rejected_villages_count?: number;
  villages: MonitoringVillageItem[];
  district_distribution?: GeographicDistributionItem[];
  taluka_distribution?: GeographicDistributionItem[];
  species_distribution?: SpeciesDistributionItem[];
  vaccine_demand?: VaccineStockDemandAnalysis | null;
}

export interface CampaignItem {
  id: string;
  code: string;
  name: string;
  name_gu?: string;
  name_en?: string;
  disease_code?: string;
  disease_name?: string;
  target_species?: string;
  district_id?: string;
  scope_type?: string;
  target_district_ids?: string[];
  min_age_months?: number | null;
  max_age_months?: number | null;
  coverage_pct?: number | null;
  start_date?: string;
  end_date?: string;
  target_animals_count?: number | null;
  status: 'DRAFT' | 'ACTIVE' | 'CLOSED' | 'CANCELLED';
  created_at?: string;
}

export interface CampItem {
  id: string;
  camp_code?: string;
  campaign_id: string;
  village_id: string;
  organizer_type?: string;
  cooperative_id?: string | null;
  planned_start?: string;
  planned_end?: string;
  location_text?: string | null;
  status: 'PROPOSED' | 'CONFIRMED' | 'RESCHEDULED' | 'CANCELLED' | 'COMPLETED';
  vaccine_availability?: string;
  vaccine_note?: string | null;
  expected_farmers?: number | null;
  created_at: string;
  // Backward compatibility fields
  camp_date?: string;
  camp_type?: 'FIXED' | 'DOORSTEP';
  notes?: string | null;
}

export interface VaccineProductItem {
  id: string;
  code: string;
  name: string;
  disease_code?: string;
  programme_code?: string;
  manufacturer?: string;
  doses_per_vial?: number;
  shelf_life_days?: number;
  storage_temp_celsius?: string | null;
  unit_name?: string;
  active: boolean;
  created_at: string;
}

export interface VaccineLotItem {
  id: string;
  product_id: string;
  district_id?: string;
  batch_number: string;
  manufacturing_date?: string;
  received_date?: string;
  expiry_date?: string;
  initial_quantity?: number;
  quantity_received?: number;
  current_balance?: number;
  quantity_on_hand?: number;
  storage_location?: string;
  status: string;
}

export interface DiseaseReportItem {
  id: string;
  report_id?: string;
  report_no?: string | null;
  animal_id?: string | null;
  farmer_id?: string | null;
  village_id: string;
  disease_code: string;
  report_source?: string;
  report_date?: string;
  status: string;
  symptoms?: string[];
  symptoms_described?: string | null;
  observation_text?: string | null;
  received_at: string;
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  confirmation_basis?: string | null;
  not_confirmed_reason?: string | null;
}

function formatApiError(data: any, fallback: string): string {
  if (!data) return fallback;
  if (typeof data === 'string') return data;
  if (typeof data.detail === 'string') return data.detail;
  if (Array.isArray(data.detail)) {
    return data.detail
      .map((item: any) => {
        const field = item.loc ? item.loc.slice(1).join('.') : '';
        return field ? `${field}: ${item.msg}` : item.msg;
      })
      .join('; ');
  }
  if (data.message && typeof data.message === 'string') return data.message;
  return fallback;
}

export const dahoOpsService = {
  // 1. Campaigns
  async getCreationMeta(apiBaseUrl: string): Promise<CampaignCreationMeta> {
    return cachedJsonFetch<CampaignCreationMeta>(
      apiBaseUrl,
      `/api/v1/campaigns/meta/creation-context`,
      {},
      60000
    );
  },

  async listCampaigns(apiBaseUrl: string, status?: string): Promise<CampaignItem[]> {
    const query = status ? `?status=${status}&limit=100` : '?limit=100';
    return cachedJsonFetch<CampaignItem[]>(
      apiBaseUrl,
      `/api/v1/campaigns${query}`,
      {},
      30000
    );
  },

  async createCampaign(
    apiBaseUrl: string,
    payload: {
      code: string;
      name: string;
      disease_code?: string;
      vaccine_code?: string;
      vaccine_name?: string;
      custom_vaccine_name?: string;
      is_custom_vaccine?: boolean;
      start_date?: string;
      end_date?: string;
      target_animals_count?: number;
      village_ids?: string[];
      district_ids?: string[];
      scope_type?: string;
      min_age_months?: number;
      max_age_months?: number;
      species_codes?: string[];
      interval_months?: number;
      is_recurring_schedule?: boolean;
      notes?: string;
      programmes?: { species_code: string; programme_code: string }[];
    }
  ): Promise<CampaignItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, `ઝુંબેશ બનાવવામાં નિષ્ફળ: HTTP ${res.status}`));
    }
    return res.json();
  },

  async getCampaignMonitoring(apiBaseUrl: string, campaignId: string): Promise<CampaignMonitoringData> {
    return cachedJsonFetch<CampaignMonitoringData>(
      apiBaseUrl,
      `/api/v1/campaigns/${campaignId}/monitoring`,
      {},
      20000
    );
  },

  async getCampaignEligibleAnimals(
    apiBaseUrl: string,
    campaignId: string,
    params?: {
      search?: string;
      species_code?: string;
      status?: string;
      taluka_id?: string;
      village_id?: string;
      page?: number;
      page_size?: number;
    }
  ): Promise<CampaignEligibleAnimalsResponse> {
    const sp = new URLSearchParams();
    if (params?.search) sp.set('search', params.search);
    if (params?.species_code) sp.set('species_code', params.species_code);
    if (params?.status) sp.set('status', params.status);
    if (params?.taluka_id) sp.set('taluka_id', params.taluka_id);
    if (params?.village_id) sp.set('village_id', params.village_id);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.page_size) sp.set('page_size', String(params.page_size));

    const query = sp.toString() ? `?${sp.toString()}` : '';
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns/${campaignId}/eligible-animals${query}`);
    if (!res.ok) throw new Error(`પાત્ર પશુઓની યાદી મેળવવામાં નિષ્ફળ: HTTP ${res.status}`);
    return res.json();
  },

  async activateCampaign(
    apiBaseUrl: string,
    campaignId: string,
    payload: {
      schedule_version_id?: string;
      start_date: string;
      end_date?: string;
    }
  ): Promise<CampaignItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns/${campaignId}/activate`, {
      method: 'POST',
      body: JSON.stringify({
        schedule_version_id: payload.schedule_version_id || null,
        start_date: payload.start_date,
        end_date: payload.end_date || null,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, `ઝુંબેશ સક્રિય કરવામાં નિષ્ફળ: HTTP ${res.status}`));
    }
    return res.json();
  },

  // 2. Camps
  async listCamps(apiBaseUrl: string, status?: string): Promise<CampItem[]> {
    const query = status ? `?status=${status}&limit=100` : '?limit=100';
    const res = await authFetch(apiBaseUrl, `/api/v1/veterinary-camps${query}`);
    if (!res.ok) throw new Error(`કેમ્પ યાદી મેળવવામાં નિષ્ફળ: HTTP ${res.status}`);
    return res.json();
  },

  async proposeCamp(
    apiBaseUrl: string,
    payload: {
      campaign_id: string;
      village_id: string;
      planned_start?: string;
      planned_end?: string;
      organizer_type?: 'GOVERNMENT' | 'COOPERATIVE' | 'JOINT' | 'DOORSTEP';
      location_text?: string;
      vaccine_note?: string;
      expected_farmers?: number;
      camp_date?: string;
      camp_type?: 'FIXED' | 'DOORSTEP';
      notes?: string;
    }
  ): Promise<CampItem> {
    let pStart = payload.planned_start;
    let pEnd = payload.planned_end;
    if (!pStart && payload.camp_date) {
      pStart = `${payload.camp_date}T09:00:00Z`;
      pEnd = `${payload.camp_date}T17:00:00Z`;
    }
    const orgType =
      payload.organizer_type ||
      (payload.camp_type === 'DOORSTEP' ? 'DOORSTEP' : 'GOVERNMENT');

    const res = await authFetch(apiBaseUrl, `/api/v1/veterinary-camps`, {
      method: 'POST',
      body: JSON.stringify({
        campaign_id: payload.campaign_id,
        village_id: payload.village_id,
        organizer_type: orgType,
        planned_start: pStart,
        planned_end: pEnd,
        location_text: payload.location_text || payload.notes || null,
        vaccine_note: payload.vaccine_note || payload.notes || null,
        expected_farmers: payload.expected_farmers ?? 30,
        vaccine_availability: 'UNKNOWN',
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, `કેમ્પ પ્રસ્તાવિત કરવામાં નિષ્ફળ: HTTP ${res.status}`));
    }
    return res.json();
  },

  // 3. Vaccine Inventory
  async listProducts(apiBaseUrl: string): Promise<VaccineProductItem[]> {
    const res = await authFetch(apiBaseUrl, `/api/v1/vaccine-inventory/products?active_only=false`);
    if (!res.ok) throw new Error(`રસી પ્રોડક્ટ યાદી મેળવવામાં નિષ્ફળ: HTTP ${res.status}`);
    return res.json();
  },

  async createProduct(
    apiBaseUrl: string,
    payload: {
      code: string;
      name: string;
      disease_code: string;
      manufacturer: string;
      doses_per_vial: number;
      shelf_life_days: number;
      storage_temp_celsius?: string;
    }
  ): Promise<VaccineProductItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/vaccine-inventory/products`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, `રસી ઉમેરવામાં નિષ્ફળ: HTTP ${res.status}`));
    }
    return res.json();
  },

  async listLots(apiBaseUrl: string): Promise<VaccineLotItem[]> {
    try {
      return await cachedJsonFetch<VaccineLotItem[]>(
        apiBaseUrl,
        `/api/v1/vaccine-inventory/lots?limit=100`,
        {},
        30000
      );
    } catch {
      return [];
    }
  },

  // 4. Disease Surveillance
  async listDiseaseReports(apiBaseUrl: string): Promise<DiseaseReportItem[]> {
    const data = await cachedJsonFetch<any[]>(
      apiBaseUrl,
      `/api/v1/disease-reports?limit=100`,
      {},
      30000
    ).catch(() => []);
    if (!Array.isArray(data)) return [];
    return data.map((r: any) => {
      const actualId = r.id || r.report_id || '';
      return {
        ...r,
        id: actualId || String(Math.random()),
        report_id: r.report_id || r.id || '',
        report_no: r.report_no || (actualId ? `REP-${String(actualId).substring(0, 8).toUpperCase()}` : 'અહેવાલ'),
      };
    });
  },

  async decideDiseaseReport(
    apiBaseUrl: string,
    reportId: string,
    payload: {
      action: 'CONFIRM' | 'DISPROVE' | 'INSUFFICIENT';
      confirmation_basis?: string;
      not_confirmed_reason?: string;
    }
  ): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/disease-reports/${reportId}/decide`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, 'રોગ અહેવાલ ચકાસણી નિર્ણય નિષ્ફળ.'));
    }
    return res.json();
  },

  // 5. Campaign Staff Assignment
  async assignCampaignWorker(
    apiBaseUrl: string,
    campaignId: string,
    payload: { village_id: string; worker_user_id: string }
  ): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns/${campaignId}/assignments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, 'કાર્યકર સોંપણી નિષ્ફળ.'));
    }
    return res.json();
  },

  async assignCampaignWorkersBulk(
    apiBaseUrl: string,
    campaignId: string,
    payload: { village_ids: string[]; worker_user_id: string; role_type?: string }
  ): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns/${campaignId}/assignments/bulk`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, 'બહુવિધ ગામોની કાર્યકર સોંપણી નિષ્ફળ.'));
    }
    return res.json();
  },

  // 6. Campaign Village Verification Workflow
  async submitVillageVerification(
    apiBaseUrl: string,
    campaignId: string,
    villageId: string,
    payload: {
      animals_visited_count?: number;
      vaccinations_completed_count?: number;
      pending_animals_count?: number;
      field_observations?: string;
      completion_notes?: string;
      evidence_photo_urls?: string[];
    }
  ): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns/${campaignId}/villages/${villageId}/submit-verification`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, 'કામગીરી ચકાસણી સબમિશન નિષ્ફળ.'));
    }
    return res.json();
  },

  async verifyVillageCompletion(
    apiBaseUrl: string,
    campaignId: string,
    villageId: string,
    payload: {
      decision: 'APPROVE' | 'REJECT' | 'REOPEN';
      review_notes?: string;
      rejection_reason?: string;
    }
  ): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns/${campaignId}/villages/${villageId}/verify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(formatApiError(err, 'ચકાસણી સમીક્ષા નિર્ણય નિષ્ફળ.'));
    }
    return res.json();
  },

  async listVillageVerifications(
    apiBaseUrl: string,
    campaignId: string,
    statusFilter?: string
  ): Promise<any[]> {
    const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const res = await authFetch(apiBaseUrl, `/api/v1/campaigns/${campaignId}/verifications${qs}`);
    if (!res.ok) return [];
    return res.json();
  },
};

