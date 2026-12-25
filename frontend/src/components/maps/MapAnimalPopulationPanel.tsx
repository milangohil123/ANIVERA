import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Layers, PawPrint, Tag, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  adminService,
  type MapAnimalPopulationData,
  type MapVillageAnimalSummaryItem,
} from '../../services/adminService';
import { AnimalSpeciesIcon, getSpeciesTheme } from '../common/AnimalSpeciesIcon';

export interface MapAnimalPopulationPanelProps {
  districtId?: string;
  talukaId?: string;
  villageId?: string;
  locationLabel?: string;
  defaultExpanded?: boolean;
  onVillageDrillSelect?: (villageId: string) => void;
}

export const MapAnimalPopulationPanel: React.FC<MapAnimalPopulationPanelProps> = ({
  districtId,
  talukaId,
  villageId,
  locationLabel,
  defaultExpanded = false,
  onVillageDrillSelect,
}) => {
  const { apiBaseUrl } = useAuth();
  const [data, setData] = useState<MapAnimalPopulationData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded);
  const [selectedSpeciesCode, setSelectedSpeciesCode] = useState<string | undefined>(undefined);
  const [selectedAnimal, setSelectedAnimal] = useState<MapVillageAnimalSummaryItem | null>(null);
  const reqIdRef = useRef<number>(0);

  // Reset species & animal inspection when parent geographic selection changes
  useEffect(() => {
    setSelectedSpeciesCode(undefined);
    setSelectedAnimal(null);
  }, [districtId, talukaId, villageId]);

  useEffect(() => {
    if (!districtId && !talukaId && !villageId) {
      setData(null);
      return;
    }
    const reqId = ++reqIdRef.current;
    let mounted = true;
    setIsLoading(true);
    setError(null);

    adminService
      .getMapAnimalPopulation(apiBaseUrl, {
        districtId,
        talukaId,
        villageId,
        speciesCode: selectedSpeciesCode,
      })
      .then((res) => {
        if (!mounted || reqIdRef.current !== reqId) return;
        setData(res);
      })
      .catch((err: any) => {
        if (!mounted || reqIdRef.current !== reqId) return;
        setError(err?.message || 'પશુધન વસ્તી માહિતી લોડ કરવામાં નિષ્ફળ');
      })
      .finally(() => {
        if (mounted && reqIdRef.current === reqId) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [apiBaseUrl, districtId, talukaId, villageId, selectedSpeciesCode]);

  if (!districtId && !talukaId && !villageId) {
    return null;
  }

  const formatNum = (n: number) => Number(n || 0).toLocaleString('en-IN');

  const sexLabelGu = (sex?: string) => {
    const s = String(sex || '').toUpperCase();
    if (s === 'FEMALE' || s === 'F') return 'માદા';
    if (s === 'MALE' || s === 'M') return 'નર';
    return 'અજ્ઞાત';
  };

  const activeSpeciesObj = selectedSpeciesCode
    ? data?.species_breakdown.find((s) => s.species_code === selectedSpeciesCode)
    : undefined;

  const subLocations = data
    ? data.scope_level === 'TALUKA'
      ? data.village_breakdown
      : data.scope_level === 'DISTRICT'
      ? data.taluka_breakdown
      : []
    : [];

  return (
    <div className="rounded-xl border border-[#CBD5E1] bg-white overflow-hidden">
      {/* Clickable Summary Header */}
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        className="w-full px-3 py-2.5 bg-[#F8FAFC] hover:bg-slate-100/80 transition-colors flex items-center justify-between text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#E8F5E9] border border-emerald-200 text-[#135D43] flex items-center justify-center shrink-0">
            <PawPrint className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-[#0F172A] block truncate">
              પશુધન વસ્તી વિશ્લેષણ (Animal Population)
            </span>
            <span className="text-[10px] text-[#64748B] block truncate">
              {locationLabel ||
                data?.village_name_gu ||
                data?.taluka_name_gu ||
                data?.district_name_gu ||
                'પસંદ કરેલ વિસ્તાર'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2 py-0.5 rounded-full bg-[#135D43] text-white font-mono text-[11px] font-bold">
            {isLoading && !data ? '...' : formatNum(data?.total_animals ?? 0)}
          </span>
          {isExpanded ? (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-500" />
          )}
        </div>
      </button>

      {isExpanded && (
        <div className="p-3 border-t border-[#E2E8F0] space-y-3 text-xs">
          {error && (
            <div className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px]">
              {error}
            </div>
          )}

          {isLoading && !data ? (
            <div className="py-4 text-center text-[11px] text-slate-500">
              પશુધન ડેટા લોડ થઈ રહ્યો છે...
            </div>
          ) : data ? (
            <>
              {/* Quick Totals Strip */}
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200">
                  <span className="text-[10px] text-emerald-700 block">કુલ નોંધાયેલ પશુ</span>
                  <span className="text-base font-bold text-[#135D43] font-mono">
                    {formatNum(data.total_animals)}
                  </span>
                </div>
                <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-[10px] text-slate-500 block">પસંદગી સ્તર</span>
                  <span className="text-[11px] font-bold text-slate-800 block mt-0.5 truncate">
                    {data.scope_level === 'VILLAGE'
                      ? 'ગામ (Village)'
                      : data.scope_level === 'TALUKA'
                      ? 'તાલુકો (Taluka)'
                      : 'જિલ્લો (District)'}
                  </span>
                </div>
              </div>

              {/* Species-wise Breakdown Table */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    પ્રજાતિ મુજબ વિતરણ (Species)
                  </span>
                  {selectedSpeciesCode && (
                    <button
                      type="button"
                      onClick={() => setSelectedSpeciesCode(undefined)}
                      className="text-[10px] font-semibold text-[#0284C7] hover:underline"
                    >
                      બધી પ્રજાતિ બતાવો
                    </button>
                  )}
                </div>

                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                  {data.species_breakdown.map((sp) => {
                    const isSelected = selectedSpeciesCode === sp.species_code;
                    const theme = getSpeciesTheme(sp.species_code);
                    return (
                      <button
                        key={sp.species_code}
                        type="button"
                        onClick={() =>
                          setSelectedSpeciesCode((prev) =>
                            prev === sp.species_code ? undefined : sp.species_code
                          )
                        }
                        className={`w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                          isSelected ? 'bg-emerald-50/90' : 'hover:bg-slate-50 bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${theme.bg} ${theme.badge}`}
                          >
                            <AnimalSpeciesIcon speciesCode={sp.species_code} className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-semibold text-slate-800 truncate text-[11px]">
                                {sp.name_gu} ({sp.name_en})
                              </span>
                            </div>
                            <div className="w-full h-1 bg-slate-100 rounded-full mt-1 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${Math.min(100, sp.percentage)}%`,
                                  backgroundColor: theme.stroke,
                                }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0 pl-1">
                          <span className="font-mono font-bold text-slate-900 text-[11px] block">
                            {formatNum(sp.count)}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono">{sp.percentage}%</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Selected Species Banner */}
              {activeSpeciesObj && (
                <div className="p-2 rounded-lg bg-sky-50 border border-sky-200 text-[11px] flex items-center justify-between">
                  <span className="font-bold text-sky-900 flex items-center gap-1.5">
                    <AnimalSpeciesIcon speciesCode={activeSpeciesObj.species_code} className="w-3.5 h-3.5" />
                    {activeSpeciesObj.name_gu}: {formatNum(activeSpeciesObj.count)} ({activeSpeciesObj.percentage}%)
                  </span>
                </div>
              )}

              {/* Sub-location Distribution (Taluka -> Villages or District -> Talukas) */}
              {subLocations.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                    <Layers className="w-3 h-3 text-[#135D43]" />
                    {data.scope_level === 'TALUKA'
                      ? `ગામ મુજબ વિતરણ (${subLocations.length} ગામ)`
                      : `તાલુકા મુજબ વિતરણ (${subLocations.length} તાલુકા)`}
                  </span>

                  <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {subLocations.map((loc) => (
                      <div
                        key={loc.location_id}
                        className={`px-2.5 py-1.5 flex items-center justify-between text-[11px] ${
                          onVillageDrillSelect && data.scope_level === 'TALUKA'
                            ? 'hover:bg-slate-50 cursor-pointer'
                            : 'bg-white'
                        }`}
                        onClick={() => {
                          if (onVillageDrillSelect && data.scope_level === 'TALUKA') {
                            onVillageDrillSelect(loc.location_id);
                          }
                        }}
                      >
                        <span className="font-medium text-slate-700 truncate pr-2">
                          {loc.name_gu || loc.name_en}
                        </span>
                        <span className="font-mono font-bold text-[#135D43] shrink-0">
                          {formatNum(loc.total_animals)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Breed Breakdown (Only rendered if reliable master breed rows exist) */}
              {data.breed_breakdown.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                    ઓલાદ મુજબ વિતરણ (Breed Distribution)
                  </span>
                  <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {data.breed_breakdown.map((br, i) => (
                      <div
                        key={`${br.breed_id || br.breed_name_en}-${i}`}
                        className="px-2.5 py-1.5 flex items-center justify-between text-[11px]"
                      >
                        <span className="text-slate-700 truncate pr-2">
                          {br.breed_name_gu}
                        </span>
                        <span className="font-mono font-semibold text-slate-800 shrink-0">
                          {formatNum(br.count)} ({br.percentage}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Village Animals List / Inspection when a Village is Selected */}
              {data.scope_level === 'VILLAGE' && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                    ગામના નોંધાયેલા પશુઓ ({formatNum(data.village_animals.length)})
                  </span>

                  {data.village_animals.length === 0 ? (
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-center text-[11px] text-slate-500">
                      આ ગામમાં હાલ કોઈ સક્રિય પશુ નોંધાયેલ નથી.
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                      {data.village_animals.map((an) => {
                        const isPicked = selectedAnimal?.id === an.id;
                        const theme = getSpeciesTheme(an.species_code);
                        return (
                          <div key={an.id} className="bg-white">
                            <button
                              type="button"
                              onClick={() => setSelectedAnimal(isPicked ? null : an)}
                              className={`w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                                isPicked ? 'bg-emerald-50' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${theme.bg} ${theme.badge}`}
                                >
                                  <AnimalSpeciesIcon speciesCode={an.species_code} className="w-3.5 h-3.5" />
                                </span>
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-800 text-[11px] block truncate">
                                    {an.species_name_gu} {an.breed_name_gu ? `• ${an.breed_name_gu}` : ''}
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-500 block truncate">
                                    {an.bharat_pashudhan_tag || an.animal_code || an.id.slice(0, 8)}
                                  </span>
                                </div>
                              </div>
                              <ChevronRight
                                className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                                  isPicked ? 'rotate-90 text-[#135D43]' : ''
                                }`}
                              />
                            </button>

                            {isPicked && (
                              <div className="px-3 py-2 bg-slate-50 border-t border-slate-100 space-y-1 text-[10px] text-slate-700">
                                {an.bharat_pashudhan_tag && (
                                  <div className="flex items-center justify-between">
                                    <span className="text-slate-500 flex items-center gap-1">
                                      <Tag className="w-3 h-3 text-[#135D43]" />
                                      ટેગ નંબર:
                                    </span>
                                    <span className="font-mono font-bold text-slate-900">
                                      {an.bharat_pashudhan_tag}
                                    </span>
                                  </div>
                                )}
                                {an.animal_code && (
                                  <div className="flex items-center justify-between">
                                    <span className="text-slate-500">પશુ કોડ:</span>
                                    <span className="font-mono font-semibold text-slate-800">
                                      {an.animal_code}
                                    </span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between">
                                  <span className="text-slate-500">જાતિ / ઉંમર:</span>
                                  <span className="font-semibold">
                                    {sexLabelGu(an.sex)}
                                    {an.age_months_estimate !== null && an.age_months_estimate !== undefined
                                      ? ` • ${an.age_months_estimate} માસ`
                                      : ''}
                                  </span>
                                </div>
                                {an.farmer_name && (
                                  <div className="flex items-center justify-between">
                                    <span className="text-slate-500 flex items-center gap-1">
                                      <User className="w-3 h-3 text-slate-400" />
                                      પશુપાલક:
                                    </span>
                                    <span className="font-semibold text-slate-900 truncate max-w-[140px]">
                                      {an.farmer_name}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {data.village_animals_truncated && (
                        <div className="px-2.5 py-1.5 text-center text-[10px] text-slate-500 bg-slate-50">
                          પ્રથમ ૧૦૦ પશુ દર્શાવ્યા છે (કુલ {formatNum(data.total_animals)}).
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
};
