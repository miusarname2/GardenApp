import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Subscription } from 'react-native-ble-plx';

import { bleManager } from '@/constants/ble';
import {
  DEFAULT_SMARTIRR_CONFIG,
  SMARTIRR_CSV_COLUMNS,
  SMARTIRR_RX_CHARACTERISTIC_UUID,
  SMARTIRR_SERVICE_UUID,
  SMARTIRR_TX_CHARACTERISTIC_UUID,
  SmartIrrConfig,
  SmartIrrCsvRange,
  SmartIrrLiveSample,
  SmartIrrMode,
  SmartIrrRecord,
  SmartIrrTelemetry,
} from '@/constants/smartirr';
import { useSensorContext } from '@/contexts/sensor-context';
import { getDb } from '@/db';
import { useTranslation } from '@/i18n';
import {
  buildSmartIrrCsv,
  exportSmartIrrCsvFile,
  filterRecordsByRange,
  formatSmartIrrLocalDateTime,
  resolveRecordTimestamps,
} from '@/services/smartirr-csv';

const MAX_LIVE_SAMPLES = 40;
const SYNC_TIMEOUT_MS = 15000;

export interface SmartIrrSyncState {
  active: boolean;
  received: number;
  expected: number;
  progress: number;
  lastSyncAt: string | null;
  statusMessage: string | null;
  errorMessage: string | null;
}

export interface SmartIrrDataSummary {
  count: number;
  lastSeq: number | null;
  fromText: string;
  toText: string;
  lastSyncAt: string | null;
}

interface ActionResult {
  ok: boolean;
  message: string;
}

interface SmartIrrContextValue {
  telemetry: SmartIrrTelemetry;
  config: SmartIrrConfig;
  liveSamples: SmartIrrLiveSample[];
  records: SmartIrrRecord[];
  dataSummary: SmartIrrDataSummary;
  syncState: SmartIrrSyncState;
  hasControllerProtocol: boolean;
  isInitialLoading: boolean;
  isBusy: boolean;
  isWatering: boolean;
  wateringRemainingSec: number;
  lastIrrigationText: string | null;
  lastActionFeedback: ActionResult | null;
  controllerError: string | null;
  setMode: (mode: SmartIrrMode) => Promise<ActionResult>;
  startManualWatering: (seconds: number) => Promise<ActionResult>;
  stopWatering: () => Promise<ActionResult>;
  readConfig: () => Promise<ActionResult>;
  saveConfig: (nextConfig: SmartIrrConfig) => Promise<ActionResult>;
  syncRecords: () => Promise<ActionResult>;
  exportCsv: (range: SmartIrrCsvRange) => Promise<ActionResult & { count?: number }>;
  clearLocalRecords: () => Promise<ActionResult>;
  refreshLocalData: () => void;
}

const SmartIrrContext = createContext<SmartIrrContextValue | null>(null);

function parseKv(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  text.replace(/(\w+)=(\S+)/g, (_, key: string, val: string) => {
    result[key] = val;
    return '';
  });
  return result;
}

