/**
 * PashuRakshak Botad — DAHO Administration API Service.
 *
 * Implements communication with backend /api/v1/administration/* endpoints:
 * - Talukas, Villages, Gram Panchayats, and Dairy Cooperatives
 * - Veterinary Officer and Field Worker staff management
 * - Village-to-VO assignment lifecycle
 * - Authenticated token handling with automatic refresh
 */
import { authService } from './authService';
import { apiCache } from '../utils/apiCache';
import { invalidateCacheForMutation } from '../lib/queryClient';

export interface DistrictSummary {
  id: string;
  code: string;
  name_en: string;
  name_gu: string;
  name_hi?: string;
  active: boolean;
  taluka_count: number;
  village_count: number;
  gram_panchayat_count: number;
  cooperative_count: number;
  vo_count: number;
  fw_count: number;
  total_animals?: number;
  total_farmers?: number;
  total_vaccinations?: number;
  pending_vaccinations?: number;
  active_disease_reports?: number;
}

export interface DistrictItem {
  id: string;
  code: string;
  name_gu: string;
  name_en: string;
  name_hi?: string;
  active: boolean;
}

export interface MapSpeciesPopulationItem {
  species_code: string;
  name_gu: string;
  name_en: string;
  count: number;
  percentage: number;
}

export interface MapLocationPopulationItem {
  location_id: string;
  code?: string;
  name_gu: string;
  name_en: string;
  total_animals: number;
  species_counts: Record<string, number>;
}

export interface MapBreedPopulationItem {
  breed_id?: string;
  breed_name_gu: string;
  breed_name_en: string;
  species_code: string;
  count: number;
  percentage: number;
}

export interface MapVillageAnimalSummaryItem {
  id: string;
  animal_code?: string;
  bharat_pashudhan_tag?: string;
  species_code: string;
  species_name_gu: string;
  breed_name_gu?: string;
  sex: string;
  age_months_estimate?: number;
  farmer_name?: string;
}

export interface MapAnimalPopulationData {
  scope_level: string;
  district_id?: string;
  district_name_gu?: string;
  taluka_id?: string;
  taluka_name_gu?: string;
  village_id?: string;
  village_name_gu?: string;
  species_filter?: string;
  total_animals: number;
  species_breakdown: MapSpeciesPopulationItem[];
  taluka_breakdown: MapLocationPopulationItem[];
  village_breakdown: MapLocationPopulationItem[];
  breed_breakdown: MapBreedPopulationItem[];
  village_animals: MapVillageAnimalSummaryItem[];
  village_animals_truncated: boolean;
}

export interface SuperAdminChartsData {
  disease_surveillance: {
    total_reports: number;
    confirmed_cases: number;
    suspected_cases: number;
    by_disease: Array<{
      disease_code: string;
      name_gu: string;
      name_en: string;
      color: string;
      total: number;
      confirmed: number;
      suspected: number;
      under_investigation: number;
      resolved: number;
      percentage: number;
    }>;
    monthly_trend: Array<{
      month: string;
      month_key: string;
      reports: number;
      confirmed: number;
    }>;
  };
  vaccination_analytics: {
    total_vaccinations: number;
    by_programme: Array<{
      programme_code: string;
      name_gu: string;
      name_en: string;
      color: string;
      doses: number;
      percentage: number;
    }>;
    monthly_trend: Array<{
      month: string;
      month_key: string;
      doses: number;
    }>;
  };
  species_distribution: {
    total_animals: number;
    by_species: Array<{
      species_code: string;
      name_gu: string;
      name_en: string;
      color: string;
      count: number;
      percentage: number;
    }>;
    by_sex: {
      MALE: number;
      FEMALE: number;
      UNKNOWN: number;
    };
  };
  district_performance: Array<{
    district_id: string;
    name_en: string;
    name_gu: string;
    code: string;
    animal_count: number;
    vaccination_count: number;
    disease_count: number;
    coverage_pct: number;
    daho_name?: string;
    is_assigned: boolean;
  }>;
}

export interface TalukaItem {
  id: string;
  district_id: string;
  code: string;
  name_gu: string;
  name_en: string;
}

export interface VillageItem {
  id: string;
  district_id: string;
  taluka_id: string;
  code: string;
  name_gu: string;
  name_en: string;
  census_code?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  coord_status: 'VERIFIED' | 'UNVERIFIED' | 'APPROXIMATE' | 'UNAVAILABLE';
  is_pilot: boolean;
  active: boolean;
  created_at: string;
  google_place_id?: string | null;
  formatted_address?: string | null;
  location_source?: string | null;
}

