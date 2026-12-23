import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceUrl,
  isOperationalRoute,
  OPERATIONAL_ROUTES,
  parseWorkspaceLocation,
  routeToStationId,
  stationIdToRoute,
} from './workspaceRouter';

test('workspaceRouter: parses root and all 6 operational routes plus studio', () => {
  assert.deepEqual(parseWorkspaceLocation('/', ''), {
    route: 'environment',
    runId: null,
  });
  assert.deepEqual(parseWorkspaceLocation('/environment', ''), {
    route: 'environment',
    runId: null,
  });
  assert.deepEqual(parseWorkspaceLocation('/prd/', ''), {
    route: 'prd',
    runId: null,
  });
  assert.deepEqual(parseWorkspaceLocation('/pipeline', '?runId=run-123'), {
    route: 'pipeline',
    runId: 'run-123',
  });
  assert.deepEqual(parseWorkspaceLocation('/quality', ''), {
    route: 'quality',
    runId: null,
  });
  assert.deepEqual(parseWorkspaceLocation('/approval', '?runId=run-456'), {
    route: 'approval',
    runId: 'run-456',
  });
  assert.deepEqual(parseWorkspaceLocation('/requirements', ''), {
    route: 'requirements',
    runId: null,
  });
  assert.deepEqual(parseWorkspaceLocation('/studio', ''), {
    route: 'studio',
    runId: null,
  });
  assert.deepEqual(parseWorkspaceLocation('/unknown/path', '?runId=run-789'), {
    route: 'environment',
    runId: 'run-789',
  });
});

test('workspaceRouter: builds canonical URLs with runId query params for run-aware routes', () => {
  assert.equal(buildWorkspaceUrl('pipeline', 'run-42'), '/pipeline?runId=run-42');
  assert.equal(buildWorkspaceUrl('approval', 'run-99'), '/approval?runId=run-99');
  assert.equal(buildWorkspaceUrl('prd', 'run-7'), '/prd?runId=run-7');
  assert.equal(buildWorkspaceUrl('pipeline', null), '/pipeline');
  assert.equal(buildWorkspaceUrl('environment', 'run-42'), '/environment');
  assert.equal(buildWorkspaceUrl('studio', 'run-42'), '/studio');
});

test('workspaceRouter: maps all 6 operational stations bidirectionally', () => {
  assert.equal(OPERATIONAL_ROUTES.length, 6);
  for (const item of OPERATIONAL_ROUTES) {
    assert.equal(isOperationalRoute(item.id), true);
    assert.equal(routeToStationId(item.id), item.stationId);
    assert.equal(stationIdToRoute(item.stationId), item.id);
  }
  assert.equal(isOperationalRoute('studio'), false);
});
