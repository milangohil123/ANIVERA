import React, { createContext, useContext, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { authService, type AuthSession } from '../services/authService';
import { adminService } from '../services/adminService';
import { apiCache } from '../utils/apiCache';
import { queryClient } from '../lib/queryClient';
import { type DeviceInfo } from '../services/syncController';
import { type UserProfileResponse, type UserScopeResponse } from '../types/auth';

export type NormalizedRole = 'DAHO' | 'TAHO' | 'VO' | 'FW' | 'FARMER' | 'COOP' | 'SYS_ADMIN' | 'UNKNOWN';

export interface AuthContextType {
  session: AuthSession | null;
  profile: UserProfileResponse | null;
  scope: UserScopeResponse | null;
  role: NormalizedRole;
  permissions: string[];
  isAuthenticated: boolean;
  isLoading: boolean;
  deviceInfo: DeviceInfo;
  apiBaseUrl: string;
  selectedDistrictId: string | null;
  setSelectedDistrictId: (id: string | null) => void;
  selectedDistrict: any | null;
  assignedDistricts: Array<{ id: string; district_id?: string; code?: string; name_en?: string; name_gu?: string }>;
  selectedTalukaId: string | null;
  setSelectedTalukaId: (id: string | null) => void;
  selectedTaluka: any | null;
  assignedTalukas: Array<{ id: string; taluka_id?: string; district_id?: string; code?: string; name_en?: string; name_gu?: string; village_count?: number }>;
  loginStaff: (username: string, password: string) => Promise<AuthSession>;
  verifyFarmerOtp: (mobile: string, otpCode: string) => Promise<AuthSession>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
  rolePrefix: string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function normalizeRole(roleRaw?: string | null): NormalizedRole {
  if (!roleRaw) return 'UNKNOWN';
  const upper = roleRaw.trim().toUpperCase();
  if (upper === 'DAHO') return 'DAHO';
  if (upper === 'TAHO' || upper === 'TALUKA_OFFICER') return 'TAHO';
  if (upper === 'VO' || upper === 'VET_OFFICER') return 'VO';
  if (upper === 'FW' || upper === 'FIELD_WORKER') return 'FW';
  if (upper === 'FARMER') return 'FARMER';
  if (upper === 'DAIRY_STAFF' || upper === 'COOPERATIVE' || upper === 'COOP') return 'COOP';
  if (upper === 'SYS_ADMIN' || upper === 'ADMIN' || upper === 'SUPER_ADMIN') return 'SYS_ADMIN';
  return 'UNKNOWN';
}

export function getRolePrefix(role: NormalizedRole): string {
  switch (role) {
    case 'DAHO':
      return '/daho';
    case 'TAHO':
      return '/taho';
    case 'VO':
      return '/vo';
    case 'FW':
      return '/fw';
    case 'FARMER':
      return '/farmer';
    case 'COOP':
      return '/coop';
    case 'SYS_ADMIN':
      return '/admin';
    default:
      return '/access-denied';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<AuthSession | null>(() => authService.getSession());
  const [profile, setProfile] = useState<UserProfileResponse | null>(() => {
    try {
      const raw = sessionStorage.getItem('pashurakshak_cached_profile');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [scope, setScope] = useState<UserScopeResponse | null>(() => {
    try {
      const raw = sessionStorage.getItem('pashurakshak_cached_scope');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const active = authService.getSession();
    if (!active) return false;
    try {
      const cachedProf = sessionStorage.getItem('pashurakshak_cached_profile');
      const cachedScp = sessionStorage.getItem('pashurakshak_cached_scope');
      // If we have cached profile and scope, render immediately without blocking!
      return !(cachedProf && cachedScp);
    } catch {
      return true;
    }
  });
  const [selectedDistrictId, setSelectedDistrictIdState] = useState<string | null>(() => {
    return sessionStorage.getItem('pashurakshak_selected_district_id');
  });

  const setSelectedDistrictId = useCallback((id: string | null) => {
    if (id) {
      sessionStorage.setItem('pashurakshak_selected_district_id', id);
    } else {
      sessionStorage.removeItem('pashurakshak_selected_district_id');
    }
    setSelectedDistrictIdState(id);
  }, []);

  const [selectedTalukaId, setSelectedTalukaIdState] = useState<string | null>(() => {
    return sessionStorage.getItem('pashurakshak_selected_taluka_id');
  });

  const setSelectedTalukaId = useCallback((id: string | null) => {
    if (id) {
      sessionStorage.setItem('pashurakshak_selected_taluka_id', id);
    } else {
      sessionStorage.removeItem('pashurakshak_selected_taluka_id');
    }
    setSelectedTalukaIdState(id);
  }, []);

  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string) ?? '';

  const role: NormalizedRole = useMemo(() => {
    if (!session?.accessToken) return 'UNKNOWN';
    return normalizeRole(profile?.role || session?.user?.role);
  }, [profile?.role, session?.user?.role, session?.accessToken]);

  const assignedDistricts = useMemo(() => {
    return (profile as any)?.assigned_districts_details || (session?.user as any)?.assigned_districts_details || [];
  }, [profile, session]);

  const [tahoTalukasExtra, setTahoTalukasExtra] = useState<any[]>([]);

  useEffect(() => {
    if (role === 'TAHO' && session?.accessToken) {
      adminService.listTahoAssignedTalukas(apiBaseUrl)
        .then((data) => {
          if (Array.isArray(data) && data.length > 0) {
            setTahoTalukasExtra(data);
          }
        })
        .catch(() => {});
    } else {
      setTahoTalukasExtra([]);
    }
  }, [role, session?.accessToken, apiBaseUrl]);

  const assignedTalukas = useMemo(() => {
    if (tahoTalukasExtra.length > 0) return tahoTalukasExtra;
    return (profile as any)?.assigned_talukas_details || (session?.user as any)?.assigned_talukas_details || [];
  }, [tahoTalukasExtra, profile, session]);

  // If DAHO has only 1 district, automatically select it; validate if multi-district
  useEffect(() => {
    if (role === 'DAHO') {
      if (assignedDistricts.length === 1) {
        const singleId = assignedDistricts[0].id || assignedDistricts[0].district_id;
        if (singleId && selectedDistrictId !== singleId) {
          setSelectedDistrictId(singleId);
        }
      } else if (assignedDistricts.length > 1 && selectedDistrictId) {
        const exists = assignedDistricts.some((d: any) => (d.id || d.district_id) === selectedDistrictId);
        if (!exists) {
          setSelectedDistrictId(null);
        }
      } else if (assignedDistricts.length === 0 && selectedDistrictId) {
        setSelectedDistrictId(null);
      }
    }
  }, [role, assignedDistricts, selectedDistrictId, setSelectedDistrictId]);

  // If TAHO has only 1 taluka, automatically select it; if selected taluka is invalid, clear it
  useEffect(() => {
    if (role === 'TAHO' && assignedTalukas.length === 1) {
      const singleId = assignedTalukas[0].id || assignedTalukas[0].taluka_id;
      if (singleId && selectedTalukaId !== singleId) {
        setSelectedTalukaId(singleId);
      }
    } else if (role === 'TAHO' && assignedTalukas.length > 1 && selectedTalukaId) {
      const exists = assignedTalukas.some((t: any) => (t.id || t.taluka_id) === selectedTalukaId);
      if (!exists) {
        setSelectedTalukaId(null);
      }
    }
  }, [role, assignedTalukas, selectedTalukaId, setSelectedTalukaId]);

  const selectedDistrict = useMemo(() => {
    if (!selectedDistrictId) return null;
    return assignedDistricts.find((d: any) => (d.id || d.district_id) === selectedDistrictId) || null;
  }, [selectedDistrictId, assignedDistricts]);

  const selectedTaluka = useMemo(() => {
    if (!selectedTalukaId) return null;
    return assignedTalukas.find((t: any) => (t.id || t.taluka_id) === selectedTalukaId) || null;
  }, [selectedTalukaId, assignedTalukas]);

  const permissions: string[] = useMemo(() => {
    const fromScope = scope?.permissions || [];
    const fromProfile = profile?.permissions || [];
    return Array.from(new Set([...fromScope, ...fromProfile]));
  }, [scope?.permissions, profile?.permissions]);

  const deviceInfo: DeviceInfo = useMemo(() => {
    return {
      deviceId: session?.deviceId || '',
      userId: session?.user?.id || '',
      offlineValidUntil: session?.offlineValidUntil || '',
      offlineGrant: session?.offlineGrant,
    };
  }, [session]);

  const rolePrefix = useMemo(() => getRolePrefix(role), [role]);
  const inFlightProfileFetchRef = useRef<{ key: string; promise: Promise<void> } | null>(null);

  const fetchProfileAndScope = useCallback((activeSession: AuthSession, force = false): Promise<void> => {
    const reqKey = `${activeSession.user?.id || ''}:${activeSession.accessToken}`;
    if (!force && inFlightProfileFetchRef.current?.key === reqKey) {
      return inFlightProfileFetchRef.current.promise;
    }

    const promise = (async () => {
    try {
      let token = await authService.getValidAccessToken(apiBaseUrl);
      if (!token) {
        token = activeSession.accessToken;
      }

      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const [resProfile, resScope] = await Promise.all([
        fetch(`${apiBaseUrl}/api/v1/auth/me`, { headers }),
        fetch(`${apiBaseUrl}/api/v1/rbac/scope`, { headers }),
      ]);

      if (resProfile.status === 401 || resScope.status === 401) {
        // Attempt a refresh once
        try {
          const refreshedToken = await authService.refreshAccessToken(apiBaseUrl);
          const retryHeaders = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${refreshedToken}`,
          };
          const [p2, s2] = await Promise.all([
            fetch(`${apiBaseUrl}/api/v1/auth/me`, { headers: retryHeaders }),
            fetch(`${apiBaseUrl}/api/v1/rbac/scope`, { headers: retryHeaders }),
          ]);
          if (p2.ok) {
            const p2Data = await p2.json();
            setProfile(p2Data);
            sessionStorage.setItem('pashurakshak_cached_profile', JSON.stringify(p2Data));
          } else {
            // Authentication permanently invalid; clear session immediately
            await authService.logout(apiBaseUrl);
            sessionStorage.removeItem('pashurakshak_cached_profile');
            sessionStorage.removeItem('pashurakshak_cached_scope');
            setSession(null);
            setProfile(null);
            setScope(null);
            return;
          }
          if (s2.ok) {
            const s2Data = await s2.json();
            setScope(s2Data);
            sessionStorage.setItem('pashurakshak_cached_scope', JSON.stringify(s2Data));
          } else {
            // Fail closed on scope failure
            setScope(null);
            sessionStorage.removeItem('pashurakshak_cached_scope');
          }
        } catch {
          // Token refresh failed; clear session and fail closed
          await authService.logout(apiBaseUrl);
          sessionStorage.removeItem('pashurakshak_cached_profile');
          sessionStorage.removeItem('pashurakshak_cached_scope');
          setSession(null);
          setProfile(null);
          setScope(null);
          return;
        }
      } else if (resProfile.status === 403 || !resProfile.ok) {
        // Account is locked, inactive, or not found; fail closed
        await authService.logout(apiBaseUrl);
        sessionStorage.removeItem('pashurakshak_cached_profile');
        sessionStorage.removeItem('pashurakshak_cached_scope');
        setSession(null);
        setProfile(null);
        setScope(null);
        return;
      } else {
        const pData = await resProfile.json();
        setProfile(pData);
        sessionStorage.setItem('pashurakshak_cached_profile', JSON.stringify(pData));
        if (resScope.ok) {
          const sData = await resScope.json();
          setScope(sData);
          sessionStorage.setItem('pashurakshak_cached_scope', JSON.stringify(sData));
        } else {
          // Fail closed on scope failure: zero permissions granted
          setScope(null);
          sessionStorage.removeItem('pashurakshak_cached_scope');
        }
      }
    } catch (err) {
      console.warn('Failed to load user profile or rbac scope:', err);
      // Network or unexpected failure: do not grant fallback permissions
      setScope(null);
    } finally {
      if (inFlightProfileFetchRef.current?.key === reqKey) {
        inFlightProfileFetchRef.current = null;
      }
    }
    })();

    inFlightProfileFetchRef.current = { key: reqKey, promise };
    return promise;
  }, [apiBaseUrl]);

  const prevSessionIdentityRef = useRef<string | null>(null);

  useEffect(() => {
    const unsub = authService.subscribe((newSession) => {
      setSession(newSession);
      if (!newSession) {
        prevSessionIdentityRef.current = null;
        inFlightProfileFetchRef.current = null;
        apiCache.clear();
        queryClient.clear();
        setProfile(null);
        setScope(null);
        sessionStorage.removeItem('pashurakshak_cached_profile');
        sessionStorage.removeItem('pashurakshak_cached_scope');
        sessionStorage.removeItem('pashurakshak_selected_district_id');
        sessionStorage.removeItem('pashurakshak_selected_taluka_id');
        setSelectedDistrictIdState(null);
        setSelectedTalukaIdState(null);
        setIsLoading(false);
      } else {
        const nextIdentity = `${newSession.user?.id || ''}:${newSession.accessToken}`;
        const prevIdentity = prevSessionIdentityRef.current;
        prevSessionIdentityRef.current = nextIdentity;
        // Skip duplicate /auth/me & /rbac/scope when only background offlineGrant updates accessToken-unchanged session
        if (prevIdentity === nextIdentity) {
          return;
        }
        fetchProfileAndScope(newSession).finally(() => setIsLoading(false));
      }
    });

    return () => unsub();
  }, [fetchProfileAndScope]);

  // Live RBAC Broadcast Listener: Re-sync permissions immediately when admin updates matrix
  useEffect(() => {
    const handleRbacUpdate = () => {
      if (session) {
        fetchProfileAndScope(session, true);
      }
    };
    window.addEventListener('pashurakshak_rbac_updated', handleRbacUpdate);
    return () => window.removeEventListener('pashurakshak_rbac_updated', handleRbacUpdate);
  }, [session, fetchProfileAndScope]);

  const loginStaff = async (u: string, p: string) => {
    setIsLoading(true);
    try {
      const newSession = await authService.loginStaff(apiBaseUrl, u, p);
      // Joins the single in-flight fetch started by authService.subscribe (no duplicate /auth/me or /rbac/scope)
      await fetchProfileAndScope(newSession);
      return newSession;
    } finally {
      setIsLoading(false);
    }
  };

  const verifyFarmerOtp = async (mobile: string, otpCode: string) => {
    setIsLoading(true);
    try {
      const newSession = await authService.verifyFarmerOtp(apiBaseUrl, mobile, otpCode);
      await fetchProfileAndScope(newSession);
      return newSession;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    await authService.logout(apiBaseUrl);
    apiCache.clear();
    queryClient.clear();
    sessionStorage.removeItem('pashurakshak_selected_district_id');
    sessionStorage.removeItem('pashurakshak_selected_taluka_id');
    setSelectedDistrictIdState(null);
    setSelectedTalukaIdState(null);
    setSession(null);
    setProfile(null);
    setScope(null);
  };

  const refreshProfile = async () => {
    if (session) {
      await fetchProfileAndScope(session, true);
    }
  };

  const hasPermission = (perm: string) => {
    if (role === 'SYS_ADMIN') return true;
    return permissions.includes(perm);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        scope,
        role,
        permissions,
        isAuthenticated: !!session?.accessToken,
        isLoading,
        deviceInfo,
        apiBaseUrl,
        selectedDistrictId,
        setSelectedDistrictId,
        selectedDistrict,
        assignedDistricts,
        selectedTalukaId,
        setSelectedTalukaId,
        selectedTaluka,
        assignedTalukas,
        loginStaff,
        verifyFarmerOtp,
        logout,
        refreshProfile,
        hasPermission,
        rolePrefix,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

const fallbackAuthContext: AuthContextType = {
  session: null,
  profile: null,
  scope: null,
  role: 'UNKNOWN',
  permissions: [],
  isAuthenticated: false,
  isLoading: false,
  deviceInfo: {
    deviceId: 'BROWSER-DEV',
    userId: '',
  },
  apiBaseUrl: (import.meta as any).env?.VITE_API_BASE_URL || 'https://pashurakshak-api.onrender.com',
  selectedDistrictId: null,
  setSelectedDistrictId: () => { },
  selectedDistrict: null,
  assignedDistricts: [],
  selectedTalukaId: null,
  setSelectedTalukaId: () => { },
  selectedTaluka: null,
  assignedTalukas: [],
  loginStaff: async (u: string, p: string) => authService.loginStaff((import.meta as any).env?.VITE_API_BASE_URL || 'https://pashurakshak-api.onrender.com', u, p),
  verifyFarmerOtp: async (m: string, c: string) => authService.verifyFarmerOtp((import.meta as any).env?.VITE_API_BASE_URL || 'https://pashurakshak-api.onrender.com', m, c),
  logout: async () => { },
  refreshProfile: async () => { },
  hasPermission: () => false,
  rolePrefix: '/login',
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    return fallbackAuthContext;
  }
  return ctx;
};