export interface GramPanchayatItem {
  id: string;
  taluka_id: string;
  code: string;
  name_gu: string;
  name_en: string;
  active: boolean;
  associated_village_ids: string[];
}

export interface CooperativeItem {
  id: string;
  code: string;
  name_gu: string;
  name_en: string;
  org_type: string;
  status: string;
  served_village_ids: string[];
}

export interface StaffItem {
  id: string;
  full_name: string;
  role?: string | null;
  username?: string | null;
  mobile_e164?: string | null;
  designation?: string | null;
  organisation?: string | null;
  office_name?: string | null;
  employee_ref?: string | null;
  status: string;
  assigned_village_ids: string[];
  created_at: string;
}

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
      console.warn('Session refresh failed during admin request:', e);
    }
  }

  if (isMutation && res.ok) {
    invalidateCacheForMutation(path);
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
      const err = await res.json().catch(() => ({ detail: 'વિનંતી નિષ્ફળ રહી' }));
      throw new Error(err.detail || `HTTP ${res.status}`);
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
        const err = await res.json().catch(() => ({ detail: 'માહિતી મેળવવામાં નિષ્ફળ' }));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      return res.json();
    },
    { ttlMs, userTokenPrefix: userPrefix }
  );
}

export const adminService = {
  // 1. District Summary
  async getDistrictSummary(apiBaseUrl: string, districtId: string): Promise<DistrictSummary> {
    return cachedJsonFetch<DistrictSummary>(
      apiBaseUrl,
      `/api/v1/administration/districts/${districtId}/summary`,
      {},
      30000
    );
  },

  async listDistricts(apiBaseUrl: string): Promise<DistrictItem[]> {
    return cachedJsonFetch<DistrictItem[]>(
      apiBaseUrl,
      `/api/v1/administration/districts?active_only=true`,
      {},
      120000
    );
  },

  async getActiveDistrict(apiBaseUrl: string): Promise<DistrictItem> {
    const dists = await this.listDistricts(apiBaseUrl);
    if (!dists || dists.length === 0) {
      throw new Error('કોઈ સક્રિય જિલ્લો મળ્યો નથી');
    }
    const session = authService.getSession();
    const storedId = (session?.user as any)?.assigned_district_ids?.[0] || localStorage.getItem('pashurakshak_active_district_id');
    if (storedId) {
      const match = dists.find((d) => d.id === storedId);
      if (match) return match;
    }
    return dists[0];
  },

  // 2. Talukas
  async listTalukas(
    apiBaseUrl: string,
    districtId?: string,
    districtIds?: string[]
  ): Promise<TalukaItem[]> {
    const params = new URLSearchParams({ limit: '500' });
    if (districtId) params.append('district_id', districtId);
    if (districtIds && districtIds.length > 0) params.append('district_ids', districtIds.join(','));
    return cachedJsonFetch<TalukaItem[]>(
      apiBaseUrl,
      `/api/v1/administration/talukas?${params.toString()}`,
      {},
      60000
    );
  },

  async createTaluka(
    apiBaseUrl: string,
    payload: { district_id: string; code: string; name_gu: string; name_en: string }
  ): Promise<TalukaItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/talukas`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `તાલુકો બનાવવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async updateTaluka(
    apiBaseUrl: string,
    talukaId: string,
    payload: { name_gu?: string; name_en?: string }
  ): Promise<TalukaItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/talukas/${talukaId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `તાલુકો સુધારવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  // 3. Villages
  async listVillages(
    apiBaseUrl: string,
    districtId?: string,
    talukaId?: string,
    talukaIds?: string[],
    districtIds?: string[]
  ): Promise<VillageItem[]> {
    const params = new URLSearchParams({ limit: '2000' });
    if (districtId) params.append('district_id', districtId);
    if (talukaId) params.append('taluka_id', talukaId);
    if (districtIds && districtIds.length > 0) params.append('district_ids', districtIds.join(','));
    if (talukaIds && talukaIds.length > 0) params.append('taluka_ids', talukaIds.join(','));

    return cachedJsonFetch<VillageItem[]>(
      apiBaseUrl,
      `/api/v1/administration/villages?${params.toString()}`,
      {},
      60000
    );
  },

  async createVillage(
    apiBaseUrl: string,
    payload: {
      district_id: string;
      taluka_id: string;
      code: string;
      name_gu: string;
      name_en: string;
      census_code?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      is_pilot?: boolean;
      google_place_id?: string | null;
      formatted_address?: string | null;
      location_source?: string | null;
    }
  ): Promise<VillageItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/villages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ બનાવવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async updateVillage(
    apiBaseUrl: string,
    villageId: string,
    payload: {
      name_gu?: string;
      name_en?: string;
      census_code?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      is_pilot?: boolean;
      active?: boolean;
      google_place_id?: string | null;
      formatted_address?: string | null;
      location_source?: string | null;
    }
  ): Promise<VillageItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/villages/${villageId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ સુધારવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  // 4. Gram Panchayats
  async listGramPanchayats(apiBaseUrl: string, districtId?: string): Promise<GramPanchayatItem[]> {
    const params = new URLSearchParams({ limit: '100' });
    if (districtId) params.append('district_id', districtId);

    const res = await authFetch(apiBaseUrl, `/api/v1/administration/gram-panchayats?${params.toString()}`);
    if (!res.ok) throw new Error(`ગ્રામ પંચાયત યાદી મેળવવામાં નિષ્ફળ: HTTP ${res.status}`);
    return res.json();
  },

  async createGramPanchayat(
    apiBaseUrl: string,
    payload: { taluka_id: string; code: string; name_gu: string; name_en: string }
  ): Promise<GramPanchayatItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/gram-panchayats`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગ્રામ પંચાયત બનાવવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async updateGramPanchayat(
    apiBaseUrl: string,
    gpId: string,
    payload: { name_gu?: string; name_en?: string; active?: boolean }
  ): Promise<GramPanchayatItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/gram-panchayats/${gpId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગ્રામ પંચાયત સુધારવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async mapGPVillage(apiBaseUrl: string, gpId: string, villageId: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/gram-panchayats/${gpId}/villages`, {
      method: 'POST',
      body: JSON.stringify({ village_id: villageId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ લિંક કરવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  // 5. Cooperatives
  async listCooperatives(apiBaseUrl: string): Promise<CooperativeItem[]> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/cooperatives?limit=100`);
    if (!res.ok) throw new Error(`સહકારી મંડળી યાદી મેળવવામાં નિષ્ફળ: HTTP ${res.status}`);
    return res.json();
  },

  async createCooperative(
    apiBaseUrl: string,
    payload: { code: string; name_gu: string; name_en: string; org_type?: string }
  ): Promise<CooperativeItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/cooperatives`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `સહકારી મંડળી બનાવવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async updateCooperative(
    apiBaseUrl: string,
    coopId: string,
    payload: { name_gu?: string; name_en?: string; org_type?: string; status?: string }
  ): Promise<CooperativeItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/cooperatives/${coopId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `સહકારી મંડળી સુધારવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async mapCooperativeVillage(apiBaseUrl: string, coopId: string, villageId: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/cooperatives/${coopId}/villages`, {
      method: 'POST',
      body: JSON.stringify({ village_id: villageId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ મેપ કરવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  // 6. Veterinary Officers
  async listVeterinaryOfficers(apiBaseUrl: string, districtId?: string): Promise<StaffItem[]> {
    const params = new URLSearchParams({ limit: '100' });
    if (districtId) params.append('district_id', districtId);

    const res = await authFetch(apiBaseUrl, `/api/v1/administration/veterinary-officers?${params.toString()}`);
    if (!res.ok) throw new Error(`વેટરનરી અધિકારી યાદી મેળવવામાં નિષ્ફળ: HTTP ${res.status}`);
    return res.json();
  },

  async createVeterinaryOfficer(
    apiBaseUrl: string,
    payload: {
      full_name: string;
      username: string;
      password: string;
      mobile_e164?: string;
      designation?: string;
      office_name?: string;
      employee_ref?: string;
    }
  ): Promise<StaffItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/veterinary-officers`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `વેટરનરી અધિકારી બનાવવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async updateVOStatus(apiBaseUrl: string, voUserId: string, targetStatus: string, reason?: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/veterinary-officers/${voUserId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: targetStatus, reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `સ્થિતિ બદલવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  // 7. Field Workers
  async listFieldWorkers(apiBaseUrl: string, districtId?: string): Promise<StaffItem[]> {
    const params = new URLSearchParams({ limit: '100' });
    if (districtId) params.append('district_id', districtId);

    const res = await authFetch(apiBaseUrl, `/api/v1/administration/field-workers?${params.toString()}`);
    if (!res.ok) throw new Error(`ક્ષેત્રીય કાર્યકર યાદી મેળવવામાં નિષ્ફળ: HTTP ${res.status}`);
    return res.json();
  },

  async createFieldWorker(
    apiBaseUrl: string,
    payload: {
      full_name: string;
      username: string;
      password: string;
      mobile_e164?: string;
      designation?: string;
      organisation?: string;
    }
  ): Promise<StaffItem> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/field-workers`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ક્ષેત્રીય કાર્યકર બનાવવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async updateFWStatus(apiBaseUrl: string, fwUserId: string, targetStatus: string, reason?: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/field-workers/${fwUserId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: targetStatus, reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `સ્થિતિ બદલવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  // 8. Village Assignment
  async assignVOVillage(apiBaseUrl: string, voUserId: string, villageId: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/assignments/vo-village`, {
      method: 'POST',
      body: JSON.stringify({ user_id: voUserId, village_id: villageId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ સોંપણી નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  async assignVOVillagesBulk(apiBaseUrl: string, voUserId: string, villageIds: string[]): Promise<{ assigned_count: number; message: string }> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/assignments/vo-village/bulk`, {
      method: 'POST',
      body: JSON.stringify({ user_id: voUserId, village_ids: villageIds }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામોની સામૂહિક સોંપણી નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async endVOVillage(apiBaseUrl: string, voUserId: string, villageId: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/assignments/vo-village/end`, {
      method: 'POST',
      body: JSON.stringify({ user_id: voUserId, village_id: villageId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ સોંપણી સમાપ્ત કરવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  async assignFWVillage(apiBaseUrl: string, fwUserId: string, villageId: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/assignments/fw-village`, {
      method: 'POST',
      body: JSON.stringify({ user_id: fwUserId, village_id: villageId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ સોંપણી નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  async assignFWVillagesBulk(apiBaseUrl: string, fwUserId: string, villageIds: string[]): Promise<{ assigned_count: number; message: string }> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/assignments/fw-village/bulk`, {
      method: 'POST',
      body: JSON.stringify({ user_id: fwUserId, village_ids: villageIds }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામોની સામૂહિક સોંપણી નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async assignTahoStaffVillages(apiBaseUrl: string, userId: string, villageIds: string[]): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/staff/assign-villages`, {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, village_ids: villageIds }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'સ્ટાફ ગામ સોંપણી નિષ્ફળ' }));
      throw new Error(err.detail || `સ્ટાફ ગામ સોંપણી નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async endFWVillage(apiBaseUrl: string, fwUserId: string, villageId: string): Promise<void> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/assignments/fw-village/end`, {
      method: 'POST',
      body: JSON.stringify({ user_id: fwUserId, village_id: villageId }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ગામ સોંપણી સમાપ્ત કરવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
  },

  // ============================================================================
  // SUPER_ADMIN State-Level Administration Methods
  // ============================================================================
  async getSuperAdminOverview(apiBaseUrl: string): Promise<any> {
    return cachedJsonFetch<any>(
      apiBaseUrl,
      `/api/v1/administration/super-admin/overview`,
      {},
      30000
    );
  },

  async getSuperAdminCharts(apiBaseUrl: string): Promise<SuperAdminChartsData> {
    return cachedJsonFetch<SuperAdminChartsData>(
      apiBaseUrl,
      `/api/v1/administration/super-admin/charts-analytics`,
      {},
      45000
    );
  },

  async createDahoAccount(apiBaseUrl: string, payload: {
    full_name: string;
    username: string;
    email: string;
    mobile_e164: string;
    designation?: string;
    organisation?: string;
    district_id?: string;
    password: string;
  }): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/super-admin/daho-accounts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `DAHO એકાઉન્ટ બનાવવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async reassignDistrict(apiBaseUrl: string, districtId: string, newDahoUserId: string, reason: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/districts/${districtId}/reassign`, {
      method: 'POST',
      body: JSON.stringify({ new_daho_user_id: newDahoUserId, reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `જિલ્લા પુનઃસોંપણી નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async releaseDistrict(apiBaseUrl: string, districtId: string, reason: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/districts/${districtId}/release`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `જિલ્લા મુક્તિ નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async getDistrictHierarchy(apiBaseUrl: string, districtId: string): Promise<any> {
    return cachedJsonFetch<any>(
      apiBaseUrl,
      `/api/v1/administration/districts/${districtId}/hierarchy`,
      {},
      60000
    );
  },

  async saveCustomJurisdiction(apiBaseUrl: string, districtId: string, boundaryGeojson: any, reason: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/districts/${districtId}/custom-boundary`, {
      method: 'POST',
      body: JSON.stringify({ boundary_geojson: boundaryGeojson, reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `કસ્ટમ કાર્યક્ષેત્ર સેવ કરવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async validateGeodataImport(apiBaseUrl: string, payload: {
    source_name: string;
    dataset_version?: string;
    features: any[];
  }): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/geography/validate-import`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ભૌગોલિક ડેટાસેટ ચકાસણી નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async commitGeodataImport(apiBaseUrl: string, payload: {
    district_id: string;
    source_name?: string;
    dataset_version?: string;
    talukas?: any[];
    relink_existing_names?: boolean;
    features?: any[];
  }): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/geography/commit-import`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `ભૌગોલિક ડેટા આયાત સેવ કરવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async seedOfficialHierarchy(apiBaseUrl: string, districtId: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/districts/${districtId}/seed-official-hierarchy`, {
      method: 'POST',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'નિષ્ફળ' }));
      throw new Error(err.detail || `સત્તાવાર વહીવટી માળખું સિંક કરવામાં નિષ્ફળ: HTTP ${res.status}`);
    }
    return res.json();
  },

  async getGujaratStateMap(apiBaseUrl: string): Promise<any> {
    return cachedJsonFetch<any>(
      apiBaseUrl,
      `/api/v1/maps/state/gujarat`,
      {},
      600000 // 10 minutes cache for state GeoJSON
    );
  },

  async listDistrictsGeoJson(apiBaseUrl: string): Promise<any> {
    return this.getGujaratStateMap(apiBaseUrl);
  },

  async getDistrictTalukasGeoJson(apiBaseUrl: string, districtId?: string): Promise<any> {
    // 1. Fetch live Talukas GeoJSON via cachedJsonFetch (10m TTL + in-flight deduplication)
    const url = districtId
      ? `/api/v1/maps/talukas-geojson?district_id=${districtId}`
      : `/api/v1/maps/talukas-geojson`;
    try {
      const data = await cachedJsonFetch<any>(apiBaseUrl, url, {}, 600000);
      if (data && data.features && data.features.length >= (districtId ? 1 : 50)) {
        return data;
      }
    } catch (e) {
      console.warn('API talukas fetch error, falling back to static cache:', e);
    }

    // 2. Cached fallback to static GeoJSON asset
    try {
      const staticCacheKey = `static:/data/gujarat_talukas.geojson`;
      const fullTalukas = await apiCache.fetchWithCache<any>(
        staticCacheKey,
        async () => {
          const localRes = await fetch('/data/gujarat_talukas.geojson');
          if (!localRes.ok) throw new Error(`HTTP ${localRes.status}`);
          return localRes.json();
        },
        { ttlMs: 600000, userTokenPrefix: 'static' }
      );
      if (fullTalukas) {
        if (districtId) {
          const targetDid = districtId.toLowerCase();
          const filtered = (fullTalukas.features || []).filter(
            (f: any) => String(f.properties?.district_id || '').toLowerCase() === targetDid
          );
          return { type: 'FeatureCollection', features: filtered };
        }
        return fullTalukas;
      }
    } catch (err) {
      console.warn('Static talukas fallback error:', err);
    }

    throw new Error('તાલુકા પોલિગોન સીમાઓ મેળવવામાં નિષ્ફળ');
  },

  async getDistrictVillagesGeoJson(apiBaseUrl: string, districtId: string): Promise<any> {
    const data = await cachedJsonFetch<any>(
      apiBaseUrl,
      `/api/v1/maps/districts/${encodeURIComponent(districtId)}/villages-geojson`,
      {},
      600000
    );
    const targetDid = districtId.toLowerCase();
    return {
      ...data,
      type: 'FeatureCollection',
      features: (data?.features || []).filter(
        (f: any) => !f?.properties?.district_id || String(f.properties.district_id).toLowerCase() === targetDid
      ),
    };
  },

  async getTalukaVillagesGeoJson(apiBaseUrl: string, talukaId: string, districtId?: string): Promise<any> {
    const qs = districtId ? `?district_id=${encodeURIComponent(districtId)}` : '';
    const data = await cachedJsonFetch<any>(
      apiBaseUrl,
      `/api/v1/maps/talukas/${encodeURIComponent(talukaId)}/villages-geojson${qs}`,
      {},
      600000
    );
    const targetTid = talukaId.toLowerCase();
    const targetDid = districtId?.toLowerCase();
    return {
      ...data,
      type: 'FeatureCollection',
      features: (data?.features || []).filter((f: any) => {
        const fTid = String(f?.properties?.taluka_id || '').toLowerCase();
        const fDid = String(f?.properties?.district_id || '').toLowerCase();
        if (fTid && fTid !== targetTid) return false;
        if (targetDid && fDid && fDid !== targetDid) return false;
        return true;
      }),
    };
  },

  async getMapAnimalPopulation(
    apiBaseUrl: string,
    params?: {
      districtId?: string;
      talukaId?: string;
      villageId?: string;
      speciesCode?: string;
    }
  ): Promise<MapAnimalPopulationData> {
    const q = new URLSearchParams();
    if (params?.districtId) q.set('district_id', params.districtId);
    if (params?.talukaId) q.set('taluka_id', params.talukaId);
    if (params?.villageId) q.set('village_id', params.villageId);
    if (params?.speciesCode) q.set('species_code', params.speciesCode);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return cachedJsonFetch<MapAnimalPopulationData>(
      apiBaseUrl,
      `/api/v1/maps/animal-population-analytics${qs}`,
      {},
      30000
    );
  },

  async getGeographicQualityAudit(apiBaseUrl: string): Promise<any> {
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/super-admin/geodata/quality-audit`, {}, 60000);
  },

  // ---------------------------------------------------------------------------
  // Email Delivery Logs
  // ---------------------------------------------------------------------------
  async getEmailLogs(apiBaseUrl: string, limit = 50, offset = 0): Promise<any> {
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/super-admin/email-logs?limit=${limit}&offset=${offset}`, {}, 15000);
  },

  async retryEmailLog(apiBaseUrl: string, logId: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/super-admin/email-logs/${logId}/retry`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error('ઇમેઇલ ફરી મોકલવામાં નિષ્ફળ');
    return res.json();
  },

  // ---------------------------------------------------------------------------
  // DAHO Multi-District & Taluka/TAHO Management
  // ---------------------------------------------------------------------------
  async getDahoAssignedDistricts(apiBaseUrl: string): Promise<any[]> {
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/daho/assigned-districts`, {}, 120000);
  },

  async getDahoDistrictOverview(apiBaseUrl: string, districtId: string): Promise<any> {
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/daho/district-overview?district_id=${districtId}`, {}, 30000);
  },

  async getDahoAnimals(
    apiBaseUrl: string,
    districtId: string,
    params?: { search?: string; species?: string; talukaId?: string; page?: number; pageSize?: number }
  ): Promise<{ total: number; page: number; page_size: number; total_pages: number; items: any[] }> {
    const q = new URLSearchParams();
    q.set('district_id', districtId);
    if (params?.search) q.set('search', params.search);
    if (params?.species) q.set('species', params.species);
    if (params?.talukaId) q.set('taluka_id', params.talukaId);
    if (params?.page) q.set('page', String(params.page));
    if (params?.pageSize) q.set('page_size', String(params.pageSize));
    return cachedJsonFetch(apiBaseUrl, `/api/v1/administration/daho/animals?${q.toString()}`, {}, 20000);
  },

  async getDahoFarmers(
    apiBaseUrl: string,
    districtId: string,
    params?: { search?: string; talukaId?: string; page?: number; pageSize?: number }
  ): Promise<{ total: number; page: number; page_size: number; total_pages: number; items: any[] }> {
    const q = new URLSearchParams();
    q.set('district_id', districtId);
    if (params?.search) q.set('search', params.search);
    if (params?.talukaId) q.set('taluka_id', params.talukaId);
    if (params?.page) q.set('page', String(params.page));
    if (params?.pageSize) q.set('page_size', String(params.pageSize));
    return cachedJsonFetch(apiBaseUrl, `/api/v1/administration/daho/farmers?${q.toString()}`, {}, 20000);
  },

  async getDahoDiseaseAlerts(apiBaseUrl: string, districtId: string): Promise<any[]> {
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/daho/disease-alerts?district_id=${districtId}`, {}, 20000);
  },

  async getDahoGisQuality(apiBaseUrl: string, districtId: string): Promise<any> {
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/daho/gis-quality?district_id=${districtId}`, {}, 60000);
  },

  async getDahoVaccinationRecords(
    apiBaseUrl: string,
    districtId: string,
    params?: { talukaId?: string; page?: number; pageSize?: number }
  ): Promise<{ total: number; page: number; page_size: number; total_pages: number; items: any[] }> {
    const q = new URLSearchParams();
    q.set('district_id', districtId);
    if (params?.talukaId) q.set('taluka_id', params.talukaId);
    if (params?.page) q.set('page', String(params.page));
    if (params?.pageSize) q.set('page_size', String(params.pageSize));
    return cachedJsonFetch(apiBaseUrl, `/api/v1/administration/daho/vaccination-records?${q.toString()}`, {}, 20000);
  },

  async getDahoTalukas(apiBaseUrl: string, districtId: string): Promise<any[]> {
    return cachedJsonFetch<any[]>(
      apiBaseUrl,
      `/api/v1/administration/daho/talukas?district_id=${districtId}`,
      {},
      30000
    );
  },

  async searchTahoAccounts(apiBaseUrl: string, q?: string, districtId?: string): Promise<any[]> {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (districtId) params.set('district_id', districtId);
    return cachedJsonFetch<any[]>(
      apiBaseUrl,
      `/api/v1/administration/daho/taho-search?${params.toString()}`,
      {},
      15000
    );
  },

  async createTahoAccount(apiBaseUrl: string, payload: any): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/daho/taho-accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'TAHO બનાવવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'TAHO ખાતું બનાવવામાં નિષ્ફળ');
    }
    return res.json();
  },

  async assignTahoToTaluka(apiBaseUrl: string, talukaId: string, tahoUserId: string, reason?: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/daho/talukas/${talukaId}/assign-taho`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taho_user_id: tahoUserId, reason: reason || 'Administrative Assignment' }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'સોંપણી નિષ્ફળ' }));
      throw new Error(err.detail || 'તાલુકા સોંપણી નિષ્ફળ');
    }
    return res.json();
  },

  async releaseTahoFromTaluka(apiBaseUrl: string, talukaId: string, reason: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/daho/talukas/${talukaId}/release-taho`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'મુક્ત કરવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'TAHO મુક્ત કરવામાં નિષ્ફળ');
    }
    return res.json();
  },

  // ---------------------------------------------------------------------------
  // TAHO Operational Portal
  // ---------------------------------------------------------------------------
  async listTahoAssignedTalukas(apiBaseUrl: string): Promise<any[]> {
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/taho/assigned-talukas`, {}, 120000);
  },

  async getTahoOverview(apiBaseUrl: string, talukaId?: string): Promise<any> {
    const qs = talukaId ? `?taluka_id=${encodeURIComponent(talukaId)}` : '';
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/taho/overview${qs}`, {}, 30000);
  },

  async getTahoHierarchy(apiBaseUrl: string, talukaId?: string, includeGeometry: boolean = true): Promise<any> {
    const q = new URLSearchParams();
    if (talukaId) q.set('taluka_id', talukaId);
    if (!includeGeometry) q.set('include_geometry', 'false');
    const qs = q.toString() ? `?${q.toString()}` : '';
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/taho/hierarchy${qs}`, {}, includeGeometry ? 60000 : 300000);
  },

  async getTahoGisAnalytics(apiBaseUrl: string, params?: Record<string, any>): Promise<any> {
    const q = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          q.set(key, String(val));
        }
      });
    }
    const qs = q.toString() ? `?${q.toString()}` : '';
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/taho/gis-analytics${qs}`, {}, 30000);
  },

  async getTahoVillageAnalytics(apiBaseUrl: string, villageId: string): Promise<any> {
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/taho/village-analytics?village_id=${villageId}`, {}, 30000);
  },

  async listTahoVos(apiBaseUrl: string, talukaId?: string): Promise<any[]> {
    const qs = talukaId ? `?taluka_id=${encodeURIComponent(talukaId)}` : '';
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/taho/veterinary-officers${qs}`, {}, 30000);
  },

  async listTahoVOs(apiBaseUrl: string, talukaId?: string): Promise<any[]> {
    return this.listTahoVos(apiBaseUrl, talukaId);
  },

  async createTahoVo(apiBaseUrl: string, payload: any): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/veterinary-officers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'VO ખાતું બનાવવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'VO ખાતું બનાવવામાં નિષ્ફળ');
    }
    return res.json();
  },

  async updateTahoVoStatus(apiBaseUrl: string, voId: string, status: string, reason: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/veterinary-officers/${voId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'સ્ટેટસ બદલવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'સ્ટેટસ બદલવામાં નિષ્ફળ');
    }
    return res.json();
  },

  async listTahoFws(apiBaseUrl: string, talukaId?: string): Promise<any[]> {
    const qs = talukaId ? `?taluka_id=${encodeURIComponent(talukaId)}` : '';
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/taho/field-workers${qs}`, {}, 30000);
  },

  async listTahoFWs(apiBaseUrl: string, talukaId?: string): Promise<any[]> {
    return this.listTahoFws(apiBaseUrl, talukaId);
  },

  async createTahoFw(apiBaseUrl: string, payload: any): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/field-workers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'FW ખાતું બનાવવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'FW ખાતું બનાવવામાં નિષ્ફળ');
    }
    return res.json();
  },

  async updateTahoFwStatus(apiBaseUrl: string, fwId: string, status: string, reason: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/field-workers/${fwId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, reason }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'સ્ટેટસ બદલવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'સ્ટેટસ બદલવામાં નિષ્ફળ');
    }
    return res.json();
  },

  async listTahoCampaigns(apiBaseUrl: string, talukaId?: string): Promise<any[]> {
    const qs = talukaId ? `?taluka_id=${encodeURIComponent(talukaId)}` : '';
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/taho/campaigns${qs}`, {}, 30000);
  },

  async createTahoCampaign(apiBaseUrl: string, payload: any): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/campaigns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'ઝુંબેશ બનાવવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'ઝુંબેશ બનાવવામાં નિષ્ફળ');
    }
    return res.json();
  },

  async listTahoVaccinations(apiBaseUrl: string, params?: { taluka_id?: string; village_id?: string; page?: number; page_size?: number }): Promise<any> {
    const q = new URLSearchParams();
    if (params?.taluka_id) q.set('taluka_id', params.taluka_id);
    if (params?.village_id) q.set('village_id', params.village_id);
    if (params?.page) q.set('page', String(params.page));
    if (params?.page_size) q.set('page_size', String(params.page_size));
    const qs = q.toString() ? `?${q.toString()}` : '';
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/taho/vaccinations${qs}`, {}, 20000);
  },

  async listTahoAnimals(apiBaseUrl: string, params?: { taluka_id?: string; search?: string; species?: string; village_id?: string; page?: number; page_size?: number }): Promise<any> {
    const q = new URLSearchParams();
    if (params?.taluka_id) q.set('taluka_id', params.taluka_id);
    if (params?.search) q.set('search', params.search);
    if (params?.species) q.set('species', params.species);
    if (params?.village_id) q.set('village_id', params.village_id);
    if (params?.page) q.set('page', String(params.page));
    if (params?.page_size) q.set('page_size', String(params.page_size));
    const qs = q.toString() ? `?${q.toString()}` : '';
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/taho/animals${qs}`, {}, 20000);
  },

  async listTahoFarmers(apiBaseUrl: string, params?: { taluka_id?: string; search?: string; village_id?: string; page?: number; page_size?: number }): Promise<any> {
    const q = new URLSearchParams();
    if (params?.taluka_id) q.set('taluka_id', params.taluka_id);
    if (params?.search) q.set('search', params.search);
    if (params?.village_id) q.set('village_id', params.village_id);
    if (params?.page) q.set('page', String(params.page));
    if (params?.page_size) q.set('page_size', String(params.page_size));
    const qs = q.toString() ? `?${q.toString()}` : '';
    return cachedJsonFetch<any>(apiBaseUrl, `/api/v1/administration/taho/farmers${qs}`, {}, 20000);
  },

  async listTahoSurveillance(apiBaseUrl: string, params?: { taluka_id?: string; village_id?: string; disease_code?: string; status?: string }): Promise<any[]> {
    const q = new URLSearchParams();
    if (params?.taluka_id) q.set('taluka_id', params.taluka_id);
    if (params?.village_id) q.set('village_id', params.village_id);
    if (params?.disease_code) q.set('disease_code', params.disease_code);
    if (params?.status) q.set('status', params.status);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/taho/surveillance${qs}`, {}, 20000);
  },

  async listTahoDiseaseAlerts(apiBaseUrl: string, talukaId?: string): Promise<any[]> {
    const qs = talukaId ? `?taluka_id=${encodeURIComponent(talukaId)}` : '';
    return cachedJsonFetch<any[]>(apiBaseUrl, `/api/v1/administration/taho/disease-alerts${qs}`, {}, 20000);
  },

  async seedTahoDemoData(apiBaseUrl: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/demo/seed`, {
      method: 'POST',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'ડેમો ડેટા લોડ કરવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'ડેમો ડેટા લોડ કરવામાં નિષ્ફળ');
    }
    return res.json();
  },

  async resetTahoDemoData(apiBaseUrl: string): Promise<any> {
    const res = await authFetch(apiBaseUrl, `/api/v1/administration/taho/demo/reset`, {
      method: 'POST',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: 'ડેમો ડેટા રીસેટ કરવામાં નિષ્ફળ' }));
      throw new Error(err.detail || 'ડેમો ડેટા રીસેટ કરવામાં નિષ્ફળ');
    }
    return res.json();
  },
};

