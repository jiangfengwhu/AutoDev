import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AgySessionSnapshot,
  ArchitectOutput,
  CodingAgentOutputSnapshot,
  DraftPrResult,
  MergedReleaseResult,
  PipelineRun,
  PipelineRunStatus,
  PreviewDeployment,
  QaCriticOutput,
  QaSpecOutput,
  ReworkDispatchResult,
} from '../src/types/autodev.ts';
import {
  createLazyJsonSerializer,
  scheduleJsonFileWrite,
} from './asyncJsonStoreWriter.ts';
import { scheduleGitHubStateSync } from './githubStateStore.ts';

const DATA_DIR = path.join(process.cwd(), '.autodev-data');
const STORE_FILE = path.join(DATA_DIR, 'runs-v1.json');
const LEGACY_TMP_FILE = path.join(os.tmpdir(), 'autodev-studio-runs-v1.json');

let runsCache: PipelineRun[] | null = null;

function loadRunsFromDisk(): PipelineRun[] {
  if (runsCache !== null) {
    return runsCache;
  }
  try {
    const fileToRead = fs.existsSync(STORE_FILE)
      ? STORE_FILE
      : fs.existsSync(LEGACY_TMP_FILE)
        ? LEGACY_TMP_FILE
        : null;
    if (fileToRead) {
      const raw = fs.readFileSync(fileToRead, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        runsCache = parsed as PipelineRun[];
        if (fileToRead === LEGACY_TMP_FILE) {
          persistRuns(runsCache);
        }
        return runsCache;
      }
    }
  } catch {
    // Ignore corrupt file and start fresh
  }
  runsCache = [];
  return runsCache;
}

function persistRuns(runs: PipelineRun[], skipRemoteSync = false): void {
  runsCache = runs;
  const serialize = createLazyJsonSerializer(runs);
  scheduleJsonFileWrite(STORE_FILE, serialize);
  if (!skipRemoteSync) {
    scheduleGitHubStateSync('runs', serialize);
  }
}

export function reloadRunsFromDisk(): void {
  runsCache = null;
  loadRunsFromDisk();
}

