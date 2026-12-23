import fs from 'fs';
import path from 'path';

export type JsonPayloadSerializer = () => string;

interface FileWriteStats {
  scheduledCalls: number;
  diskWritesCompleted: number;
  coalescedWrites: number;
}

export interface AsyncJsonWriterStats {
  scheduledCalls: number;
  diskWritesCompleted: number;
  coalescedWrites: number;
  byFile: Record<string, FileWriteStats>;
}

interface FileWriteState {
  pendingSerializer: JsonPayloadSerializer | null;
  scheduledTimer: ReturnType<typeof setImmediate> | null;
  inFlight: Promise<void> | null;
  generation: number;
}

const fileStates = new Map<string, FileWriteState>();
const statsByFile = new Map<string, FileWriteStats>();
let tmpFileCounter = 0;

function getOrCreateFileStats(filePath: string): FileWriteStats {
  let stats = statsByFile.get(filePath);
  if (!stats) {
    stats = {
      scheduledCalls: 0,
      diskWritesCompleted: 0,
      coalescedWrites: 0,
    };
    statsByFile.set(filePath, stats);
  }
  return stats;
}

/**
 * Wraps a snapshot object in a memoized lazy JSON serializer so the same snapshot
 * is stringified at most once even when shared between local disk persistence and
 * debounced GitHub state synchronization.
 */
export function createLazyJsonSerializer(data: unknown): JsonPayloadSerializer {
  let cached: string | null = null;
  return () => {
    if (cached === null) {
      cached = JSON.stringify(data, null, 2);
    }
    return cached;
  };
}

function toSerializer(dataOrSerializer: unknown | string | JsonPayloadSerializer): JsonPayloadSerializer {
  if (typeof dataOrSerializer === 'function') {
    return dataOrSerializer as JsonPayloadSerializer;
  }
  if (typeof dataOrSerializer === 'string') {
    return () => dataOrSerializer;
  }
  return createLazyJsonSerializer(dataOrSerializer);
}

async function writeFileAtomically(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  tmpFileCounter = (tmpFileCounter + 1) % 1_000_000_000;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${tmpFileCounter}.tmp`;
  try {
    await fs.promises.writeFile(tmpPath, content, 'utf-8');
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

function pumpFileWrites(filePath: string, state: FileWriteState): Promise<void> {
  if (state.inFlight) {
    return state.inFlight;
  }

  const run = (async () => {
    while (state.pendingSerializer !== null) {
      const serializer = state.pendingSerializer;
      state.pendingSerializer = null;
      const gen = state.generation;

      let serialized: string;
      try {
        serialized = serializer();
      } catch {
        continue;
      }

      if (state.generation !== gen) {
        break;
      }

      try {
        await writeFileAtomically(filePath, serialized);
        getOrCreateFileStats(filePath).diskWritesCompleted += 1;
      } catch {
        // Non-fatal on read-only filesystem or transient local disk errors
      }
    }
  })().finally(() => {
    state.inFlight = null;
    if (state.pendingSerializer === null && state.scheduledTimer === null) {
      fileStates.delete(filePath);
    }
  });

  state.inFlight = run;
  return run;
}

/**
 * Schedules a coalesced, ordered, atomic asynchronous JSON write for `filePath`.
 * Rapid mutations to the same path overwrite the pending serializer so only the
 * latest dirty snapshot is serialized and written.
 */
export function scheduleJsonFileWrite(
  filePath: string,
  dataOrSerializer: unknown | string | JsonPayloadSerializer
): void {
  const resolvedPath = path.resolve(filePath);
  const stats = getOrCreateFileStats(resolvedPath);
  stats.scheduledCalls += 1;

  let state = fileStates.get(resolvedPath);
  if (!state) {
    state = {
      pendingSerializer: null,
      scheduledTimer: null,
      inFlight: null,
      generation: 0,
    };
    fileStates.set(resolvedPath, state);
  }

  if (state.pendingSerializer !== null) {
    stats.coalescedWrites += 1;
  }
  state.pendingSerializer = toSerializer(dataOrSerializer);

  if (!state.inFlight && !state.scheduledTimer) {
    state.scheduledTimer = setImmediate(() => {
      if (state) {
        state.scheduledTimer = null;
        if (state.pendingSerializer !== null) {
          void pumpFileWrites(resolvedPath, state);
        } else if (!state.inFlight) {
          fileStates.delete(resolvedPath);
        }
      }
    });
  }
}

/**
 * Drains any queued and in-flight writes for a single file path.
 */
export async function flushLocalStore(filePath: string): Promise<void> {
  const resolvedPath = path.resolve(filePath);
  while (true) {
    const state = fileStates.get(resolvedPath);
    if (!state) return;

    if (state.scheduledTimer) {
      clearImmediate(state.scheduledTimer);
      state.scheduledTimer = null;
    }

    if (state.inFlight) {
      await state.inFlight;
      continue;
    }

    if (state.pendingSerializer !== null) {
      await pumpFileWrites(resolvedPath, state);
      continue;
    }

    fileStates.delete(resolvedPath);
    return;
  }
}

/**
 * Drains all pending and in-flight local store writes across all file paths.
 */
export async function flushAllLocalStores(): Promise<void> {
  while (fileStates.size > 0) {
    const paths = Array.from(fileStates.keys());
    await Promise.all(paths.map((filePath) => flushLocalStore(filePath)));
  }
}

/**
 * Cancels any queued (not yet started) local writes and waits for any currently
 * in-flight disk writes to settle so external reloads (such as GitHub hydration)
 * are never overwritten by stale local snapshots.
 */
export async function cancelPendingLocalWrites(filePaths?: string[]): Promise<void> {
  const targets = filePaths
    ? filePaths.map((p) => path.resolve(p))
    : Array.from(fileStates.keys());

  const inFlightPromises: Promise<void>[] = [];

  for (const resolvedPath of targets) {
    const state = fileStates.get(resolvedPath);
    if (!state) continue;

    if (state.scheduledTimer) {
      clearImmediate(state.scheduledTimer);
      state.scheduledTimer = null;
    }
    state.pendingSerializer = null;
    state.generation += 1;

    if (state.inFlight) {
      inFlightPromises.push(state.inFlight);
    } else {
      fileStates.delete(resolvedPath);
    }
  }

  if (inFlightPromises.length > 0) {
    await Promise.allSettled(inFlightPromises);
  }
}

export function getAsyncJsonWriterStats(): AsyncJsonWriterStats {
  let scheduledCalls = 0;
  let diskWritesCompleted = 0;
  let coalescedWrites = 0;
  const byFile: Record<string, FileWriteStats> = {};

  for (const [filePath, stats] of statsByFile.entries()) {
    scheduledCalls += stats.scheduledCalls;
    diskWritesCompleted += stats.diskWritesCompleted;
    coalescedWrites += stats.coalescedWrites;
    byFile[filePath] = { ...stats };
  }

  return {
    scheduledCalls,
    diskWritesCompleted,
    coalescedWrites,
    byFile,
  };
}

export function resetAsyncJsonWriterStats(): void {
  statsByFile.clear();
}
