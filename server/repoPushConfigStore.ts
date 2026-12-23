import fs from 'fs';
import path from 'path';
import { FIXED_TARGET_REPO } from '../src/lib/workflowBuilder.ts';
import {
  DEFAULT_REPO_PUSH_ENABLED,
  formatRepoPushBlockedError,
  isProtectedTargetRepo,
  type RepoPushConfigState,
} from '../src/lib/repoPushGuard.ts';

interface PersistedRepoPushFile {
  enabled: boolean;
  updatedAt: string;
  updatedBy: string;
}

const DATA_DIR = path.join(process.cwd(), '.autodev-data');
// Strictly local-only runtime switch file (NEVER synced to GitHub `autodev-state`)
const REPO_PUSH_CONFIG_FILE = path.join(DATA_DIR, 'repo-push-config-v1.json');

let cachedRuntimeOverride: PersistedRepoPushFile | null | undefined = undefined;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function isEnvRepoPushEnabled(): boolean {
  const raw = (process.env.AUTODEV_ALLOW_REPO_PUSH || '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function loadRuntimeOverrideFromDisk(): PersistedRepoPushFile | null {
  try {
    if (!fs.existsSync(REPO_PUSH_CONFIG_FILE)) {
      return null;
    }
    const raw = fs.readFileSync(REPO_PUSH_CONFIG_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedRepoPushFile>;
    if (typeof parsed.enabled !== 'boolean') {
      return null;
    }
    return {
      enabled: parsed.enabled,
      updatedAt:
        typeof parsed.updatedAt === 'string' && parsed.updatedAt
          ? parsed.updatedAt
          : new Date().toISOString(),
      updatedBy:
        typeof parsed.updatedBy === 'string' && parsed.updatedBy
          ? parsed.updatedBy
          : '控制面操作员',
    };
  } catch {
    return null;
  }
}

function getRuntimeOverride(): PersistedRepoPushFile | null {
  if (cachedRuntimeOverride === undefined) {
    cachedRuntimeOverride = loadRuntimeOverrideFromDisk();
  }
  return cachedRuntimeOverride;
}

export function getRepoPushConfigState(): RepoPushConfigState {
  const envEnabled = isEnvRepoPushEnabled();
  const runtimeOverride = getRuntimeOverride();

  if (runtimeOverride !== null) {
    return {
      enabled: runtimeOverride.enabled,
      source: 'runtime_override',
      targetRepoFullName: FIXED_TARGET_REPO.fullName,
      envAllowRepoPush: envEnabled,
      updatedAt: runtimeOverride.updatedAt,
      updatedBy: runtimeOverride.updatedBy,
    };
  }

  if (envEnabled) {
    return {
      enabled: true,
      source: 'env_override',
      targetRepoFullName: FIXED_TARGET_REPO.fullName,
      envAllowRepoPush: true,
      updatedAt: null,
      updatedBy: 'ENV (AUTODEV_ALLOW_REPO_PUSH)',
    };
  }

  return {
    enabled: DEFAULT_REPO_PUSH_ENABLED,
    source: 'default_disabled',
    targetRepoFullName: FIXED_TARGET_REPO.fullName,
    envAllowRepoPush: false,
    updatedAt: null,
    updatedBy: null,
  };
}

export function isRepoPushEnabled(): boolean {
  return getRepoPushConfigState().enabled;
}

export function setRepoPushEnabled(
  enabled: boolean,
  updatedBy = '控制面操作员'
): RepoPushConfigState {
  const record: PersistedRepoPushFile = {
    enabled: Boolean(enabled),
    updatedAt: new Date().toISOString(),
    updatedBy,
  };
  cachedRuntimeOverride = record;
  try {
    ensureDataDir();
    fs.writeFileSync(REPO_PUSH_CONFIG_FILE, JSON.stringify(record, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[AutoDev RepoPushGuard] Failed to persist local repo-push-config-v1.json:', err);
  }
  return getRepoPushConfigState();
}

export function assertRepoPushEnabled(
  actionLabel: string,
  repoFullName?: string | null
): void {
  if (!isProtectedTargetRepo(repoFullName)) {
    return;
  }
  if (!isRepoPushEnabled()) {
    throw new Error(formatRepoPushBlockedError(actionLabel, FIXED_TARGET_REPO.fullName));
  }
}

export function resetRepoPushConfigForTest(): void {
  cachedRuntimeOverride = undefined;
  try {
    if (fs.existsSync(REPO_PUSH_CONFIG_FILE)) {
      fs.unlinkSync(REPO_PUSH_CONFIG_FILE);
    }
  } catch {
    // ignore cleanup error
  }
}
