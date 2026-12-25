import { QueryClient } from '@tanstack/react-query';
import { apiCache } from '../utils/apiCache';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000, // 1 minute fresh window
      gcTime: 10 * 60 * 1000, // 10 minutes in-memory retention
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

/**
 * Invalidate ONLY domain-relevant cached entries instead of wiping unrelated
 * map GeoJSON, master data, or navigation reference caches.
 */
export function invalidateCacheForMutation(path: string): void {
  const p = path.toLowerCase();

  if (p.includes('/master/')) {
    apiCache.invalidatePatterns(['/master/', '/analytics/metadata']);
    queryClient.invalidateQueries({ queryKey: ['master'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
    return;
  }

  if (p.includes('/campaigns') || p.includes('/camps')) {
    apiCache.invalidatePatterns([
      '/campaigns',
      '/camps',
      '/overview',
      '/gis-analytics',
      '/maps/layers',
      '/cooperative/analytics',
      '/cooperative/village-map',
    ]);
    queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    return;
  }

  if (p.includes('/vaccinations') || p.includes('/treatments') || p.includes('/observations')) {
    apiCache.invalidatePatterns([
      '/vaccinations',
      '/overview',
      '/analytics',
      '/gis-analytics',
      '/village-analytics',
      '/maps/layers',
      '/taho/animals',
      '/daho/vaccination-records',
      '/cooperative/analytics',
      '/cooperative/vaccinations',
      '/cooperative/village-map',
      '/village-progress',
    ]);
    queryClient.invalidateQueries({ queryKey: ['vaccinations'] });
    queryClient.invalidateQueries({ queryKey: ['animals'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    return;
  }

  if (p.includes('/animals')) {
    apiCache.invalidatePatterns([
      '/animals',
      '/overview',
      '/analytics',
      '/gis-analytics',
      '/village-analytics',
      '/maps/layers',
      '/cooperative/',
    ]);
    queryClient.invalidateQueries({ queryKey: ['animals'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    return;
  }

  if (p.includes('/farmers') || p.includes('/cooperative')) {
    apiCache.invalidatePatterns([
      '/farmers',
      '/cooperative',
      '/overview',
      '/taho/hierarchy',
      '/gis-analytics',
      '/village-analytics',
    ]);
    queryClient.invalidateQueries({ queryKey: ['farmers'] });
    queryClient.invalidateQueries({ queryKey: ['coop'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    return;
  }

  if (p.includes('/disease-reports') || p.includes('/surveillance')) {
    apiCache.invalidatePatterns([
      '/disease-reports',
      '/surveillance',
      '/disease-alerts',
      '/overview',
      '/analytics/disease',
      '/gis-analytics',
      '/village-analytics',
      '/maps/layers',
      '/cooperative/',
    ]);
    queryClient.invalidateQueries({ queryKey: ['surveillance'] });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    return;
  }

  if (p.includes('/geography') || p.includes('/districts') || p.includes('/talukas') || p.includes('/villages')) {
    apiCache.invalidatePatterns([
      '/maps/',
      '/administration/districts',
      '/administration/daho',
      '/administration/taho',
      '/administration/villages',
      '/overview',
    ]);
    queryClient.invalidateQueries({ queryKey: ['taho', 'hierarchy'] });
    queryClient.invalidateQueries({ queryKey: ['geo'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    return;
  }

  if (p.includes('/daho') || p.includes('/taho') || p.includes('/users') || p.includes('/rbac') || p.includes('/veterinary-officers') || p.includes('/field-workers')) {
    apiCache.invalidatePatterns([
      '/administration/super-admin',
      '/administration/daho',
      '/administration/taho',
      '/maps/state/gujarat',
      '/maps/talukas-geojson',
      '/maps/districts/',
      '/rbac',
    ]);
    queryClient.invalidateQueries({ queryKey: ['admin'] });
    queryClient.invalidateQueries({ queryKey: ['taho'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    return;
  }

  // Fallback: invalidate operational analytics/overviews without wiping heavy static GeoJSON or master tables
  apiCache.invalidatePatterns(['/overview', '/dashboard', '/analytics', '/taho/', '/daho/']);
  queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}
