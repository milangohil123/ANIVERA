import React, { useEffect, useState, useMemo } from 'react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { StateView } from '../common/StateView';
import { StatusChip } from '../common/StatusChip';
import { useAuth } from '../../context/AuthContext';
import {
  dahoOpsService,
  type CampaignMonitoringData,
  type CampaignEligibleAnimal,
  type GeographicDistributionItem,
  type MonitoringVillageItem,
} from '../../services/dahoOpsService';
import {
  Megaphone,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Search,
  Filter,
  Users,
  Building,
  MapPin,
  Calendar,
  Layers,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  Package,
  UserPlus,
} from 'lucide-react';

export interface CampaignMonitoringModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaignId: string;
  campaignName: string;
  campaignCode: string;
  userRole?: 'SYSTEM_ADMIN' | 'DAHO' | 'TAHO' | string;
  defaultGeographicLevel?: 'DISTRICT' | 'TALUKA' | 'VILLAGE';
  onAssignStaff?: (village: MonitoringVillageItem) => void;
  onVerificationReview?: (village: MonitoringVillageItem) => void;
}

export const CampaignMonitoringModal: React.FC<CampaignMonitoringModalProps> = ({
  isOpen,
  onClose,
  campaignId,
  campaignName,
  campaignCode,
  userRole = 'DAHO',
  defaultGeographicLevel,
  onAssignStaff,
  onVerificationReview,
}) => {
  const { apiBaseUrl } = useAuth();

  // Tab State
  const [activeTab, setActiveTab] = useState<'ANALYSIS' | 'ANIMALS' | 'VILLAGES'>('ANALYSIS');

  // Geographic Drill-down Level
  const initialLevel = defaultGeographicLevel || (userRole === 'SYSTEM_ADMIN' ? 'DISTRICT' : userRole === 'TAHO' ? 'VILLAGE' : 'TALUKA');
  const [geoLevel, setGeoLevel] = useState<'DISTRICT' | 'TALUKA' | 'VILLAGE'>(initialLevel);

  // Monitoring Data State
  const [monitoringData, setMonitoringData] = useState<CampaignMonitoringData | null>(null);
  const [isLoadingMonitoring, setIsLoadingMonitoring] = useState(false);
  const [monitoringError, setMonitoringError] = useState<string | null>(null);

  // Eligible Animals Table State
  const [animals, setAnimals] = useState<CampaignEligibleAnimal[]>([]);
  const [totalAnimals, setTotalAnimals] = useState(0);
  const [animalPage, setAnimalPage] = useState(1);
  const animalPageSize = 15;
  const [isLoadingAnimals, setIsLoadingAnimals] = useState(false);
  const [animalSearch, setAnimalSearch] = useState('');
  const [animalStatusFilter, setAnimalStatusFilter] = useState<'ALL' | 'VACCINATED' | 'PENDING'>('ALL');
  const [animalSpeciesFilter, setAnimalSpeciesFilter] = useState('');

  // Geographic filter for table
  const [selectedGeoFilter, setSelectedGeoFilter] = useState<string>('');

  // 1. Fetch Campaign Monitoring Overview
  const fetchMonitoring = async () => {
    if (!campaignId) return;
    setIsLoadingMonitoring(true);
    setMonitoringError(null);
    try {
      const data = await dahoOpsService.getCampaignMonitoring(apiBaseUrl, campaignId);
      setMonitoringData(data);
    } catch (err: any) {
      console.warn('Failed to load campaign monitoring:', err);
      setMonitoringError(err?.message || 'ઝુંબેશ વિશ્લેષણ માહિતી મેળવવામાં નિષ્ફળ.');
    } finally {
      setIsLoadingMonitoring(false);
    }
  };

  // 2. Fetch Paginated Eligible Animals
  const fetchAnimals = async (page = 1) => {
    if (!campaignId) return;
    setIsLoadingAnimals(true);
    try {
      const res = await dahoOpsService.getCampaignEligibleAnimals(apiBaseUrl, campaignId, {
        search: animalSearch.trim() || undefined,
        status: animalStatusFilter !== 'ALL' ? animalStatusFilter : undefined,
        species_code: animalSpeciesFilter || undefined,
        page,
        page_size: animalPageSize,
      });
      setAnimals(res.items || []);
      setTotalAnimals(res.total_count || 0);
      setAnimalPage(page);
    } catch (err: any) {
      console.warn('Failed to load eligible animals:', err);
    } finally {
      setIsLoadingAnimals(false);
    }
  };

  useEffect(() => {
    if (isOpen && campaignId) {
      fetchMonitoring();
      fetchAnimals(1);
    }
  }, [isOpen, campaignId]);

  // Refetch animals when filters change
  useEffect(() => {
    if (isOpen && campaignId && activeTab === 'ANIMALS') {
      const timer = setTimeout(() => {
        fetchAnimals(1);
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [animalSearch, animalStatusFilter, animalSpeciesFilter, activeTab]);

  // Format active geographic items based on selected level
  const geographicItems: GeographicDistributionItem[] = useMemo(() => {
    if (!monitoringData) return [];
    if (geoLevel === 'DISTRICT' && monitoringData.district_distribution?.length) {
      return monitoringData.district_distribution;
    }
    if (geoLevel === 'TALUKA' && monitoringData.taluka_distribution?.length) {
      return monitoringData.taluka_distribution;
    }
    // Fallback or Village Level: construct from monitoringData.villages
    return (monitoringData.villages || []).map((v) => ({
      unit_id: v.village_id,
      code: v.village_code,
      name_gu: v.village_name_gu || v.village_name_en,
      name_en: v.village_name_en || v.village_code,
      level: 'VILLAGE' as const,
      eligible_count: v.eligible_count,
      vaccinated_count: v.vaccinated_count,
      remaining_count: v.remaining_count,
      completion_percentage: v.completion_percentage,
      total_villages_count: 1,
    }));
  }, [monitoringData, geoLevel]);

  const demand = monitoringData?.vaccine_demand;
  const totalAnimalPages = Math.ceil(totalAnimals / animalPageSize) || 1;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`ઝુંબેશ દેખરેખ અને વિગત: ${campaignName} (${campaignCode})`}
      size="xl"
    >
      <div className="space-y-4 max-h-[82vh] overflow-y-auto px-1 pr-2 text-xs font-body">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-200">
          <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('ANALYSIS')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
                activeTab === 'ANALYSIS' ? 'bg-emerald-700 text-white shadow-xs' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              સર્વાંગી વિશ્લેષણ & ચાર્ટ્સ
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ANIMALS')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
                activeTab === 'ANIMALS' ? 'bg-emerald-700 text-white shadow-xs' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              પાત્ર પશુઓની યાદી ({monitoringData?.actual_eligible_count ?? totalAnimals})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('VILLAGES')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${
                activeTab === 'VILLAGES' ? 'bg-emerald-700 text-white shadow-xs' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              ગામ સ્ટાફ & ચકાસણી ({monitoringData?.villages?.length ?? 0})
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              fetchMonitoring();
              fetchAnimals(animalPage);
            }}
            leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            disabled={isLoadingMonitoring || isLoadingAnimals}
          >
            રીફ્રેશ
          </Button>
        </div>

        {/* 1. Global KPI Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-blue-50/80 border border-blue-200">
            <div className="text-[11px] text-blue-700 font-semibold">કુલ પાત્ર પશુધન</div>
            <div className="text-xl font-bold text-blue-900 font-mono mt-0.5">
              {monitoringData?.actual_eligible_count?.toLocaleString() ?? '-'}
            </div>
            <span className="text-[10px] text-blue-600">નોંધાયેલ પાત્ર પશુઓ</span>
          </div>

          <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200">
            <div className="text-[11px] text-emerald-700 font-semibold">રસીકરણ થયેલ</div>
            <div className="text-xl font-bold text-emerald-900 font-mono mt-0.5">
              {monitoringData?.total_vaccinated_count?.toLocaleString() ?? '-'}
            </div>
            <span className="text-[10px] text-emerald-600">સફળ રસીકરણ પૂર્ણ</span>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200">
            <div className="text-[11px] text-amber-700 font-semibold">બાકી પશુધન</div>
            <div className="text-xl font-bold text-amber-900 font-mono mt-0.5">
              {monitoringData?.total_remaining_count?.toLocaleString() ?? '-'}
            </div>
            <span className="text-[10px] text-amber-600">રસીકરણ બાકી</span>
          </div>

          <div className="p-3 rounded-xl bg-teal-50/80 border border-teal-200">
            <div className="text-[11px] text-teal-700 font-semibold">એકંદર પૂર્ણતા દર</div>
            <div className="text-xl font-bold text-teal-900 font-mono mt-0.5">
              {monitoringData?.overall_completion_percentage ?? 0}%
            </div>
            <div className="w-full bg-teal-200 h-1.5 rounded-full mt-1 overflow-hidden">
              <div
                className="bg-teal-700 h-full rounded-full transition-all"
                style={{ width: `${Math.min(100, monitoringData?.overall_completion_percentage ?? 0)}%` }}
              />
            </div>
          </div>
        </div>

        {/* 2. Vaccine Stock Demand & Future Forecasting Banner */}
        {demand && (
          <div
            className={`p-3.5 rounded-xl border transition-all ${
              demand.shortage_doses > 0
                ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                : 'bg-emerald-50/90 border-emerald-300 text-emerald-950'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                {demand.shortage_doses > 0 ? (
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <h4 className="font-bold text-xs flex items-center gap-1.5">
                    <span>રસી સ્ટોક અને ભવિષ્યની જરૂરિયાત વિશ્લેષણ (Vaccine Demand & Stock Forecasting)</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-mono bg-white border border-gray-200">
                      {demand.vaccine_name || demand.disease_code}
                    </span>
                  </h4>
                  <p className="text-xs font-semibold mt-1 text-slate-800">
                    {demand.advisory_message_gu}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 bg-white p-2 rounded-lg border border-gray-200 shrink-0 text-center font-mono text-xs">
                <div>
                  <span className="text-[10px] text-gray-500 block">જરૂરી ડોઝ</span>
                  <strong className="text-blue-900">{demand.required_doses.toLocaleString()}</strong>
                </div>
                <div className="h-6 w-px bg-gray-200" />
                <div>
                  <span className="text-[10px] text-gray-500 block">હાલનો સ્ટોક</span>
                  <strong className="text-emerald-700">{demand.current_stock_doses.toLocaleString()}</strong>
                </div>
                <div className="h-6 w-px bg-gray-200" />
                <div>
                  <span className="text-[10px] text-gray-500 block">
                    {demand.shortage_doses > 0 ? 'જરૂરી ઘટ' : 'સરપ્લસ'}
                  </span>
                  <strong className={demand.shortage_doses > 0 ? 'text-red-600' : 'text-emerald-700'}>
                    {demand.shortage_doses > 0
                      ? demand.shortage_doses.toLocaleString()
                      : (demand.current_stock_doses - demand.required_doses).toLocaleString()}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 1: Comprehensive Geographic & Species Analysis                */}
        {/* ================================================================= */}
        {activeTab === 'ANALYSIS' && (
          <div className="space-y-4 pt-1">
            {/* Geographic Distribution Section with Toggle */}
            <div className="bg-white p-3.5 rounded-xl border border-gray-200 shadow-2xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-2">
                <div>
                  <h4 className="font-bold text-xs text-gray-900 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-700" />
                    ભૌગોલિક વહેંચણી અને પ્રગતિ (Geographic Distribution Breakdown)
                  </h4>
                  <p className="text-[11px] text-gray-500">
                    {userRole === 'SYSTEM_ADMIN'
                      ? 'રાજ્ય કક્ષાએ તમામ જિલ્લા વાર વિશ્લેષણ'
                      : userRole === 'DAHO'
                      ? 'જિલ્લા કક્ષાએ તમામ તાલુકા વાર વિશ્લેષણ'
                      : 'તાલુકા કક્ષાએ તમામ ગામ વાર વિશ્લેષણ'}
                  </p>
                </div>

                {/* Level Selector */}
                <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg text-[11px]">
                  <button
                    type="button"
                    onClick={() => setGeoLevel('DISTRICT')}
                    className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                      geoLevel === 'DISTRICT' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    જિલ્લા વાર (District)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoLevel('TALUKA')}
                    className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                      geoLevel === 'TALUKA' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    તાલુકા વાર (Taluka)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoLevel('VILLAGE')}
                    className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                      geoLevel === 'VILLAGE' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    ગામ વાર (Village)
                  </button>
                </div>
              </div>

              {/* Geographic Cards Grid / Table */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {geographicItems.length === 0 ? (
                  <div className="col-span-full p-4 text-center text-gray-400">
                    કોઈ ભૌગોલિક એકમો ઉપલબ્ધ નથી.
                  </div>
                ) : (
                  geographicItems.map((item) => (
                    <div
                      key={item.unit_id}
                      className="p-3 rounded-lg border border-gray-100 bg-gray-50/70 hover:bg-white hover:border-gray-200 transition-all space-y-1.5"
                    >
                      <div className="flex items-center justify-between font-bold text-gray-900">
                        <span className="truncate">{item.name_gu}</span>
                        <span className="font-mono text-emerald-700 text-xs">
                          {item.completion_percentage}%
                        </span>
                      </div>

                      <div className="w-full bg-gray-200 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-600 h-full rounded-full"
                          style={{ width: `${Math.min(100, item.completion_percentage)}%` }}
                        />
                      </div>

                      <div className="grid grid-cols-3 text-[10px] text-gray-500 pt-1">
                        <div>
                          <span>પાત્ર:</span>{' '}
                          <strong className="text-gray-800 font-mono">{item.eligible_count}</strong>
                        </div>
                        <div>
                          <span>પૂર્ણ:</span>{' '}
                          <strong className="text-emerald-700 font-mono">{item.vaccinated_count}</strong>
                        </div>
                        <div>
                          <span>બાકી:</span>{' '}
                          <strong className="text-amber-700 font-mono">{item.remaining_count}</strong>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Species Distribution Breakdown */}
            <div className="bg-white p-3.5 rounded-xl border border-gray-200 shadow-2xs space-y-3">
              <h4 className="font-bold text-xs text-gray-900 flex items-center gap-1.5 border-b pb-2">
                <Layers className="w-4 h-4 text-emerald-700" />
                પશુ જાતિ વાર વહેંચણી અને પ્રગતિ (Species Distribution Breakdown)
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {(monitoringData?.species_distribution || []).length === 0 ? (
                  <div className="col-span-full p-4 text-center text-gray-400">
                    કોઈ જાતિવાર વિશ્લેષણ માહિતી ઉપલબ્ધ નથી.
                  </div>
                ) : (
                  (monitoringData?.species_distribution || []).map((sp) => (
                    <div
                      key={sp.species_code}
                      className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 text-xs">{sp.species_name_gu}</span>
                        <span className="text-[11px] font-mono font-bold text-emerald-700">
                          {sp.completion_percentage}%
                        </span>
                      </div>

                      <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-600 h-full rounded-full transition-all"
                          style={{ width: `${Math.min(100, sp.completion_percentage)}%` }}
                        />
                      </div>

                      <div className="grid grid-cols-3 text-[11px] text-slate-500 pt-0.5">
                        <div>
                          <span className="block text-[10px]">પાત્ર:</span>
                          <strong className="text-slate-800 font-mono">{sp.eligible_count}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px]">રસીકરણ:</span>
                          <strong className="text-emerald-700 font-mono">{sp.vaccinated_count}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px]">બાકી:</span>
                          <strong className="text-amber-700 font-mono">{sp.remaining_count}</strong>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: All Eligible Animals Paginated Table                       */}
        {/* ================================================================= */}
        {activeTab === 'ANIMALS' && (
          <div className="space-y-3 pt-1">
            {/* Filter and Search Toolbar */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 bg-gray-50 p-2.5 rounded-xl border border-gray-200">
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="ટેગ નં, પશુ કોડ અથવા પશુપાલકથી શોધો..."
                  value={animalSearch}
                  onChange={(e) => setAnimalSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-gray-300 focus:outline-none focus:ring-1 focus:ring-emerald-600 bg-white"
                />
              </div>

              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                {(['ALL', 'PENDING', 'VACCINATED'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setAnimalStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs rounded-lg font-semibold transition-colors ${
                      animalStatusFilter === st
                        ? 'bg-emerald-700 text-white shadow-2xs'
                        : 'bg-white border text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {st === 'ALL' && 'તમામ પશુઓ'}
                    {st === 'PENDING' && 'રસીકરણ બાકી'}
                    {st === 'VACCINATED' && 'રસીકરણ પૂર્ણ'}
                  </button>
                ))}
              </div>
            </div>

            {/* Animals Table */}
            {isLoadingAnimals ? (
              <div className="p-8 text-center bg-white rounded-xl border border-gray-200">
                <div className="inline-block animate-spin rounded-full h-6 w-6 border-b-2 border-emerald-700 mb-2" />
                <p className="text-xs text-gray-500">પાત્ર પશુઓની યાદી લોડ થઈ રહી છે...</p>
              </div>
            ) : animals.length === 0 ? (
              <div className="p-8 text-center bg-white rounded-xl border border-gray-200 text-gray-400">
                આ ઝુંબેશ હેઠળ કોઈ પાત્ર પશુ મળ્યા નથી.
              </div>
            ) : (
              <div className="border border-gray-200 rounded-xl overflow-hidden bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 uppercase text-[10px]">
                      <tr>
                        <th className="py-2.5 px-3">ટેગ / પશુ કોડ</th>
                        <th className="py-2.5 px-3">જાતિ & વય</th>
                        <th className="py-2.5 px-3">પશુપાલક વિગત</th>
                        <th className="py-2.5 px-3">સ્થળ (ગામ / તાલુકો)</th>
                        <th className="py-2.5 px-3">રસીકરણ સ્થિતિ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-gray-800">
                      {animals.map((a) => (
                        <tr key={a.animal_id} className="hover:bg-gray-50 transition-colors">
                          <td className="py-2.5 px-3">
                            <span className="font-bold text-gray-900 block font-mono">
                              {a.tag_number || a.animal_code}
                            </span>
                            {a.tag_number && (
                              <span className="text-[10px] text-gray-400 font-mono block">
                                {a.animal_code}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-semibold block">{a.species_name_gu}</span>
                            <span className="text-[10px] text-gray-500 block">
                              {a.age_months !== null && a.age_months !== undefined ? `${a.age_months} મહિના` : 'વય અજ્ઞાત'} |{' '}
                              {a.sex === 'MALE' ? 'નર' : a.sex === 'FEMALE' ? 'માદા' : a.sex}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="font-semibold text-gray-900 block">{a.farmer_name}</span>
                            <span className="text-[10px] text-gray-500 font-mono block">
                              {a.farmer_mobile || '-'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="block font-medium">{a.village_name_gu}</span>
                            <span className="text-[10px] text-gray-500 block">
                              {a.taluka_name_gu || '-'} | {a.district_name_gu || '-'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {a.is_vaccinated ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                <CheckCircle2 className="w-3 h-3" />
                                પૂર્ણ {a.vaccinated_date ? `(${a.vaccinated_date})` : ''}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                                બાકી (Pending)
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Controls */}
                <div className="flex items-center justify-between p-2.5 bg-gray-50 border-t border-gray-200 text-xs">
                  <span className="text-gray-500 text-[11px]">
                    કુલ {totalAnimals.toLocaleString()} માંથી {(animalPage - 1) * animalPageSize + 1} થી{' '}
                    {Math.min(animalPage * animalPageSize, totalAnimals)} પશુઓ દર્શાવેલ
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={animalPage <= 1}
                      onClick={() => fetchAnimals(animalPage - 1)}
                      className="px-2 py-1 rounded border bg-white disabled:opacity-40 text-gray-700 hover:bg-gray-100 text-[11px] font-semibold"
                    >
                      પાછલું (Previous)
                    </button>
                    <span className="px-2 font-mono text-gray-600 text-[11px]">
                      {animalPage} / {totalAnimalPages}
                    </span>
                    <button
                      type="button"
                      disabled={animalPage >= totalAnimalPages}
                      onClick={() => fetchAnimals(animalPage + 1)}
                      className="px-2 py-1 rounded border bg-white disabled:opacity-40 text-gray-700 hover:bg-gray-100 text-[11px] font-semibold"
                    >
                      આગલું (Next)
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: Village Staff & Verification Lifecycle                     */}
        {/* ================================================================= */}
        {activeTab === 'VILLAGES' && (
          <div className="space-y-3 pt-1">
            <div className="space-y-2">
              {(monitoringData?.villages || []).length === 0 ? (
                <div className="p-8 text-center bg-white rounded-xl border border-gray-200 text-gray-400">
                  આ ઝુંબેશ હેઠળ કોઈ ગામ જોડાયેલ નથી.
                </div>
              ) : (
                (monitoringData?.villages || []).map((v) => {
                  const statusBadge =
                    v.vo_acceptance_status === 'ACCEPTED' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                        ✓ સ્વીકૃત
                      </span>
                    ) : v.vo_acceptance_status === 'REJECTED' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold">
                        ✕ અસ્વીકૃત
                      </span>
                    ) : v.vo_acceptance_status === 'UNASSIGNED' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold">
                        બિન-સોંપાયેલ
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                        ⏳ પેન્ડિંગ
                      </span>
                    );

                  const verifBadge =
                    v.verification_status === 'VERIFIED_COMPLETED' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold border border-emerald-300">
                        ✓ પ્રમાણિત
                      </span>
                    ) : v.verification_status === 'SUBMITTED_FOR_VERIFICATION' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold border border-amber-300">
                        ⏳ ચકાસણી પેન્ડિંગ
                      </span>
                    ) : v.verification_status === 'REJECTED' ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold border border-red-300">
                        ✕ સુધારણા જરૂરી
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                        {v.vaccinated_count > 0 ? 'ચાલુ છે' : 'સોંપાયેલ'}
                      </span>
                    );

                  return (
                    <div key={v.village_id} className="p-3 rounded-xl border bg-white shadow-2xs space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b pb-2">
                        <div>
                          <div className="font-bold text-xs text-slate-900">
                            {v.village_name_gu} ({v.village_name_en || v.village_code})
                          </div>
                          <div className="text-[10px] text-slate-500">
                            તાલુકો: {v.taluka_name || '-'} | કોડ: {v.village_code}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {statusBadge}
                          {verifBadge}
                          {onVerificationReview && (
                            <button
                              type="button"
                              onClick={() => onVerificationReview(v)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                              <span>ચકાસણી સમીક્ષા</span>
                            </button>
                          )}
                          {onAssignStaff && (
                            <button
                              type="button"
                              onClick={() => onAssignStaff(v)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 transition-colors cursor-pointer"
                            >
                              <UserPlus className="w-3 h-3 text-[#135D43]" />
                              <span>+ સ્ટાફ સોંપો</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                        <div>
                          <span className="text-[10px] text-slate-500 block">વેટરનરી અધિકારી (VO)</span>
                          <span className="font-semibold text-slate-800">
                            {v.assigned_vo ? v.assigned_vo.full_name : 'નિયુક્ત નથી'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 block">પાત્ર / રસીકરણ</span>
                          <span className="font-mono font-semibold text-slate-800">
                            {v.eligible_count} / {v.vaccinated_count}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 block">બાકી પશુઓ</span>
                          <span className="font-mono font-semibold text-amber-700">{v.remaining_count}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 block">પૂર્ણતા દર</span>
                          <span className="font-mono font-bold text-emerald-700">{v.completion_percentage}%</span>
                        </div>
                      </div>

                      {v.assigned_fws && v.assigned_fws.length > 0 && (
                        <div className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            સોંપાયેલ ક્ષેત્રીય કાર્યકરો:{' '}
                            <strong>{v.assigned_fws.map((f) => f.full_name).join(', ')}</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="flex justify-end pt-3 border-t border-gray-200">
          <Button variant="outline" onClick={onClose}>
            બંધ કરો (Close)
          </Button>
        </div>
      </div>
    </Modal>
  );
};

