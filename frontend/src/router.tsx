import React, { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { LoginView } from './views/auth/LoginView';
import { FarmerLoginView } from './views/auth/FarmerLoginView';
import { AccessDeniedView } from './views/auth/AccessDeniedView';
import { LandingPage } from './views/LandingPage';

// Role Layouts (kept static so sidebar/header shell mounts immediately)
import {
  DahoLayoutWrapper,
  TahoLayoutWrapper,
  VoLayoutWrapper,
  FwLayoutWrapper,
  FarmerLayoutWrapper,
  CoopLayoutWrapper,
  AdminLayoutWrapper,
} from './layouts/RoleLayoutWrappers';

function lazyView<T extends Record<string, React.ComponentType<any>>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K
) {
  return React.lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] };
  });
}

// Route-level code-split views (prevents loading all 70+ role pages in initial bundle)
const DahoDistrictSelectorView = lazyView(() => import('./views/daho/DahoDistrictSelectorView'), 'DahoDistrictSelectorView');
const TahoTalukaSelectorView = lazyView(() => import('./views/taho/TahoTalukaSelectorView'), 'TahoTalukaSelectorView');
const TahoDashboard = lazyView(() => import('./views/taho/TahoDashboard'), 'TahoDashboard');
const TahoMapsView = lazyView(() => import('./views/taho/TahoMapsView'), 'TahoMapsView');
const TahoStaffView = lazyView(() => import('./views/taho/TahoStaffView'), 'TahoStaffView');
const TahoCampaignsView = lazyView(() => import('./views/taho/TahoCampaignsView'), 'TahoCampaignsView');
const TahoVaccinationsView = lazyView(() => import('./views/taho/TahoVaccinationsView'), 'TahoVaccinationsView');
const TahoAnimalsView = lazyView(() => import('./views/taho/TahoAnimalsView'), 'TahoAnimalsView');
const TahoFarmersView = lazyView(() => import('./views/taho/TahoFarmersView'), 'TahoFarmersView');
const TahoSurveillanceView = lazyView(() => import('./views/taho/TahoSurveillanceView'), 'TahoSurveillanceView');
const TahoReportsView = lazyView(() => import('./views/taho/TahoReportsView'), 'TahoReportsView');
const TahoProfileView = lazyView(() => import('./views/taho/TahoProfileView'), 'TahoProfileView');
const DahoDashboard = lazyView(() => import('./views/daho/DahoDashboard'), 'DahoDashboard');
const DahoCooperativesView = lazyView(() => import('./views/daho/DahoCooperativesView'), 'DahoCooperativesView');
const DahoMasterDataView = lazyView(() => import('./views/daho/DahoMasterDataView'), 'DahoMasterDataView');
const DahoStaffView = lazyView(() => import('./views/daho/DahoStaffView'), 'DahoStaffView');
const DahoCampaignsView = lazyView(() => import('./views/daho/DahoCampaignsView'), 'DahoCampaignsView');
const DahoCampsView = lazyView(() => import('./views/daho/DahoCampsView'), 'DahoCampsView');
const DahoInventoryView = lazyView(() => import('./views/daho/DahoInventoryView'), 'DahoInventoryView');
const DahoSurveillanceView = lazyView(() => import('./views/daho/DahoSurveillanceView'), 'DahoSurveillanceView');
const DahoMapsView = lazyView(() => import('./views/daho/DahoMapsView'), 'DahoMapsView');
const DahoReportsView = lazyView(() => import('./views/daho/DahoReportsView'), 'DahoReportsView');
const DahoProfileView = lazyView(() => import('./views/daho/DahoProfileView'), 'DahoProfileView');
const VoDashboard = lazyView(() => import('./views/vo/VoDashboard'), 'VoDashboard');
const VoDiseaseInboxView = lazyView(() => import('./views/vo/VoDiseaseInboxView'), 'VoDiseaseInboxView');
const VoAnimalsView = lazyView(() => import('./views/vo/VoAnimalsView'), 'VoAnimalsView');
const VoVaccinationsView = lazyView(() => import('./views/vo/VoVaccinationsView'), 'VoVaccinationsView');
const VoCampaignsView = lazyView(() => import('./views/vo/VoCampaignsView'), 'VoCampaignsView');
const VoCampsView = lazyView(() => import('./views/vo/VoCampsView'), 'VoCampsView');
const VoInventoryView = lazyView(() => import('./views/vo/VoInventoryView'), 'VoInventoryView');
const VoSyncView = lazyView(() => import('./views/vo/VoSyncView'), 'VoSyncView');
const VoProfileView = lazyView(() => import('./views/vo/VoProfileView'), 'VoProfileView');
const VoReportsView = lazyView(() => import('./views/vo/VoReportsView'), 'VoReportsView');
const VoMapsView = lazyView(() => import('./views/vo/VoMapsView'), 'VoMapsView');
const VoFarmersView = lazyView(() => import('./views/vo/VoFarmersView'), 'VoFarmersView');
const VoStaffView = lazyView(() => import('./views/vo/VoStaffView'), 'VoStaffView');
const VoVillagesView = lazyView(() => import('./views/vo/VoVillagesView'), 'VoVillagesView');
const FwDashboard = lazyView(() => import('./views/fw/FwDashboard'), 'FwDashboard');
const FwVillagesView = lazyView(() => import('./views/fw/FwVillagesView'), 'FwVillagesView');
const FwFarmersView = lazyView(() => import('./views/fw/FwFarmersView'), 'FwFarmersView');
const FwAnimalsView = lazyView(() => import('./views/fw/FwAnimalsView'), 'FwAnimalsView');
const FwScanView = lazyView(() => import('./views/fw/FwScanView'), 'FwScanView');
const FwVaccinationsView = lazyView(() => import('./views/fw/FwVaccinationsView'), 'FwVaccinationsView');
const FwReportsView = lazyView(() => import('./views/fw/FwReportsView'), 'FwReportsView');
const FwProfileView = lazyView(() => import('./views/fw/FwProfileView'), 'FwProfileView');
const FarmerDashboard = lazyView(() => import('./views/farmer/FarmerDashboard'), 'FarmerDashboard');
const FarmerAnimalsView = lazyView(() => import('./views/farmer/FarmerAnimalsView'), 'FarmerAnimalsView');
const FarmerProfileView = lazyView(() => import('./views/farmer/FarmerProfileView'), 'FarmerProfileView');
const CoopDashboard = lazyView(() => import('./views/coop/CoopDashboard'), 'CoopDashboard');
const CoopFarmersView = lazyView(() => import('./views/coop/CoopFarmersView'), 'CoopFarmersView');
const CoopAnimalsView = lazyView(() => import('./views/coop/CoopAnimalsView'), 'CoopAnimalsView');
const CoopVaccinationsView = lazyView(() => import('./views/coop/CoopVaccinationsView'), 'CoopVaccinationsView');
const CoopCampaignsView = lazyView(() => import('./views/coop/CoopCampaignsView'), 'CoopCampaignsView');
const CoopSurveillanceView = lazyView(() => import('./views/coop/CoopSurveillanceView'), 'CoopSurveillanceView');
const CoopVillageProgressView = lazyView(() => import('./views/coop/CoopVillageProgressView'), 'CoopVillageProgressView');
const CoopMapsView = lazyView(() => import('./views/coop/CoopMapsView'), 'CoopMapsView');
const CoopCampsView = lazyView(() => import('./views/coop/CoopCampsView'), 'CoopCampsView');
const CoopReportsView = lazyView(() => import('./views/coop/CoopReportsView'), 'CoopReportsView');
const CoopProfileView = lazyView(() => import('./views/coop/CoopProfileView'), 'CoopProfileView');
const AdminDashboard = lazyView(() => import('./views/admin/AdminDashboard'), 'AdminDashboard');
const AdminCampaignsView = lazyView(() => import('./views/admin/AdminCampaignsView'), 'AdminCampaignsView');
const AdminMasterManagementView = lazyView(() => import('./views/admin/AdminMasterManagementView'), 'AdminMasterManagementView');
const AdminStateMapView = lazyView(() => import('./views/admin/AdminStateMapView'), 'AdminStateMapView');
const AdminGeographyView = lazyView(() => import('./views/admin/AdminGeographyView'), 'AdminGeographyView');
const AdminDahoView = lazyView(() => import('./views/admin/AdminDahoView'), 'AdminDahoView');
const AdminAssignmentsView = lazyView(() => import('./views/admin/AdminAssignmentsView'), 'AdminAssignmentsView');
const AdminOperationalOversightView = lazyView(() => import('./views/admin/AdminOperationalOversightView'), 'AdminOperationalOversightView');
const AdminRbacView = lazyView(() => import('./views/admin/AdminRbacView'), 'AdminRbacView');
const AdminUsersView = lazyView(() => import('./views/admin/AdminUsersView'), 'AdminUsersView');
const AdminDevicesView = lazyView(() => import('./views/admin/AdminDevicesView'), 'AdminDevicesView');
const AdminAuditLogsView = lazyView(() => import('./views/admin/AdminAuditLogsView'), 'AdminAuditLogsView');
const AdminSystemHealthView = lazyView(() => import('./views/admin/AdminSystemHealthView'), 'AdminSystemHealthView');
const AdminProfileView = lazyView(() => import('./views/admin/AdminProfileView'), 'AdminProfileView');
const FwDiseaseReportView = lazyView(() => import('./views/fw/FwDiseaseReportView'), 'FwDiseaseReportView');
const FwAttachmentView = lazyView(() => import('./views/fw/FwAttachmentView'), 'FwAttachmentView');
const FwPendingView = lazyView(() => import('./views/fw/FwPendingView'), 'FwPendingView');
const FwSyncView = lazyView(() => import('./views/fw/FwSyncView'), 'FwSyncView');
const NotificationsView = lazyView(() => import('./views/notifications/NotificationsView'), 'NotificationsView');
const InferenceAnalyticsDashboard = lazyView(() => import('./views/analytics/InferenceAnalyticsDashboard'), 'InferenceAnalyticsDashboard');