export function listRuns(): PipelineRun[] {
  return [...loadRunsFromDisk()].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function getRunById(id: string): PipelineRun | undefined {
  return loadRunsFromDisk().find((r) => r.id === id);
}

export function saveRun(run: PipelineRun): PipelineRun {
  const existing = loadRunsFromDisk();
  const filtered = existing.filter((r) => r.id !== run.id);
  const updated = [run, ...filtered].slice(0, 50);
  persistRuns(updated);
  return run;
}

export function attachDraftPrToRun(runId: string, draftPr: DraftPrResult): PipelineRun | undefined {
  const existing = loadRunsFromDisk();
  const idx = existing.findIndex((r) => r.id === runId);
  if (idx === -1) return undefined;

  const updatedRun: PipelineRun = {
    ...existing[idx],
    status: 'pr_created',
    draftPr,
  };
  const next = [...existing];
  next[idx] = updatedRun;
  persistRuns(next);
  return updatedRun;
}

export function attachPreviewDeploymentToRun(
  runId: string,
  previewDeployment: PreviewDeployment
): PipelineRun | undefined {
  const existing = loadRunsFromDisk();
  const idx = existing.findIndex((r) => r.id === runId);
  if (idx === -1) return undefined;

  const updatedRun: PipelineRun = {
    ...existing[idx],
    previewDeployment,
  };
  const next = [...existing];
  next[idx] = updatedRun;
  persistRuns(next);
  return updatedRun;
}

export function updateRunReview(
  runId: string,
  patch: {
    checkedCriteriaIds?: string[];
    status?: PipelineRunStatus;
    approvalNote?: string;
    approvedAt?: string;
    mergedRelease?: MergedReleaseResult;
    productionDeployment?: PreviewDeployment;
    lastRework?: ReworkDispatchResult;
  }
): PipelineRun | undefined {
  const existing = loadRunsFromDisk();
  const idx = existing.findIndex((r) => r.id === runId);
  if (idx === -1) return undefined;

  const updatedRun: PipelineRun = {
    ...existing[idx],
    ...(patch.checkedCriteriaIds !== undefined
      ? { checkedCriteriaIds: patch.checkedCriteriaIds }
      : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.approvalNote !== undefined ? { approvalNote: patch.approvalNote } : {}),
    ...(patch.approvedAt !== undefined ? { approvedAt: patch.approvedAt } : {}),
    ...(patch.mergedRelease !== undefined ? { mergedRelease: patch.mergedRelease } : {}),
    ...(patch.productionDeployment !== undefined
      ? { productionDeployment: patch.productionDeployment }
      : {}),
    ...(patch.lastRework !== undefined ? { lastRework: patch.lastRework } : {}),
  };
  const next = [...existing];
  next[idx] = updatedRun;
  persistRuns(next);
  return updatedRun;
}

export function attachAgySessionToRun(
  params: { runId?: string; branchName?: string },
  session: AgySessionSnapshot
): PipelineRun | undefined {
  const existing = loadRunsFromDisk();
  const idx = existing.findIndex(
    (r) =>
      (params.runId && r.id === params.runId) ||
      (params.branchName && r.draftPr?.branchName === params.branchName)
  );
  if (idx === -1) return undefined;

  const prev = existing[idx].lastAgySession;
  if (
    prev?.actionsRunId &&
    session.actionsRunId &&
    prev.actionsRunId > session.actionsRunId
  ) {
    return existing[idx];
  }

  const nextConsecutiveReuse =
    session.exitCode !== 0
      ? 0
      : session.reused && prev && prev.branchName === session.branchName
        ? prev.consecutiveReuseCount + 1
        : 0;

  const updatedRun: PipelineRun = {
    ...existing[idx],
    lastAgySession: {
      ...session,
      consecutiveReuseCount: nextConsecutiveReuse,
    },
  };
  const next = [...existing];
  next[idx] = updatedRun;
  persistRuns(next);
  return updatedRun;
}

export function updateRunPlan(
  runId: string,
  patch: {
    prdTitle?: string;
    prdContent?: string;
    techStackHint?: string;
    architect?: ArchitectOutput;
    qaSpec?: QaSpecOutput;
    qaCritic?: QaCriticOutput;
  }
): PipelineRun | undefined {
  const existing = loadRunsFromDisk();
  const idx = existing.findIndex((r) => r.id === runId);
  if (idx === -1) return undefined;

  const updatedRun: PipelineRun = {
    ...existing[idx],
    ...(patch.prdTitle !== undefined ? { prdTitle: patch.prdTitle } : {}),
    ...(patch.prdContent !== undefined ? { prdContent: patch.prdContent } : {}),
    ...(patch.techStackHint !== undefined ? { techStackHint: patch.techStackHint } : {}),
    ...(patch.architect !== undefined ? { architect: patch.architect } : {}),
    ...(patch.qaSpec !== undefined ? { qaSpec: patch.qaSpec } : {}),
    ...(patch.qaCritic !== undefined ? { qaCritic: patch.qaCritic } : {}),
    planUpdatedAt: new Date().toISOString(),
  };
  const next = [...existing];
  next[idx] = updatedRun;
  persistRuns(next);
  return updatedRun;
}

export function attachCodingOutputToRun(
  params: { runId?: string; branchName?: string },
  output: CodingAgentOutputSnapshot
): PipelineRun | undefined {
  const existing = loadRunsFromDisk();
  const idx = existing.findIndex(
    (r) =>
      (params.runId && r.id === params.runId) ||
      (params.branchName && r.draftPr?.branchName === params.branchName)
  );
  if (idx === -1) return undefined;

  const prev = existing[idx].latestCodingOutput;
  if (
    prev?.actionsRunId &&
    output.actionsRunId &&
    prev.actionsRunId > output.actionsRunId
  ) {
    return existing[idx];
  }

  const updatedRun: PipelineRun = {
    ...existing[idx],
    latestCodingOutput: output,
  };
  const next = [...existing];
  next[idx] = updatedRun;
  persistRuns(next);
  return updatedRun;
}

export interface RunSyncUpdateInput {
  params: { runId?: string; branchName?: string };
  agySession?: AgySessionSnapshot;
  codingOutput?: CodingAgentOutputSnapshot;
}

export function applyRunSyncUpdatesBatch(updates: RunSyncUpdateInput[]): number {
  if (updates.length === 0) return 0;
  const existing = loadRunsFromDisk();
  const next = [...existing];
  let updatedCount = 0;

  for (const update of updates) {
    const idx = next.findIndex(
      (r) =>
        (update.params.runId && r.id === update.params.runId) ||
        (update.params.branchName && r.draftPr?.branchName === update.params.branchName)
    );
    if (idx === -1) continue;

    let currentRun = next[idx];
    let runChanged = false;

    if (update.agySession) {
      const session = update.agySession;
      const prev = currentRun.lastAgySession;
      if (
        !(
          prev?.actionsRunId &&
          session.actionsRunId &&
          prev.actionsRunId > session.actionsRunId
        )
      ) {
        const nextConsecutiveReuse =
          session.exitCode !== 0
            ? 0
            : session.reused && prev && prev.branchName === session.branchName
              ? prev.consecutiveReuseCount + 1
              : 0;
        currentRun = {
          ...currentRun,
          lastAgySession: {
            ...session,
            consecutiveReuseCount: nextConsecutiveReuse,
          },
        };
        runChanged = true;
      }
    }

    if (update.codingOutput) {
      const output = update.codingOutput;
      const prev = currentRun.latestCodingOutput;
      if (
        !(
          prev?.actionsRunId &&
          output.actionsRunId &&
          prev.actionsRunId > output.actionsRunId
        )
      ) {
        currentRun = {
          ...currentRun,
          latestCodingOutput: output,
        };
        runChanged = true;
      }
    }

    if (runChanged) {
      next[idx] = currentRun;
      updatedCount += 1;
    }
  }

  if (updatedCount > 0) {
    persistRuns(next);
  }
  return updatedCount;
}

export function deleteRunById(runId: string): boolean {
  const existing = loadRunsFromDisk();
  const next = existing.filter((r) => r.id !== runId);
  if (next.length === existing.length) return false;
  persistRuns(next);
  return true;
}

export function clearAllRuns(): number {
  const prevCount = loadRunsFromDisk().length;
  persistRuns([]);
  return prevCount;
}



