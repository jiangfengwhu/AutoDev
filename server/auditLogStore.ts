import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  AUDIT_ACTION_LABELS,
  type AuditActionType,
  type AuditLogCategory,
  type AuditLogEntry,
} from '../src/lib/requirementsBoard.ts';
import {
  createLazyJsonSerializer,
  scheduleJsonFileWrite,
} from './asyncJsonStoreWriter.ts';
import { scheduleGitHubStateSync } from './githubStateStore.ts';

const DATA_DIR = path.join(process.cwd(), '.autodev-data');
const AUDIT_LOG_FILE = path.join(DATA_DIR, 'audit-logs-v1.json');

let logsCache: AuditLogEntry[] | null = null;

function loadLogs(): AuditLogEntry[] {
  if (logsCache) return logsCache;
  try {
    if (fs.existsSync(AUDIT_LOG_FILE)) {
      const raw = fs.readFileSync(AUDIT_LOG_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        logsCache = parsed as AuditLogEntry[];
        return logsCache;
      }
    }
  } catch {
    // ignore corrupt cache
  }
  logsCache = [];
  return logsCache;
}

function persistLogs(next: AuditLogEntry[], skipRemoteSync = false): void {
  logsCache = next;
  const serialize = createLazyJsonSerializer(next);
  scheduleJsonFileWrite(AUDIT_LOG_FILE, serialize);
  if (!skipRemoteSync) {
    scheduleGitHubStateSync('auditLogs', serialize);
  }
}

export function reloadAuditLogsFromDisk(): void {
  logsCache = null;
  loadLogs();
}

export function listAuditLogs(): AuditLogEntry[] {
  return [...loadLogs()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}

export interface AppendAuditLogInput {
  category: AuditLogCategory;
  action: AuditActionType;
  label?: string;
  actor?: string;
  repoFullName: string;
  runId?: string;
  jobId?: string;
  prdTitle?: string;
  branch?: string;
  prNumber?: number;
  status?: 'success' | 'failed';
  detail: string;
}

function buildAuditLogEntry(input: AppendAuditLogInput): AuditLogEntry {
  return {
    id: `aud-${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    category: input.category,
    action: input.action,
    label: input.label || AUDIT_ACTION_LABELS[input.action],
    actor: input.actor || '控制面操作员',
    repoFullName: input.repoFullName,
    runId: input.runId,
    jobId: input.jobId,
    prdTitle: input.prdTitle,
    branch: input.branch,
    prNumber: input.prNumber,
    status: input.status || 'success',
    detail: input.detail.slice(0, 600),
  };
}

export function appendAuditLog(input: AppendAuditLogInput): AuditLogEntry {
  const current = loadLogs();
  const entry = buildAuditLogEntry(input);
  const next = [entry, ...current].slice(0, 300);
  persistLogs(next);
  return entry;
}

export function appendAuditLogsBatch(inputs: AppendAuditLogInput[]): AuditLogEntry[] {
  if (inputs.length === 0) return [];
  const current = loadLogs();
  const created = inputs.map((input) => buildAuditLogEntry(input));
  const next = [...created.slice().reverse(), ...current].slice(0, 300);
  persistLogs(next);
  return created;
}

export function clearAllAuditLogs(): number {
  const prevCount = loadLogs().length;
  persistLogs([]);
  return prevCount;
}