const RootRedirect: React.FC = () => {
  const { isAuthenticated, rolePrefix, isLoading } = useAuth();
  if (isLoading) return null;
  if (!isAuthenticated) return <LandingPage />;
  return <Navigate to={rolePrefix} replace />;
};

const RouteFallback: React.FC = () => (
  <div className="min-h-[40vh] flex items-center justify-center text-xs text-slate-500">
    <div className="flex items-center gap-2">
      <div className="w-5 h-5 rounded-full border-2 border-[#176B5B] border-t-transparent animate-spin" />
      <span>લોડ થઈ રહ્યું છે...</span>
    </div>
  </div>
);

export const AppRoutes: React.FC = () => {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
      {/* Public Auth Routes */}
      <Route path="/login" element={<LoginView />} />
      <Route path="/farmer/login" element={<FarmerLoginView />} />
      <Route path="/access-denied" element={<AccessDeniedView />} />

      {/* Root Dynamic Redirect */}
      <Route path="/" element={<RootRedirect />} />

      {/* DAHO District Selection Screen (Multi-District Jurisdiction) */}
      <Route
        path="/daho/select-district"
        element={
          <ProtectedRoute allowedRoles={['DAHO', 'SYS_ADMIN']}>
            <DahoDistrictSelectorView />
          </ProtectedRoute>
        }
      />

      {/* TAHO Taluka Selection Screen (Multi-Taluka Jurisdiction) */}
      <Route
        path="/taho/select-taluka"
        element={
          <ProtectedRoute allowedRoles={['TAHO', 'SYS_ADMIN']}>
            <TahoTalukaSelectorView />
          </ProtectedRoute>
        }
      />

      {/* DAHO Protected Tree */}
      <Route
        path="/daho"
        element={
          <ProtectedRoute allowedRoles={['DAHO']}>
            <DahoLayoutWrapper />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/daho/overview" replace />} />
        <Route path="overview" element={<DahoDashboard />} />
        <Route path="cooperatives" element={<ProtectedRoute requiredPermission="coop.manage"><DahoCooperativesView /></ProtectedRoute>} />
        <Route path="master-data" element={<ProtectedRoute requiredPermission="geo.district.manage"><DahoMasterDataView /></ProtectedRoute>} />
        <Route path="staff" element={<ProtectedRoute requiredPermission="user.staff.manage"><DahoStaffView /></ProtectedRoute>} />
        <Route path="campaigns" element={<ProtectedRoute requiredPermission="campaign.monitor"><DahoCampaignsView /></ProtectedRoute>} />
        <Route path="camps" element={<ProtectedRoute requiredPermission="campaign.monitor"><DahoCampsView /></ProtectedRoute>} />
        <Route path="inventory" element={<ProtectedRoute requiredPermission="reports.district"><DahoInventoryView /></ProtectedRoute>} />
        <Route path="surveillance" element={<ProtectedRoute requiredPermission="disease.case.assign"><DahoSurveillanceView /></ProtectedRoute>} />
        <Route path="maps" element={<ProtectedRoute requiredPermission="map.view"><DahoMapsView /></ProtectedRoute>} />
        <Route path="map" element={<Navigate to="/daho/maps" replace />} />
        <Route path="reports" element={<ProtectedRoute requiredPermission="reports.district"><DahoReportsView /></ProtectedRoute>} />
        <Route path="analytics" element={<ProtectedRoute requiredPermission="reports.district"><InferenceAnalyticsDashboard /></ProtectedRoute>} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<DahoProfileView />} />
      </Route>

      {/* TAHO Protected Tree */}
      <Route
        path="/taho"
        element={
          <ProtectedRoute allowedRoles={['TAHO']}>
            <TahoLayoutWrapper />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/taho/overview" replace />} />
        <Route path="overview" element={<TahoDashboard />} />
        <Route path="maps" element={<ProtectedRoute requiredPermission="map.view"><TahoMapsView /></ProtectedRoute>} />
        <Route path="map" element={<Navigate to="/taho/maps" replace />} />
        <Route path="staff" element={<ProtectedRoute requiredPermission="user.staff.manage"><TahoStaffView /></ProtectedRoute>} />
        <Route path="campaigns" element={<ProtectedRoute requiredPermission="campaign.monitor"><TahoCampaignsView /></ProtectedRoute>} />
        <Route path="vaccinations" element={<ProtectedRoute requiredPermission="vaccination.history.view"><TahoVaccinationsView /></ProtectedRoute>} />
        <Route path="animals" element={<ProtectedRoute requiredPermission="animal.view"><TahoAnimalsView /></ProtectedRoute>} />
        <Route path="farmers" element={<ProtectedRoute requiredPermission="farmer.view"><TahoFarmersView /></ProtectedRoute>} />
        <Route path="surveillance" element={<ProtectedRoute requiredPermission="disease.case.assign"><TahoSurveillanceView /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute requiredPermission="reports.taluka"><TahoReportsView /></ProtectedRoute>} />
        <Route path="analytics" element={<ProtectedRoute requiredPermission="reports.taluka"><InferenceAnalyticsDashboard /></ProtectedRoute>} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<TahoProfileView />} />
      </Route>

      {/* VO Protected Tree */}
      <Route
        path="/vo"
        element={
          <ProtectedRoute allowedRoles={['VO']}>
            <VoLayoutWrapper />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/vo/overview" replace />} />
        <Route path="overview" element={<VoDashboard />} />
        <Route path="villages" element={<ProtectedRoute requiredPermission="map.view"><VoVillagesView /></ProtectedRoute>} />
        <Route path="staff" element={<ProtectedRoute requiredPermission="user.staff.manage"><VoStaffView /></ProtectedRoute>} />
        <Route path="farmers" element={<ProtectedRoute requiredPermission="farmer.view"><VoFarmersView /></ProtectedRoute>} />
        <Route path="surveillance-reviews" element={<ProtectedRoute requiredPermission="disease.report"><VoDiseaseInboxView /></ProtectedRoute>} />
        <Route path="animals" element={<ProtectedRoute requiredPermission="animal.view"><VoAnimalsView /></ProtectedRoute>} />
        <Route path="vaccinations" element={<ProtectedRoute requiredPermission="vaccination.create"><VoVaccinationsView /></ProtectedRoute>} />
        <Route path="campaigns" element={<ProtectedRoute requiredPermission="campaign.monitor"><VoCampaignsView /></ProtectedRoute>} />
        <Route path="camps" element={<ProtectedRoute requiredPermission="campaign.monitor"><VoCampsView /></ProtectedRoute>} />
        <Route path="inventory" element={<ProtectedRoute requiredPermission="reports.village"><VoInventoryView /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute requiredPermission="reports.village"><VoReportsView /></ProtectedRoute>} />
        <Route path="analytics" element={<ProtectedRoute requiredPermission="reports.village"><InferenceAnalyticsDashboard /></ProtectedRoute>} />
        <Route path="maps" element={<ProtectedRoute requiredPermission="map.view"><VoMapsView /></ProtectedRoute>} />
        <Route path="map" element={<Navigate to="/vo/maps" replace />} />
        <Route path="sync" element={<VoSyncView />} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<VoProfileView />} />
      </Route>

      {/* Field Worker Protected Tree */}
      <Route
        path="/fw"
        element={
          <ProtectedRoute allowedRoles={['FW']}>
            <FwLayoutWrapper />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/fw/home" replace />} />
        <Route path="home" element={<FwDashboard />} />
        <Route path="villages" element={<ProtectedRoute requiredPermission="map.view"><FwVillagesView /></ProtectedRoute>} />
        <Route path="farmers" element={<ProtectedRoute requiredPermission="farmer.view"><FwFarmersView /></ProtectedRoute>} />
        <Route path="animals" element={<ProtectedRoute requiredPermission="animal.register"><FwAnimalsView /></ProtectedRoute>} />
        <Route path="scan" element={<ProtectedRoute requiredPermission="animal.view"><FwScanView /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute requiredPermission="reports.village"><FwReportsView /></ProtectedRoute>} />
        <Route path="analytics" element={<ProtectedRoute requiredPermission="reports.village"><InferenceAnalyticsDashboard /></ProtectedRoute>} />
        <Route path="reports/new" element={<ProtectedRoute requiredPermission="disease.report"><FwDiseaseReportView /></ProtectedRoute>} />
        <Route path="reports/attachments" element={<ProtectedRoute requiredPermission="disease.report"><FwAttachmentView /></ProtectedRoute>} />
        <Route path="vaccinations" element={<ProtectedRoute requiredPermission="vaccination.create"><FwVaccinationsView /></ProtectedRoute>} />
        <Route path="pending" element={<ProtectedRoute requiredPermission="vaccination.create"><FwPendingView /></ProtectedRoute>} />
        <Route path="maps" element={<ProtectedRoute requiredPermission="map.view"><VoMapsView /></ProtectedRoute>} />
        <Route path="map" element={<Navigate to="/fw/maps" replace />} />
        <Route path="sync" element={<FwSyncView />} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<FwProfileView />} />
      </Route>

      {/* Farmer Protected Tree */}
      <Route
        path="/farmer"
        element={
          <ProtectedRoute allowedRoles={['FARMER']}>
            <FarmerLayoutWrapper />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/farmer/home" replace />} />
        <Route path="home" element={<FarmerDashboard />} />
        <Route path="animals" element={<ProtectedRoute requiredPermission="animal.view"><FarmerAnimalsView /></ProtectedRoute>} />
        <Route path="maps" element={<ProtectedRoute requiredPermission="map.view"><DahoMapsView /></ProtectedRoute>} />
        <Route path="map" element={<Navigate to="/farmer/maps" replace />} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<FarmerProfileView />} />
      </Route>

      {/* Cooperative Protected Tree */}
      <Route
        path="/coop"
        element={
          <ProtectedRoute allowedRoles={['COOP']}>
            <CoopLayoutWrapper />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/coop/overview" replace />} />
        <Route path="overview" element={<CoopDashboard />} />
        <Route path="farmers" element={<ProtectedRoute requiredPermission="farmer.view"><CoopFarmersView /></ProtectedRoute>} />
        <Route path="animals" element={<ProtectedRoute requiredPermission="animal.view"><CoopAnimalsView /></ProtectedRoute>} />
        <Route path="vaccinations" element={<ProtectedRoute requiredPermission="vaccination.history.view"><CoopVaccinationsView /></ProtectedRoute>} />
        <Route path="campaigns" element={<ProtectedRoute requiredPermission="campaign.monitor"><CoopCampaignsView /></ProtectedRoute>} />
        <Route path="village-progress" element={<ProtectedRoute requiredPermission="coop.monitor"><CoopVillageProgressView /></ProtectedRoute>} />
        <Route path="maps" element={<ProtectedRoute requiredPermission="map.view"><CoopMapsView /></ProtectedRoute>} />
        <Route path="map" element={<Navigate to="/coop/maps" replace />} />
        <Route path="camps" element={<ProtectedRoute requiredPermission="coop.schedules.create"><CoopCampsView /></ProtectedRoute>} />
        <Route path="surveillance" element={<ProtectedRoute requiredPermission="reports.analytics.disease"><CoopSurveillanceView /></ProtectedRoute>} />
        <Route path="reports" element={<ProtectedRoute requiredPermission="reports.village"><CoopReportsView /></ProtectedRoute>} />
        <Route path="analytics" element={<ProtectedRoute requiredPermission="reports.village"><InferenceAnalyticsDashboard /></ProtectedRoute>} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<CoopProfileView />} />
      </Route>

      {/* SYS_ADMIN / SUPER_ADMIN Protected Tree */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={['SYS_ADMIN']}>
            <AdminLayoutWrapper />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/admin/overview" replace />} />
        <Route path="overview" element={<AdminDashboard />} />
        <Route path="campaigns" element={<ProtectedRoute requiredPermission="campaign.configure"><AdminCampaignsView /></ProtectedRoute>} />
        <Route path="masters" element={<ProtectedRoute requiredPermission="system.settings.manage"><AdminMasterManagementView /></ProtectedRoute>} />
        <Route path="map" element={<ProtectedRoute requiredPermission="map.view"><AdminStateMapView /></ProtectedRoute>} />
        <Route path="geography" element={<ProtectedRoute requiredPermission="geo.state.manage"><AdminGeographyView /></ProtectedRoute>} />
        <Route path="daho" element={<ProtectedRoute requiredPermission="user.daho.create"><AdminDahoView /></ProtectedRoute>} />
        <Route path="assignments" element={<ProtectedRoute requiredPermission="user.role.assign"><AdminAssignmentsView /></ProtectedRoute>} />
        <Route path="oversight" element={<ProtectedRoute requiredPermission="reports.district"><AdminOperationalOversightView /></ProtectedRoute>} />
        <Route path="analytics" element={<ProtectedRoute requiredPermission="reports.district"><InferenceAnalyticsDashboard /></ProtectedRoute>} />
        <Route path="rbac" element={<ProtectedRoute requiredPermission="system.roles.manage"><AdminRbacView /></ProtectedRoute>} />
        <Route path="roles" element={<ProtectedRoute requiredPermission="system.roles.manage"><AdminRbacView /></ProtectedRoute>} />
        <Route path="users" element={<ProtectedRoute requiredPermission="user.staff.manage"><AdminUsersView /></ProtectedRoute>} />
        <Route path="devices" element={<ProtectedRoute requiredPermission="system.settings.manage"><AdminDevicesView /></ProtectedRoute>} />
        <Route path="audit-logs" element={<ProtectedRoute requiredPermission="system.logs.view"><AdminAuditLogsView /></ProtectedRoute>} />
        <Route path="system-health" element={<ProtectedRoute requiredPermission="system.settings.manage"><AdminSystemHealthView /></ProtectedRoute>} />
        <Route path="notifications" element={<NotificationsView />} />
        <Route path="profile" element={<AdminProfileView />} />
      </Route>

      {/* Wildcard / Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
};
