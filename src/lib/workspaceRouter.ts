import type { NavSectionId } from '../types/autodev';
import type { FactoryStationId } from './factoryPipelineState';

export type WorkspaceRouteId = NavSectionId;
export type OperationalRouteId = Exclude<WorkspaceRouteId, 'studio'>;

export interface OperationalRouteMeta {
  id: OperationalRouteId;
  path: string;
  stationId: FactoryStationId;
  label: string;
  shortLabel: string;
  supportsRunId?: boolean;
}

export const OPERATIONAL_ROUTES: readonly OperationalRouteMeta[] = [
  {
    id: 'environment',
    path: '/environment',
    stationId: 'ST-00',
    label: '指挥调度中心',
    shortLabel: '指挥调度',
  },
  {
    id: 'prd',
    path: '/prd',
    stationId: 'ST-01',
    label: '架构策划部',
    shortLabel: '架构策划',
    supportsRunId: true,
  },
  {
    id: 'pipeline',
    path: '/pipeline',
    stationId: 'ST-02',
    label: '编码流水线',
    shortLabel: '编码流水',
    supportsRunId: true,
  },
  {
    id: 'quality',
    path: '/quality',
    stationId: 'ST-03',
    label: '质检进化中心',
    shortLabel: '质检进化',
  },
  {
    id: 'approval',
    path: '/approval',
    stationId: 'ST-04',
    label: '验收签批部',
    shortLabel: '验收签批',
    supportsRunId: true,
  },
  {
    id: 'requirements',
    path: '/requirements',
    stationId: 'ST-05',
    label: '项目档案看板',
    shortLabel: '项目档案',
  },
] as const;

export const STUDIO_ROUTE_PATH = '/studio';
export const DEFAULT_WORKSPACE_ROUTE: OperationalRouteId = 'environment';

const PATH_TO_ROUTE: Record<string, WorkspaceRouteId> = {
  '/': DEFAULT_WORKSPACE_ROUTE,
  '/environment': 'environment',
  '/prd': 'prd',
  '/pipeline': 'pipeline',
  '/quality': 'quality',
  '/approval': 'approval',
  '/requirements': 'requirements',
  '/studio': 'studio',
};

const ROUTE_TO_PATH: Record<WorkspaceRouteId, string> = {
  environment: '/environment',
  prd: '/prd',
  pipeline: '/pipeline',
  quality: '/quality',
  approval: '/approval',
  requirements: '/requirements',
  studio: STUDIO_ROUTE_PATH,
};

const STATION_TO_ROUTE: Record<FactoryStationId, OperationalRouteId> = {
  'ST-00': 'environment',
  'ST-01': 'prd',
  'ST-02': 'pipeline',
  'ST-03': 'quality',
  'ST-04': 'approval',
  'ST-05': 'requirements',
};

const ROUTE_TO_STATION: Record<OperationalRouteId, FactoryStationId> = {
  environment: 'ST-00',
  prd: 'ST-01',
  pipeline: 'ST-02',
  quality: 'ST-03',
  approval: 'ST-04',
  requirements: 'ST-05',
};

export interface ParsedWorkspaceLocation {
  route: WorkspaceRouteId;
  runId: string | null;
}

export function normalizeWorkspacePathname(pathname: string): string {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') return '/';
  const withoutTrailing = trimmed.replace(/\/+$/, '');
  return (withoutTrailing.startsWith('/') ? withoutTrailing : `/${withoutTrailing}`).toLowerCase();
}

export function parseWorkspaceLocation(
  pathname: string,
  search = ''
): ParsedWorkspaceLocation {
  const normalizedPath = normalizeWorkspacePathname(pathname);
  const route = PATH_TO_ROUTE[normalizedPath] ?? DEFAULT_WORKSPACE_ROUTE;
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawRunId = params.get('runId')?.trim() ?? '';
  return {
    route,
    runId: rawRunId ? rawRunId : null,
  };
}

export function routeSupportsRunId(route: WorkspaceRouteId): boolean {
  return route === 'pipeline' || route === 'approval' || route === 'prd';
}

export function buildWorkspaceUrl(
  route: WorkspaceRouteId,
  runId?: string | null
): string {
  const basePath = ROUTE_TO_PATH[route] ?? ROUTE_TO_PATH[DEFAULT_WORKSPACE_ROUTE];
  const trimmedRunId = typeof runId === 'string' ? runId.trim() : '';
  if (!trimmedRunId || !routeSupportsRunId(route)) {
    return basePath;
  }
  const params = new URLSearchParams();
  params.set('runId', trimmedRunId);
  return `${basePath}?${params.toString()}`;
}

export function stationIdToRoute(stationId: FactoryStationId): OperationalRouteId {
  return STATION_TO_ROUTE[stationId];
}

export function routeToStationId(route: OperationalRouteId): FactoryStationId {
  return ROUTE_TO_STATION[route];
}

export function isOperationalRoute(route: WorkspaceRouteId): route is OperationalRouteId {
  return route !== 'studio';
}