function toNumericOrNull(value: string | undefined): number | null {
  if (value == null || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeMode(raw?: string): SmartIrrMode {
  if (raw === 'MANUAL' || raw === 'AUTO' || raw === 'GERMINACION') return raw;
  if (raw === 'GERM') return 'GERMINACION';
  return 'GERMINACION';
}

function readLocalRecordsFromDb(): SmartIrrRecord[] {
  try {
    const db = getDb();
    return db.getAllSync<SmartIrrRecord>('SELECT * FROM smartirr_records ORDER BY seq ASC');
  } catch (err) {
    console.warn('[SmartIrr] Failed to read smartirr_records:', err);
    return [];
  }
}

function readMetaFromDb(key: string): string | null {
  try {
    const db = getDb();
    const row = db.getFirstSync<{ value: string }>(
      'SELECT value FROM smartirr_meta WHERE key = ?',
      [key],
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

function writeMetaToDb(key: string, value: string): void {
  try {
    const db = getDb();
    db.runSync('INSERT OR REPLACE INTO smartirr_meta (key, value) VALUES (?, ?)', [key, value]);
  } catch (err) {
    console.warn('[SmartIrr] Failed to save meta:', err);
  }
}

function upsertRecordsToDb(batch: SmartIrrRecord[]): void {
  if (batch.length === 0) return;
  try {
    const db = getDb();
    const cols = SMARTIRR_CSV_COLUMNS;
    const placeholders = cols.map(() => '?').join(',');
    const stmt = db.prepareSync(
      `INSERT OR REPLACE INTO smartirr_records (${cols.join(',')}) VALUES (${placeholders})`,
    );
    try {
      for (const rec of batch) {
        stmt.executeSync(cols.map((col) => rec[col] ?? null));
      }
    } finally {
      stmt.finalizeSync();
    }
  } catch (err) {
    console.warn('[SmartIrr] Failed to upsert records:', err);
  }
}

function readFallbackMetricsHistory(): SmartIrrRecord[] {
  try {
    const db = getDb();
    const rows = db.getAllSync<{
      id: number;
      hydration: number | null;
      temperature: number | null;
      battery_panel: number | null;
      created_at: string;
    }>('SELECT id, hydration, temperature, battery_panel, created_at FROM metrics ORDER BY created_at ASC');

    return rows.map((row, idx) => {
      const epoch = Math.floor(new Date(row.created_at).getTime() / 1000);
      return {
        seq: idx + 1,
        epoch: Number.isFinite(epoch) ? epoch : null,
        hora_estado: 2,
        arranque: 1,
        uptime_s: idx * 300,
        tipo: 1,
        modo: 1,
        hum: row.hydration ?? null,
        t_suelo: row.temperature ?? null,
        v_banco: row.battery_panel != null ? Number((12.4 + (row.battery_panel / 100) * 1.6).toFixed(2)) : null,
      };
    });
  } catch {
    return [];
  }
}

function readLatestWateringHistoryText(): string | null {
  try {
    const db = getDb();
    const row = db.getFirstSync<{ created_at: string }>(
      "SELECT created_at FROM history WHERE LOWER(action) LIKE '%water%' OR LOWER(action) LIKE '%riego%' ORDER BY created_at DESC LIMIT 1",
    );
    if (!row?.created_at) return null;
    const date = new Date(row.created_at);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString([], {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return null;
  }
}

function readInitialLiveSamplesFromMetrics(): SmartIrrLiveSample[] {
  try {
    const db = getDb();
    const rows = db.getAllSync<{
      hydration: number | null;
      temperature: number | null;
      battery_panel: number | null;
      created_at: string;
    }>(
      'SELECT hydration, temperature, battery_panel, created_at FROM metrics ORDER BY created_at DESC LIMIT 20',
    );
    return rows
      .reverse()
      .map((row) => ({
        at: new Date(row.created_at).getTime() || Date.now(),
        humidity: row.hydration ?? null,
        soilTemp: row.temperature ?? null,
        voltage:
          row.battery_panel != null
            ? Number((12.4 + (row.battery_panel / 100) * 1.6).toFixed(2))
            : null,
      }));
  } catch {
    return [];
  }
}

export function SmartIrrProvider({ children }: { children: React.ReactNode }) {
  const { t, strings } = useTranslation();
  const { metrics, connectionStatus, isMockData, activeSensorId } = useSensorContext();

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [hasControllerProtocol, setHasControllerProtocol] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isWatering, setIsWatering] = useState(false);
  const [wateringRemainingSec, setWateringRemainingSec] = useState(0);
  const [controllerError, setControllerError] = useState<string | null>(null);
  const [lastActionFeedback, setLastActionFeedback] = useState<ActionResult | null>(null);

  const [telemetry, setTelemetry] = useState<SmartIrrTelemetry>({});
  const [config, setConfig] = useState<SmartIrrConfig>(() => {
    const savedCfg = readMetaFromDb('smartirr_config');
    if (savedCfg) {
      try {
        return { ...DEFAULT_SMARTIRR_CONFIG, ...JSON.parse(savedCfg) };
      } catch {
        return DEFAULT_SMARTIRR_CONFIG;
      }
    }
    return DEFAULT_SMARTIRR_CONFIG;
  });

  const [records, setRecords] = useState<SmartIrrRecord[]>([]);
  const [liveSamples, setLiveSamples] = useState<SmartIrrLiveSample[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(() =>
    readMetaFromDb('smartirr_last_sync_at'),
  );
  const [syncState, setSyncState] = useState<SmartIrrSyncState>({
    active: false,
    received: 0,
    expected: 0,
    progress: 0,
    lastSyncAt: readMetaFromDb('smartirr_last_sync_at'),
    statusMessage: null,
    errorMessage: null,
  });

  const txBufferRef = useRef('');
  const csvColsRef = useRef<string[]>([...SMARTIRR_CSV_COLUMNS]);
  const syncRuntimeRef = useRef<{
    active: boolean;
    expected: number;
    received: number;
    batch: SmartIrrRecord[];
    timeout: ReturnType<typeof setTimeout> | null;
    resolve: ((result: ActionResult) => void) | null;
  }>({
    active: false,
    expected: 0,
    received: 0,
    batch: [],
    timeout: null,
    resolve: null,
  });

  const sendQueueRef = useRef<Promise<void>>(Promise.resolve());
  const rxAvailableRef = useRef(false);
  const activeSensorIdRef = useRef<string | null>(activeSensorId);
  const wateringTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stringsRef = useRef(strings);
  const tRef = useRef(t);

  useEffect(() => {
    activeSensorIdRef.current = activeSensorId;
  }, [activeSensorId]);

  useEffect(() => {
    stringsRef.current = strings;
    tRef.current = t;
  }, [strings, t]);

  const refreshLocalData = useCallback(() => {
    const stored = readLocalRecordsFromDb();
    setRecords(stored);
    const savedLastSync = readMetaFromDb('smartirr_last_sync_at');
    setLastSyncAt(savedLastSync);
  }, []);

  // Load local SQLite state asynchronously on mount without synchronous setState warnings
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      const stored = readLocalRecordsFromDb();
      setRecords(stored);
      setLiveSamples(readInitialLiveSamplesFromMetrics());
      setIsInitialLoading(false);
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  // Feed live sparkline from existing SensorContext metrics whenever active sensor emits
  useEffect(() => {
    if (!metrics) return;
    const timer = setTimeout(() => {
      setLiveSamples((prev) => {
        const nextSample: SmartIrrLiveSample = {
          at: Date.now(),
          humidity: metrics.humidity ?? metrics.hydration ?? null,
          soilTemp: metrics.temp ?? null,
          voltage: Number((12.4 + (metrics.batPanel / 100) * 1.6).toFixed(2)),
        };
        const updated = [...prev, nextSample];
        return updated.slice(-MAX_LIVE_SAMPLES);
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [metrics]);

  const finishSync = useCallback(
    (ok: boolean, message: string) => {
      const runtime = syncRuntimeRef.current;
      if (runtime.timeout) {
        clearTimeout(runtime.timeout);
        runtime.timeout = null;
      }
      if (runtime.batch.length > 0) {
        upsertRecordsToDb(runtime.batch);
        runtime.batch = [];
      }
      runtime.active = false;

      const updatedRecords = readLocalRecordsFromDb();
      setRecords(updatedRecords);

      let syncedTimestamp = readMetaFromDb('smartirr_last_sync_at');
      if (ok) {
        if (updatedRecords.length > 0) {
          writeMetaToDb('smartirr_last_seq', String(updatedRecords[updatedRecords.length - 1].seq));
        }
        syncedTimestamp = new Date().toISOString();
        writeMetaToDb('smartirr_last_sync_at', syncedTimestamp);
        setLastSyncAt(syncedTimestamp);
      }

      setSyncState({
        active: false,
        received: runtime.received,
        expected: runtime.expected,
        progress: ok ? 1 : 0,
        lastSyncAt: syncedTimestamp,
        statusMessage: ok ? message : null,
        errorMessage: ok ? null : message,
      });

      const resolve = runtime.resolve;
      runtime.resolve = null;
      resolve?.({ ok, message });
    },
    [],
  );

  const applyCfgKv = useCallback((kv: Record<string, string>) => {
    setConfig((prev) => {
      const next: SmartIrrConfig = {
        modo: kv.modo ? normalizeMode(kv.modo) : prev.modo,
        h1: kv.h1 != null ? (kv.h1 === 'no' ? '' : kv.h1) : prev.h1,
        h2: kv.h2 != null ? (kv.h2 === 'no' ? '' : kv.h2) : prev.h2,
        h3: kv.h3 != null ? (kv.h3 === 'no' ? '' : kv.h3) : prev.h3,
        h4: kv.h4 != null ? (kv.h4 === 'no' ? '' : kv.h4) : prev.h4,
        dg: toNumericOrNull(kv.dg) ?? prev.dg,
        hon: toNumericOrNull(kv.hon) ?? prev.hon,
        hoff: toNumericOrNull(kv.hoff) ?? prev.hoff,
        da: toNumericOrNull(kv.da) ?? prev.da,
        rem: toNumericOrNull(kv.rem) ?? prev.rem,
        max: toNumericOrNull(kv.max) ?? prev.max,
        vi: kv.vi != null && kv.vi !== 'no' ? kv.vi : prev.vi,
        vf: kv.vf != null && kv.vf !== 'no' ? kv.vf : prev.vf,
        zona: toNumericOrNull(kv.zona) ?? prev.zona,
      };
      writeMetaToDb('smartirr_config', JSON.stringify(next));
      return next;
    });
  }, []);

  const handleSmartIrrLine = useCallback(
    (line: string) => {
      if (line.startsWith('{')) {
        try {
          const parsed = JSON.parse(line) as SmartIrrTelemetry;
          setTelemetry((prev) => ({ ...prev, ...parsed }));
          if (parsed.modo) {
            const normalized = normalizeMode(parsed.modo);
            setConfig((prev) => (prev.modo === normalized ? prev : { ...prev, modo: normalized }));
          }
          if (typeof parsed.d === 'number') {
            setIsWatering(parsed.d > 0);
          }
          setLiveSamples((prev) => {
            const next: SmartIrrLiveSample = {
              at: Date.now(),
              humidity: parsed.h ?? null,
              soilTemp: parsed.ts ?? null,
              voltage: parsed.v ?? null,
            };
            return [...prev, next].slice(-MAX_LIVE_SAMPLES);
          });
        } catch {
          // Ignore partial JSON frame
        }
        return;
      }

      if (line.startsWith('R,')) {
        const parts = line.split(',');
        parts.shift();
        const cols = csvColsRef.current;
        const record: Partial<Record<string, number | null>> = {};
        cols.forEach((col, index) => {
          record[col] = toNumericOrNull(parts[index]);
        });
        if (record.seq == null) return;
        const typedRecord = record as SmartIrrRecord;
        const runtime = syncRuntimeRef.current;
        if (!runtime.active) return;
        runtime.batch.push(typedRecord);
        runtime.received += 1;
        if (runtime.batch.length >= 100) {
          const chunk = runtime.batch;
          runtime.batch = [];
          upsertRecordsToDb(chunk);
        }
        const progress =
          runtime.expected > 0 ? Math.min(1, runtime.received / runtime.expected) : 0;
        if (runtime.received % 25 === 0 || runtime.received === runtime.expected) {
          setSyncState((prev) => ({
            ...prev,
            received: runtime.received,
            progress,
            statusMessage:
              runtime.expected > 0
                ? tRef.current('monitoring.data.syncProgress', {
                    received: runtime.received,
                    expected: runtime.expected,
                  })
                : prev.statusMessage,
          }));
        }
        return;
      }

      if (!line.startsWith('#')) return;
      const body = line.slice(1);

      if (body.startsWith('CAB ')) {
        csvColsRef.current = body.slice(4).split(',');
        return;
      }
      if (body.startsWith('CFG ')) {
        applyCfgKv(parseKv(body));
        return;
      }
      if (body.startsWith('MODO ')) {
        const nextMode = normalizeMode(body.slice(5).trim());
        setTelemetry((prev) => ({ ...prev, modo: nextMode }));
        setConfig((prev) => {
          const next = { ...prev, modo: nextMode };
          writeMetaToDb('smartirr_config', JSON.stringify(next));
          return next;
        });
        return;
      }
      if (body.startsWith('SYNC ')) {
        const kv = parseKv(body);
        const runtime = syncRuntimeRef.current;
        if (runtime.timeout) {
          clearTimeout(runtime.timeout);
          runtime.timeout = null;
        }
        const desde = Math.max(Number(kv.desde) || 0, Number(kv.primero) || 0);
        const ultimo = Number(kv.ultimo) || 0;
        const expected = Math.max(0, ultimo - desde + 1);
        runtime.expected = expected;
        setSyncState((prev) => ({
          ...prev,
          expected,
          statusMessage:
            expected > 0
              ? tRef.current('monitoring.data.syncProgress', { received: 0, expected })
              : stringsRef.current.monitoring.data.syncNoNew,
        }));
        runtime.timeout = setTimeout(() => {
          if (syncRuntimeRef.current.active) {
            finishSync(false, stringsRef.current.monitoring.data.syncTimeout);
          }
        }, SYNC_TIMEOUT_MS);
        return;
      }
      if (body.startsWith('FIN ')) {
        const runtime = syncRuntimeRef.current;
        const totalAfter = readLocalRecordsFromDb().length + runtime.batch.length;
        const msg =
          runtime.received > 0
            ? tRef.current('monitoring.data.syncSuccess', {
                added: runtime.received,
                total: totalAfter,
              })
            : stringsRef.current.monitoring.data.syncNoNew;
        finishSync(true, msg);
        return;
      }
      if (body.startsWith('RIEGO ')) {
        if (body.includes('terminado') || body.includes('detenido')) {
          setIsWatering(false);
          setWateringRemainingSec(0);
        }
        return;
      }
      if (body.startsWith('ERROR')) {
        setControllerError(body);
      }
    },
    [applyCfgKv, finishSync],
  );

  // Attach to SmartIrr GATT service (6e400001-...) when a BLE controller is connected
  useEffect(() => {
    if (isMockData || connectionStatus !== 'connected' || !activeSensorId) {
      rxAvailableRef.current = false;
      const tmr = setTimeout(() => {
        setHasControllerProtocol(false);
      }, 0);
      return () => clearTimeout(tmr);
    }

    let cancelled = false;
    let subscription: Subscription | null = null;

    (async () => {
      try {
        const devices = await bleManager.devices([activeSensorId]);
        const device = devices[0];
        if (!device || cancelled) return;

        const services = await device.services();
        const hasSmartIrr = services.some(
          (svc) => svc.uuid.toUpperCase() === SMARTIRR_SERVICE_UUID.toUpperCase(),
        );
        if (!hasSmartIrr || cancelled) {
          rxAvailableRef.current = false;
          setHasControllerProtocol(false);
          return;
        }

        const chars = await device.characteristicsForService(SMARTIRR_SERVICE_UUID);
        const hasRx = chars.some(
          (c) => c.uuid.toUpperCase() === SMARTIRR_RX_CHARACTERISTIC_UUID.toUpperCase(),
        );
        rxAvailableRef.current = hasRx;
        setHasControllerProtocol(true);
        txBufferRef.current = '';

        subscription = device.monitorCharacteristicForService(
          SMARTIRR_SERVICE_UUID,
          SMARTIRR_TX_CHARACTERISTIC_UUID,
          (err, char) => {
            if (err || !char?.value || cancelled) return;
            try {
              const decoded = globalThis.atob(char.value);
              txBufferRef.current += decoded;
              let idx = txBufferRef.current.indexOf('\n');
              while (idx >= 0) {
                const line = txBufferRef.current.slice(0, idx).trim();
                txBufferRef.current = txBufferRef.current.slice(idx + 1);
                if (line) handleSmartIrrLine(line);
                idx = txBufferRef.current.indexOf('\n');
              }
              if (txBufferRef.current.length > 4096) {
                txBufferRef.current = '';
              }
            } catch {
              // Ignore malformed chunk
            }
          },
        );

        if (hasRx) {
          const epochCmd = `HORA ${Math.floor(Date.now() / 1000)}`;
          await device.writeCharacteristicWithResponseForService(
            SMARTIRR_SERVICE_UUID,
            SMARTIRR_RX_CHARACTERISTIC_UUID,
            globalThis.btoa(epochCmd),
          );
          await device.writeCharacteristicWithResponseForService(
            SMARTIRR_SERVICE_UUID,
            SMARTIRR_RX_CHARACTERISTIC_UUID,
            globalThis.btoa('CFG'),
          );
        }
      } catch (err) {
        console.warn('[SmartIrr] GATT attach skipped/failed:', err);
        if (!cancelled) {
          rxAvailableRef.current = false;
          setHasControllerProtocol(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      rxAvailableRef.current = false;
      subscription?.remove();
    };
  }, [activeSensorId, connectionStatus, handleSmartIrrLine, isMockData]);

  useEffect(() => {
    return () => {
      if (wateringTimerRef.current) clearInterval(wateringTimerRef.current);
      if (syncRuntimeRef.current.timeout) clearTimeout(syncRuntimeRef.current.timeout);
    };
  }, []);

  const sendCommand = useCallback(
    async (cmd: string): Promise<void> => {
      if (isMockData) return;

      const deviceId = activeSensorIdRef.current;
      if (connectionStatus !== 'connected' || !deviceId || !rxAvailableRef.current) {
        throw new Error(stringsRef.current.monitoring.irrigation.errors.notConnected);
      }

      const encoded = globalThis.btoa(cmd);
      const next = sendQueueRef.current.then(async () => {
        await bleManager.writeCharacteristicWithResponseForDevice(
          deviceId,
          SMARTIRR_SERVICE_UUID,
          SMARTIRR_RX_CHARACTERISTIC_UUID,
          encoded,
        );
      });
      sendQueueRef.current = next.catch(() => undefined);
      await next;
    },
    [connectionStatus, isMockData],
  );

  const startCountdown = useCallback((seconds: number) => {
    if (wateringTimerRef.current) clearInterval(wateringTimerRef.current);
    setIsWatering(true);
    setWateringRemainingSec(seconds);
    wateringTimerRef.current = setInterval(() => {
      setWateringRemainingSec((prev) => {
        if (prev <= 1) {
          if (wateringTimerRef.current) {
            clearInterval(wateringTimerRef.current);
            wateringTimerRef.current = null;
          }
          setIsWatering(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  const stopCountdown = useCallback(() => {
    if (wateringTimerRef.current) {
      clearInterval(wateringTimerRef.current);
      wateringTimerRef.current = null;
    }
    setIsWatering(false);
    setWateringRemainingSec(0);
  }, []);

  const setMode = useCallback(
    async (mode: SmartIrrMode): Promise<ActionResult> => {
      if (!isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol)) {
        const res = { ok: false, message: strings.monitoring.irrigation.errors.notConnected };
        setLastActionFeedback(res);
        return res;
      }

      setIsBusy(true);
      setControllerError(null);
      try {
        const bleArg = mode === 'GERMINACION' ? 'GERM' : mode;
        await sendCommand(`MODO ${bleArg}`);

        setConfig((prev) => {
          const next = { ...prev, modo: mode };
          writeMetaToDb('smartirr_config', JSON.stringify(next));
          return next;
        });
        setTelemetry((prev) => ({ ...prev, modo: mode }));

        const modeLabel = strings.monitoring.status.modes[mode];
        const res = {
          ok: true,
          message: t('monitoring.irrigation.modeChangedSuccess', { mode: modeLabel }),
        };
        setLastActionFeedback(res);
        return res;
      } catch (err: any) {
        const message = err?.message || strings.monitoring.irrigation.errors.commandFailed;
        setControllerError(message);
        const res = { ok: false, message };
        setLastActionFeedback(res);
        return res;
      } finally {
        setIsBusy(false);
      }
    },
    [connectionStatus, hasControllerProtocol, isMockData, sendCommand, strings, t],
  );

  const startManualWatering = useCallback(
    async (seconds: number): Promise<ActionResult> => {
      if (!isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol)) {
        const res = { ok: false, message: strings.monitoring.irrigation.errors.notConnected };
        setLastActionFeedback(res);
        return res;
      }

      setIsBusy(true);
      setControllerError(null);
      try {
        await sendCommand(`REGAR ${seconds}`);
        startCountdown(seconds);
        setTelemetry((prev) => ({ ...prev, rh: (prev.rh ?? 0) + seconds }));
        const res = {
          ok: true,
          message: t('monitoring.irrigation.wateringStarted', { seconds }),
        };
        setLastActionFeedback(res);
        return res;
      } catch (err: any) {
        const message = err?.message || strings.monitoring.irrigation.errors.commandFailed;
        setControllerError(message);
        const res = { ok: false, message };
        setLastActionFeedback(res);
        return res;
      } finally {
        setIsBusy(false);
      }
    },
    [connectionStatus, hasControllerProtocol, isMockData, sendCommand, startCountdown, strings, t],
  );

  const stopWatering = useCallback(async (): Promise<ActionResult> => {
    if (!isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol)) {
      const res = { ok: false, message: strings.monitoring.irrigation.errors.notConnected };
      setLastActionFeedback(res);
      return res;
    }

    setIsBusy(true);
    setControllerError(null);
    try {
      await sendCommand('PARO');
      stopCountdown();
      const res = { ok: true, message: strings.monitoring.irrigation.wateringStopped };
      setLastActionFeedback(res);
      return res;
    } catch (err: any) {
      const message = err?.message || strings.monitoring.irrigation.errors.commandFailed;
      setControllerError(message);
      const res = { ok: false, message };
      setLastActionFeedback(res);
      return res;
    } finally {
      setIsBusy(false);
    }
  }, [connectionStatus, hasControllerProtocol, isMockData, sendCommand, stopCountdown, strings]);

  const readConfig = useCallback(async (): Promise<ActionResult> => {
    if (!isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol)) {
      const res = { ok: false, message: strings.monitoring.irrigation.errors.notConnected };
      setLastActionFeedback(res);
      return res;
    }

    setIsBusy(true);
    setControllerError(null);
    try {
      await sendCommand('CFG');
      if (isMockData) {
        const saved = readMetaFromDb('smartirr_config');
        if (saved) {
          setConfig({ ...DEFAULT_SMARTIRR_CONFIG, ...JSON.parse(saved) });
        }
      }
      const res = { ok: true, message: strings.monitoring.irrigation.readSuccess };
      setLastActionFeedback(res);
      return res;
    } catch (err: any) {
      const message = err?.message || strings.monitoring.irrigation.errors.commandFailed;
      setControllerError(message);
      const res = { ok: false, message };
      setLastActionFeedback(res);
      return res;
    } finally {
      setIsBusy(false);
    }
  }, [connectionStatus, hasControllerProtocol, isMockData, sendCommand, strings]);

  const saveConfig = useCallback(
    async (nextConfig: SmartIrrConfig): Promise<ActionResult> => {
      if (!isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol)) {
        const res = { ok: false, message: strings.monitoring.irrigation.errors.notConnected };
        setLastActionFeedback(res);
        return res;
      }

      const keys: (keyof SmartIrrConfig)[] = [
        'h1',
        'h2',
        'h3',
        'h4',
        'dg',
        'hon',
        'hoff',
        'da',
        'rem',
        'max',
        'vi',
        'vf',
      ];

      const commands: string[] = [];
      for (const key of keys) {
        const isHourField = key.startsWith('h') && key.length === 2 || key === 'vi' || key === 'vf';
        const currentVal = config[key];
        const nextVal = nextConfig[key];
        if (isHourField) {
          const formattedNext = String(nextVal).trim() || 'no';
          const formattedPrev = String(currentVal).trim() || 'no';
          if (formattedNext !== formattedPrev) {
            if ((key === 'vi' || key === 'vf') && formattedNext === 'no') continue;
            commands.push(`SET ${key} ${formattedNext}`);
          }
        } else if (Number(currentVal) !== Number(nextVal)) {
          commands.push(`SET ${key} ${nextVal}`);
        }
      }

      if (commands.length === 0) {
        const res = { ok: true, message: strings.monitoring.irrigation.noChanges };
        setLastActionFeedback(res);
        return res;
      }

      setIsBusy(true);
      setControllerError(null);
      try {
        for (const cmd of commands) {
          await sendCommand(cmd);
        }
        if (!isMockData) {
          await sendCommand('CFG');
        }
        writeMetaToDb('smartirr_config', JSON.stringify(nextConfig));
        setConfig(nextConfig);
        const res = { ok: true, message: strings.monitoring.irrigation.saveSuccess };
        setLastActionFeedback(res);
        return res;
      } catch (err: any) {
        const message = err?.message || strings.monitoring.irrigation.errors.commandFailed;
        setControllerError(message);
        const res = { ok: false, message };
        setLastActionFeedback(res);
        return res;
      } finally {
        setIsBusy(false);
      }
    },
    [config, connectionStatus, hasControllerProtocol, isMockData, sendCommand, strings],
  );

  const syncRecords = useCallback(async (): Promise<ActionResult> => {
    if (syncRuntimeRef.current.active) {
      return { ok: false, message: strings.monitoring.data.syncingButton };
    }

    if (!isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol)) {
      const msg = strings.monitoring.irrigation.errors.notConnected;
      setSyncState((prev) => ({ ...prev, errorMessage: msg, statusMessage: null }));
      return { ok: false, message: msg };
    }

    const existing = readLocalRecordsFromDb();
    const localLastSeq =
      existing.length > 0
        ? existing[existing.length - 1].seq
        : Number(readMetaFromDb('smartirr_last_seq') || 0);

    if (telemetry.seq != null && telemetry.seq < localLastSeq) {
      const msg = t('monitoring.data.syncMemoryReset', {
        boardSeq: telemetry.seq,
        localSeq: localLastSeq,
      });
      setSyncState((prev) => ({ ...prev, errorMessage: msg, statusMessage: null }));
      return { ok: false, message: msg };
    }

    if (isMockData) {
      // Demo / SQLite fallback sync: imports from `metrics` table into `smartirr_records`
      setSyncState((prev) => ({
        ...prev,
        active: true,
        received: 0,
        expected: 0,
        progress: 0.2,
        statusMessage: t('monitoring.data.syncConnecting', { next: localLastSeq + 1 }),
        errorMessage: null,
      }));

      return new Promise((resolve) => {
        setTimeout(() => {
          const fallbackRows = readFallbackMetricsHistory();
          const newRows = fallbackRows.filter((row) => row.seq > localLastSeq);
          if (newRows.length > 0) {
            upsertRecordsToDb(newRows);
          }
          const total = readLocalRecordsFromDb().length;
          const nowIso = new Date().toISOString();
          if (total > 0) {
            const all = readLocalRecordsFromDb();
            writeMetaToDb('smartirr_last_seq', String(all[all.length - 1].seq));
          }
          writeMetaToDb('smartirr_last_sync_at', nowIso);
          setLastSyncAt(nowIso);
          setRecords(readLocalRecordsFromDb());
          const msg =
            newRows.length > 0
              ? t('monitoring.data.syncSuccess', { added: newRows.length, total })
              : strings.monitoring.data.syncNoNew;
          setSyncState({
            active: false,
            received: newRows.length,
            expected: newRows.length,
            progress: 1,
            lastSyncAt: nowIso,
            statusMessage: msg,
            errorMessage: null,
          });
          resolve({ ok: true, message: msg });
        }, 450);
      });
    }

    return new Promise((resolve) => {
      const runtime = syncRuntimeRef.current;
      runtime.active = true;
      runtime.received = 0;
      runtime.expected = 0;
      runtime.batch = [];
      runtime.resolve = resolve;

      setSyncState((prev) => ({
        ...prev,
        active: true,
        received: 0,
        expected: 0,
        progress: 0,
        statusMessage: t('monitoring.data.syncConnecting', { next: localLastSeq + 1 }),
        errorMessage: null,
      }));

      runtime.timeout = setTimeout(() => {
        if (syncRuntimeRef.current.active) {
          finishSync(false, strings.monitoring.data.syncTimeout);
        }
      }, SYNC_TIMEOUT_MS);

      sendCommand(`SYNC ${localLastSeq + 1}`).catch((err: any) => {
        finishSync(
          false,
          err?.message || strings.monitoring.irrigation.errors.commandFailed,
        );
      });
    });
  }, [
    connectionStatus,
    finishSync,
    hasControllerProtocol,
    isMockData,
    sendCommand,
    strings,
    t,
    telemetry.seq,
  ]);

  const exportCsv = useCallback(
    async (range: SmartIrrCsvRange): Promise<ActionResult & { count?: number }> => {
      const sourceRecords = records.length > 0 ? records : isMockData ? readFallbackMetricsHistory() : [];
      if (sourceRecords.length === 0) {
        return { ok: false, message: strings.monitoring.data.exportEmpty };
      }

      const timed = resolveRecordTimestamps(sourceRecords);
      const filtered = filterRecordsByRange(timed, range);
      if (filtered.length === 0) {
        return { ok: false, message: strings.monitoring.data.exportEmpty };
      }

      try {
        const csvContent = buildSmartIrrCsv(filtered, telemetry.zona ?? config.zona);
        await exportSmartIrrCsvFile(csvContent, strings.monitoring.data.exportDialogTitle);
        return {
          ok: true,
          count: filtered.length,
          message: t('monitoring.data.exportSuccess', { count: filtered.length }),
        };
      } catch (err: any) {
        const message =
          err?.message === 'SHARING_UNAVAILABLE'
            ? strings.monitoring.data.exportUnavailable
            : strings.monitoring.data.exportError;
        return { ok: false, message };
      }
    },
    [config.zona, isMockData, records, strings, t, telemetry.zona],
  );

  const clearLocalRecords = useCallback(async (): Promise<ActionResult> => {
    try {
      const db = getDb();
      db.runSync('DELETE FROM smartirr_records');
      db.runSync("DELETE FROM smartirr_meta WHERE key IN ('smartirr_last_seq', 'smartirr_last_sync_at')");
      setRecords([]);
      setLastSyncAt(null);
      setSyncState({
        active: false,
        received: 0,
        expected: 0,
        progress: 0,
        lastSyncAt: null,
        statusMessage: strings.monitoring.data.clearSuccess,
        errorMessage: null,
      });
      return { ok: true, message: strings.monitoring.data.clearSuccess };
    } catch {
      return { ok: false, message: strings.monitoring.data.exportError };
    }
  }, [strings]);

  const zonaMin = telemetry.zona ?? config.zona;

  const dataSummary = useMemo<SmartIrrDataSummary>(() => {
    const timed = resolveRecordTimestamps(records).filter((item) => item.epoch != null);
    const fromText = timed.length > 0 ? formatSmartIrrLocalDateTime(timed[0].epoch, zonaMin).slice(0, 16) : '—';
    const toText =
      timed.length > 0
        ? formatSmartIrrLocalDateTime(timed[timed.length - 1].epoch, zonaMin).slice(0, 16)
        : '—';

    return {
      count: records.length,
      lastSeq: records.length > 0 ? records[records.length - 1].seq : null,
      fromText,
      toText,
      lastSyncAt,
    };
  }, [lastSyncAt, records, zonaMin]);

  const lastIrrigationText = useMemo(() => {
    const irrigationRecords = records.filter((rec) => rec.tipo === 2 && rec.epoch);
    if (irrigationRecords.length > 0) {
      const latest = irrigationRecords[irrigationRecords.length - 1];
      return formatSmartIrrLocalDateTime(latest.epoch ?? null, zonaMin).slice(0, 16);
    }
    return readLatestWateringHistoryText();
  }, [records, zonaMin]);

  const mergedTelemetry = useMemo<SmartIrrTelemetry>(() => {
    return {
      ...telemetry,
      h: telemetry.h ?? metrics?.humidity ?? metrics?.hydration,
      ts: telemetry.ts ?? metrics?.temp,
      modo: telemetry.modo ?? config.modo,
      rmax: telemetry.rmax ?? config.max,
    };
  }, [config.max, config.modo, metrics?.humidity, metrics?.hydration, metrics?.temp, telemetry]);

  const value = useMemo<SmartIrrContextValue>(
    () => ({
      telemetry: mergedTelemetry,
      config,
      liveSamples,
      records,
      dataSummary,
      syncState,
      hasControllerProtocol,
      isInitialLoading,
      isBusy,
      isWatering,
      wateringRemainingSec,
      lastIrrigationText,
      lastActionFeedback,
      controllerError,
      setMode,
      startManualWatering,
      stopWatering,
      readConfig,
      saveConfig,
      syncRecords,
      exportCsv,
      clearLocalRecords,
      refreshLocalData,
    }),
    [
      clearLocalRecords,
      config,
      controllerError,
      dataSummary,
      exportCsv,
      hasControllerProtocol,
      isBusy,
      isInitialLoading,
      isWatering,
      lastActionFeedback,
      lastIrrigationText,
      liveSamples,
      mergedTelemetry,
      readConfig,
      records,
      refreshLocalData,
      saveConfig,
      setMode,
      startManualWatering,
      stopWatering,
      syncRecords,
      syncState,
      wateringRemainingSec,
    ],
  );

  return <SmartIrrContext.Provider value={value}>{children}</SmartIrrContext.Provider>;
}

export function useSmartIrr() {
  const ctx = useContext(SmartIrrContext);
  if (!ctx) {
    throw new Error('useSmartIrr must be used within a SmartIrrProvider.');
  }
  return ctx;
}
