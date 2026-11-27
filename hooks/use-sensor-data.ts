import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ExpoDevice from 'expo-device';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { Device, Subscription } from 'react-native-ble-plx';

import {
  BleRawSensorData,
  ConnectedSensor,
  ConnectionStatus,
  SENSOR_METRICS_CHARACTERISTIC_UUID,
  SENSOR_SERVICE_UUID,
  STORAGE_KEY_ACTIVE_SENSOR_ID,
  STORAGE_KEY_CONNECTED_DEVICE_ID,
  STORAGE_KEY_CONNECTED_DEVICE_NAME,
  STORAGE_KEY_CONNECTED_SENSORS,
  STORAGE_KEY_USE_MOCK_DATA,
  SavedSensorInfo,
  SensorMetrics,
  bleManager,
  mapRawToMetrics,
} from '@/constants/ble';
import {
  SMARTIRR_RX_CHARACTERISTIC_UUID,
  SMARTIRR_SERVICE_UUID,
  SMARTIRR_TX_CHARACTERISTIC_UUID,
  SmartIrrTelemetry,
} from '@/constants/smartirr';
import { getDb } from '@/db';
import { createBleLineStreamDecoder, encodeUtf8ToBase64 } from '@/services/ble-codec';

const RECONNECT_MAX_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY_MS = 1500;
const METRICS_THROTTLE_MS = 1000;
const BLE_WRITE_CHUNK_BYTES = 180;

// ─────────────────────────────────────────────────────────
// Public Result Type
// ─────────────────────────────────────────────────────────

export interface UseSensorDataResult {
  // ── Legacy single-sensor API (retrocompat) ──────────
  metrics: SensorMetrics | null;
  connectionStatus: ConnectionStatus;
  isMockData: boolean;
  error: string | null;
  deviceName: string | null;
  reconnect: () => Promise<void>;
  setMockMode: (useMock: boolean) => Promise<void>;

  // ── Multi-sensor API ────────────────────────────────
  allSensors: ConnectedSensor[];
  activeSensorId: string | null;
  setActiveSensor: (deviceId: string) => Promise<void>;
  addSensor: (deviceId: string, name: string) => Promise<void>;
  removeSensor: (deviceId: string) => Promise<void>;

  // ── Shared SmartIrr BLE Channel (single BLE connection) ─
  hasSmartIrrProtocol: boolean;
  sendSmartIrrCommand: (command: string) => Promise<void>;
  subscribeSmartIrrLines: (listener: (line: string) => void) => () => void;
}

// ─────────────────────────────────────────────────────────
// Internal Types
// ─────────────────────────────────────────────────────────

interface SensorConnection {
  device: Device | null;
  subscription: Subscription | null;
  smartIrrSubscription: Subscription | null;
  disconnectSubscription: Subscription | null;
  metrics: SensorMetrics | null;
  status: ConnectionStatus;
  error: string | null;
  sensorDbId: number | null;
  hasSmartIrrTx: boolean;
  hasSmartIrrRx: boolean;
}

// ─────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────

function readMetricsFromDb(sensorDbId?: number | null): SensorMetrics | null {
  try {
    const db = getDb();
    let row: any;
    if (sensorDbId != null) {
      row = db.getFirstSync<any>(
        'SELECT * FROM metrics WHERE sensor_id = ? ORDER BY created_at DESC LIMIT 1',
        [sensorDbId],
      );
    }
    if (!row) {
      row = db.getFirstSync<any>(
        'SELECT * FROM metrics ORDER BY created_at DESC LIMIT 1',
      );
    }
    if (!row) return null;
    return {
      hydration: row.hydration,
      light: (row.exposure ?? 0) * 300,
      temp: row.temperature,
      humidity: row.humidity,
      batPanel: row.battery_panel,
      batSys: row.battery_system,
    };
  } catch {
    return null;
  }
}

function persistMetricsToDb(raw: BleRawSensorData, sensorDbId: number | null): void {
  try {
    const db = getDb();
    db.runSync(
      `INSERT INTO metrics (sensor_id, hydration, exposure, growth_index, temperature, humidity, battery_panel, battery_system, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sensorDbId,
        Math.round(raw.hydration),
        Number(raw.exposure.toFixed(1)),
        0,
        Number(raw.temperature.toFixed(1)),
        Math.round(raw.humidity),
        Math.round(raw.battery_panel),
        Math.round(raw.battery_system),
        new Date().toISOString(),
      ],
    );
  } catch (err) {
    console.warn('[useSensorData] Failed to persist metrics:', err);
  }
}

function ensureSensorInDb(deviceId: string, name: string): number | null {
  try {
    const db = getDb();
    const existing = db.getFirstSync<any>(
      'SELECT id FROM sensors WHERE mac_address = ?',
      [deviceId],
    );
    if (existing) return existing.id;

    const result = db.runSync(
      'INSERT INTO sensors (name, mac_address) VALUES (?, ?)',
      [name, deviceId],
    );
    return result.lastInsertRowId ?? null;
  } catch (err) {
    console.warn('[useSensorData] Failed to register sensor in DB:', err);
    return null;
  }
}

/** Request BLE-related permissions on Android 12+ (API >= 31) and legacy Android (< 31). */
async function requestBlePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;

  const apiLevel = ExpoDevice.platformApiLevel ?? (Number(Platform.Version) || 0);

  if (apiLevel < 31) {
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );
    return granted === PermissionsAndroid.RESULTS.GRANTED;
  }

  const results = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
  ]);

  return (
    results['android.permission.BLUETOOTH_SCAN'] === PermissionsAndroid.RESULTS.GRANTED &&
    results['android.permission.BLUETOOTH_CONNECT'] === PermissionsAndroid.RESULTS.GRANTED &&
    results['android.permission.ACCESS_FINE_LOCATION'] === PermissionsAndroid.RESULTS.GRANTED
  );
}

function parseBleValue(base64Value: string | null): BleRawSensorData | null {
  if (!base64Value) return null;
  try {
    const decoded = globalThis.atob(base64Value);
    const data = JSON.parse(decoded) as BleRawSensorData;

    if (
      typeof data.hydration !== 'number' ||
      typeof data.exposure !== 'number' ||
      typeof data.temperature !== 'number' ||
      typeof data.humidity !== 'number' ||
      typeof data.battery_panel !== 'number' ||
      typeof data.battery_system !== 'number'
    ) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

function mapSmartIrrJsonToMetrics(
  telemetry: SmartIrrTelemetry,
  previous: SensorMetrics | null,
): SensorMetrics | null {
  if (telemetry.h == null && telemetry.ts == null && telemetry.v == null) return null;
  const humidity =
    telemetry.h != null && Number.isFinite(telemetry.h)
      ? Math.round(telemetry.h)
      : (previous?.humidity ?? 0);
  const temp =
    telemetry.ts != null && Number.isFinite(telemetry.ts)
      ? Number(telemetry.ts.toFixed(1))
      : (telemetry.te != null && Number.isFinite(telemetry.te)
          ? Number(telemetry.te.toFixed(1))
          : (previous?.temp ?? 0));
  const batPct =
    telemetry.v != null && Number.isFinite(telemetry.v)
      ? Math.max(0, Math.min(100, Math.round(((telemetry.v - 11.8) / (14.2 - 11.8)) * 100)))
      : (previous?.batSys ?? 0);

  return {
    hydration: humidity,
    light: previous?.light ?? 0,
    temp,
    humidity,
    batPanel: previous?.batPanel ?? batPct,
    batSys: batPct,
  };
}

async function loadSavedSensors(): Promise<SavedSensorInfo[]> {
  try {
    const json = await AsyncStorage.getItem(STORAGE_KEY_CONNECTED_SENSORS);
    if (json) return JSON.parse(json) as SavedSensorInfo[];
  } catch {
    /* ignore */
  }
  return [];
}

async function saveSensors(sensors: SavedSensorInfo[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY_CONNECTED_SENSORS, JSON.stringify(sensors));
}

async function migrateLegacyKeys(): Promise<SavedSensorInfo | null> {
  try {
    const legacyId = await AsyncStorage.getItem(STORAGE_KEY_CONNECTED_DEVICE_ID);
    const legacyName = await AsyncStorage.getItem(STORAGE_KEY_CONNECTED_DEVICE_NAME);

    if (!legacyId) return null;

    const migrated: SavedSensorInfo = {
      deviceId: legacyId,
      name: legacyName || 'Sensor (migrado)',
      sensorDbId: null,
    };

    await AsyncStorage.multiRemove([
      STORAGE_KEY_CONNECTED_DEVICE_ID,
      STORAGE_KEY_CONNECTED_DEVICE_NAME,
    ]);

    return migrated;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────

export function useSensorData(): UseSensorDataResult {
  const [sensors, setSensors] = useState<Map<string, SensorConnection>>(new Map());
  const [savedSensors, setSavedSensors] = useState<SavedSensorInfo[]>([]);
  const [activeSensorId, setActiveSensorIdState] = useState<string | null>(null);
  const [isMockData, setIsMockData] = useState(true);

  const connectionsRef = useRef<Map<string, SensorConnection>>(new Map());
  const savedSensorsRef = useRef<SavedSensorInfo[]>([]);
  const activeSensorIdRef = useRef<string | null>(null);
  const isMockDataRef = useRef(true);
  const isMountedRef = useRef(true);

  const manualDisconnectIdsRef = useRef<Set<string>>(new Set());
  const reconnectTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const reconnectAttemptRef = useRef<Map<string, number>>(new Map());
  const lastMetricsEmitAtRef = useRef<Map<string, number>>(new Map());

  const smartIrrListenersRef = useRef<Set<(line: string) => void>>(new Set());
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    savedSensorsRef.current = savedSensors;
  }, [savedSensors]);

  useEffect(() => {
    activeSensorIdRef.current = activeSensorId;
  }, [activeSensorId]);

  useEffect(() => {
    isMockDataRef.current = isMockData;
  }, [isMockData]);

  const clearReconnectTimer = useCallback((deviceId: string) => {
    const existing = reconnectTimersRef.current.get(deviceId);
    if (existing) {
      clearTimeout(existing);
      reconnectTimersRef.current.delete(deviceId);
    }
  }, []);

  const cleanupDeviceSubscriptions = useCallback((deviceId: string) => {
    const prev = connectionsRef.current.get(deviceId);
    if (!prev) return;
    prev.subscription?.remove();
    prev.smartIrrSubscription?.remove();
    prev.disconnectSubscription?.remove();
  }, []);

  const updateSensor = useCallback((deviceId: string, update: Partial<SensorConnection>) => {
    if (!isMountedRef.current) return;

    connectionsRef.current.set(deviceId, {
      ...(connectionsRef.current.get(deviceId) || {
        device: null,
        subscription: null,
        smartIrrSubscription: null,
        disconnectSubscription: null,
        metrics: null,
        status: 'disconnected' as ConnectionStatus,
        error: null,
        sensorDbId: null,
        hasSmartIrrTx: false,
        hasSmartIrrRx: false,
      }),
      ...update,
    });

    setSensors(new Map(connectionsRef.current));
  }, []);

  const connectSingleRef = useRef<((info: SavedSensorInfo, attempt?: number) => Promise<void>) | null>(
    null,
  );

  const scheduleReconnect = useCallback(
    (info: SavedSensorInfo) => {
      if (!isMountedRef.current || isMockDataRef.current) return;
      if (manualDisconnectIdsRef.current.has(info.deviceId)) return;
      if (!savedSensorsRef.current.some((s) => s.deviceId === info.deviceId)) return;

      const nextAttempt = (reconnectAttemptRef.current.get(info.deviceId) ?? 0) + 1;
      if (nextAttempt > RECONNECT_MAX_ATTEMPTS) {
        reconnectAttemptRef.current.delete(info.deviceId);
        updateSensor(info.deviceId, {
          status: 'disconnected',
          error: 'Conexión perdida. Reintenta manualmente.',
          hasSmartIrrTx: false,
          hasSmartIrrRx: false,
        });
        return;
      }

      reconnectAttemptRef.current.set(info.deviceId, nextAttempt);
      clearReconnectTimer(info.deviceId);

      const delayMs = RECONNECT_BASE_DELAY_MS * nextAttempt;
      updateSensor(info.deviceId, {
        status: 'connecting',
        error: `Reintentando conexión (${nextAttempt}/${RECONNECT_MAX_ATTEMPTS})…`,
        hasSmartIrrTx: false,
        hasSmartIrrRx: false,
      });

      const timer = setTimeout(() => {
        reconnectTimersRef.current.delete(info.deviceId);
        if (!isMountedRef.current || isMockDataRef.current) return;
        if (manualDisconnectIdsRef.current.has(info.deviceId)) return;
        void connectSingleRef.current?.(info, nextAttempt);
      }, delayMs);

      reconnectTimersRef.current.set(info.deviceId, timer);
    },
    [clearReconnectTimer, updateSensor],
  );

  const connectSingle = useCallback(
    async (info: SavedSensorInfo, attempt = 0): Promise<void> => {
      if (!isMountedRef.current) return;

      const { deviceId, name } = info;
      manualDisconnectIdsRef.current.delete(deviceId);
      clearReconnectTimer(deviceId);

      let sensorDbId = info.sensorDbId;
      if (sensorDbId == null) {
        sensorDbId = ensureSensorInDb(deviceId, name);
        if (sensorDbId != null) {
          info.sensorDbId = sensorDbId;
        }
      }

      updateSensor(deviceId, {
        status: 'connecting',
        error: attempt > 0 ? `Reintentando conexión (${attempt}/${RECONNECT_MAX_ATTEMPTS})…` : null,
        sensorDbId,
      });

      try {
        const hasPerms = await requestBlePermissions();
        if (!hasPerms) throw new Error('Permisos de Bluetooth denegados');

        const isConnected = await bleManager.isDeviceConnected(deviceId);
        let device: Device;

        if (isConnected) {
          const devices = await bleManager.devices([deviceId]);
          device = devices[0];
          if (!device) {
            device = await bleManager.connectToDevice(deviceId, { requestMTU: 256 });
          }
        } else {
          try {
            device = await bleManager.connectToDevice(deviceId, { requestMTU: 256 });
          } catch {
            device = await bleManager.connectToDevice(deviceId);
          }
        }

        await device.discoverAllServicesAndCharacteristics();
        cleanupDeviceSubscriptions(deviceId);

        const services = await device.services();
        const hasLegacyGardenService = services.some(
          (svc) => svc.uuid.toUpperCase() === SENSOR_SERVICE_UUID.toUpperCase(),
        );
        const hasSmartIrrService = services.some(
          (svc) => svc.uuid.toUpperCase() === SMARTIRR_SERVICE_UUID.toUpperCase(),
        );

        let legacySubscription: Subscription | null = null;
        if (hasLegacyGardenService) {
          legacySubscription = device.monitorCharacteristicForService(
            SENSOR_SERVICE_UUID,
            SENSOR_METRICS_CHARACTERISTIC_UUID,
            (err, characteristic) => {
              if (err) {
                if (err.message?.includes('disconnected') || err.errorCode === 205) {
                  if (isMountedRef.current) {
                    const fallback = readMetricsFromDb(sensorDbId);
                    updateSensor(deviceId, {
                      status: 'disconnected',
                      error: 'Sensor desconectado.',
                      metrics: fallback,
                      subscription: null,
                    });
                  }
                }
                return;
              }

              if (characteristic?.value && isMountedRef.current) {
                const raw = parseBleValue(characteristic.value);
                if (raw) {
                  const now = Date.now();
                  const lastEmit = lastMetricsEmitAtRef.current.get(deviceId) ?? 0;
                  if (now - lastEmit >= METRICS_THROTTLE_MS) {
                    lastMetricsEmitAtRef.current.set(deviceId, now);
                    const transformed = mapRawToMetrics(raw);
                    updateSensor(deviceId, { metrics: transformed });
                    setIsMockData(false);
                    persistMetricsToDb(raw, sensorDbId);
                  }
                }
              }
            },
          );

          try {
            const initialRead = await device.readCharacteristicForService(
              SENSOR_SERVICE_UUID,
              SENSOR_METRICS_CHARACTERISTIC_UUID,
            );
            if (initialRead?.value) {
              const raw = parseBleValue(initialRead.value);
              if (raw) {
                const transformed = mapRawToMetrics(raw);
                updateSensor(deviceId, { metrics: transformed });
                setIsMockData(false);
                persistMetricsToDb(raw, sensorDbId);
              }
            }
          } catch {
            // Notify-only characteristic
          }
        }

        let smartIrrSubscription: Subscription | null = null;
        let hasSmartIrrTx = false;
        let hasSmartIrrRx = false;

        if (hasSmartIrrService) {
          const chars = await device.characteristicsForService(SMARTIRR_SERVICE_UUID);
          hasSmartIrrTx = chars.some(
            (c) => c.uuid.toUpperCase() === SMARTIRR_TX_CHARACTERISTIC_UUID.toUpperCase(),
          );
          hasSmartIrrRx = chars.some(
            (c) => c.uuid.toUpperCase() === SMARTIRR_RX_CHARACTERISTIC_UUID.toUpperCase(),
          );

          if (hasSmartIrrTx) {
            const lineDecoder = createBleLineStreamDecoder(4000);
            smartIrrSubscription = device.monitorCharacteristicForService(
              SMARTIRR_SERVICE_UUID,
              SMARTIRR_TX_CHARACTERISTIC_UUID,
              (err, char) => {
                if (err || !char?.value || !isMountedRef.current) return;
                const lines = lineDecoder.pushBase64(char.value);
                for (const line of lines) {
                  smartIrrListenersRef.current.forEach((listener) => {
                    try {
                      listener(line);
                    } catch {
                      // Isolate listener errors
                    }
                  });

                  if (!hasLegacyGardenService && line.startsWith('{')) {
                    try {
                      const now = Date.now();
                      const lastEmit = lastMetricsEmitAtRef.current.get(deviceId) ?? 0;
                      if (now - lastEmit >= METRICS_THROTTLE_MS) {
                        const parsed = JSON.parse(line) as SmartIrrTelemetry;
                        const prevMetrics = connectionsRef.current.get(deviceId)?.metrics ?? null;
                        const mapped = mapSmartIrrJsonToMetrics(parsed, prevMetrics);
                        if (mapped) {
                          lastMetricsEmitAtRef.current.set(deviceId, now);
                          updateSensor(deviceId, { metrics: mapped });
                        }
                      }
                    } catch {
                      // Ignore malformed JSON chunk
                    }
                  }
                }
              },
            );
          }
        }

        const disconnectSubscription = bleManager.onDeviceDisconnected(deviceId, () => {
          if (!isMountedRef.current) return;
          cleanupDeviceSubscriptions(deviceId);
          const fallback = readMetricsFromDb(sensorDbId);
          updateSensor(deviceId, {
            device: null,
            subscription: null,
            smartIrrSubscription: null,
            disconnectSubscription: null,
            status: 'disconnected',
            error: 'Sensor desconectado inesperadamente.',
            metrics: fallback,
            hasSmartIrrTx: false,
            hasSmartIrrRx: false,
          });
          scheduleReconnect(info);
        });

        reconnectAttemptRef.current.delete(deviceId);

        if (isMountedRef.current) {
          updateSensor(deviceId, {
            device,
            subscription: legacySubscription,
            smartIrrSubscription,
            disconnectSubscription,
            status: 'connected',
            error: null,
            sensorDbId,
            hasSmartIrrTx,
            hasSmartIrrRx,
          });
        }
      } catch (err: any) {
        if (!isMountedRef.current) return;
        const fallback = readMetricsFromDb(sensorDbId);
        updateSensor(deviceId, {
          status: attempt > 0 && attempt < RECONNECT_MAX_ATTEMPTS ? 'connecting' : 'error',
          error: err?.message || 'Error al conectar',
          metrics: fallback,
          sensorDbId,
          hasSmartIrrTx: false,
          hasSmartIrrRx: false,
        });
        if (attempt > 0 && attempt < RECONNECT_MAX_ATTEMPTS) {
          scheduleReconnect(info);
        }
      }
    },
    [cleanupDeviceSubscriptions, clearReconnectTimer, scheduleReconnect, updateSensor],
  );

  useEffect(() => {
    connectSingleRef.current = connectSingle;
  }, [connectSingle]);

  const loadMockData = useCallback(() => {
    setIsMockData(true);
    connectionsRef.current.forEach((conn, deviceId) => {
      clearReconnectTimer(deviceId);
      const fallback = readMetricsFromDb(conn.sensorDbId);
      updateSensor(deviceId, {
        status: 'mock_mode',
        error: null,
        metrics: fallback,
        hasSmartIrrTx: false,
        hasSmartIrrRx: false,
      });
    });
    setSensors(new Map(connectionsRef.current));
  }, [clearReconnectTimer, updateSensor]);

  useEffect(() => {
    isMountedRef.current = true;

    (async () => {
      try {
        const useMock = await AsyncStorage.getItem(STORAGE_KEY_USE_MOCK_DATA);

        let saved = await loadSavedSensors();
        if (saved.length === 0) {
          const migrated = await migrateLegacyKeys();
          if (migrated) {
            saved = [migrated];
            await saveSensors(saved);
          }
        }

        setSavedSensors(saved);
        savedSensorsRef.current = saved;

        let activeId = await AsyncStorage.getItem(STORAGE_KEY_ACTIVE_SENSOR_ID);
        if (!activeId && saved.length > 0) {
          activeId = saved[0].deviceId;
          await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_SENSOR_ID, activeId);
        }
        setActiveSensorIdState(activeId);
        activeSensorIdRef.current = activeId;

        saved.forEach((s) => {
          const dbId = s.sensorDbId ?? ensureSensorInDb(s.deviceId, s.name);
          s.sensorDbId = dbId;
          connectionsRef.current.set(s.deviceId, {
            device: null,
            subscription: null,
            smartIrrSubscription: null,
            disconnectSubscription: null,
            metrics: readMetricsFromDb(dbId),
            status: 'disconnected',
            error: null,
            sensorDbId: dbId,
            hasSmartIrrTx: false,
            hasSmartIrrRx: false,
          });
        });
        setSensors(new Map(connectionsRef.current));

        if (useMock !== 'false') {
          saved.forEach((s) => {
            updateSensor(s.deviceId, { status: 'mock_mode' });
          });
          setIsMockData(true);
          return;
        }

        setIsMockData(false);
        await Promise.allSettled(saved.map((s) => connectSingle(s)));
        await saveSensors(saved);
      } catch (err) {
        console.warn('[useSensorData] Init error:', err);
        setIsMockData(true);
      }
    })();

    return () => {
      isMountedRef.current = false;
      reconnectTimersRef.current.forEach((timer) => clearTimeout(timer));
      reconnectTimersRef.current.clear();
      connectionsRef.current.forEach((_, deviceId) => {
        cleanupDeviceSubscriptions(deviceId);
      });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setActiveSensor = useCallback(async (deviceId: string) => {
    setActiveSensorIdState(deviceId);
    activeSensorIdRef.current = deviceId;
    await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_SENSOR_ID, deviceId);
  }, []);

  const addSensor = useCallback(
    async (deviceId: string, name: string) => {
      const sensorDbId = ensureSensorInDb(deviceId, name);
      const newInfo: SavedSensorInfo = { deviceId, name, sensorDbId };

      const updated = [...savedSensorsRef.current.filter((s) => s.deviceId !== deviceId), newInfo];
      setSavedSensors(updated);
      savedSensorsRef.current = updated;
      await saveSensors(updated);

      if (updated.length === 1 || !activeSensorIdRef.current) {
        await setActiveSensor(deviceId);
      }

      await AsyncStorage.setItem(STORAGE_KEY_USE_MOCK_DATA, 'false');
      setIsMockData(false);
      isMockDataRef.current = false;

      await connectSingle(newInfo);
    },
    [connectSingle, setActiveSensor],
  );

  const removeSensor = useCallback(
    async (deviceId: string) => {
      manualDisconnectIdsRef.current.add(deviceId);
      clearReconnectTimer(deviceId);
      reconnectAttemptRef.current.delete(deviceId);

      const conn = connectionsRef.current.get(deviceId);
      cleanupDeviceSubscriptions(deviceId);
      if (conn?.device) {
        try {
          await bleManager.cancelDeviceConnection(deviceId);
        } catch {
          /* ignore */
        }
      }
      connectionsRef.current.delete(deviceId);
      setSensors(new Map(connectionsRef.current));

      const updated = savedSensorsRef.current.filter((s) => s.deviceId !== deviceId);
      setSavedSensors(updated);
      savedSensorsRef.current = updated;
      await saveSensors(updated);

      if (activeSensorIdRef.current === deviceId) {
        const newActive = updated.length > 0 ? updated[0].deviceId : null;
        setActiveSensorIdState(newActive);
        activeSensorIdRef.current = newActive;
        if (newActive) {
          await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_SENSOR_ID, newActive);
        } else {
          await AsyncStorage.removeItem(STORAGE_KEY_ACTIVE_SENSOR_ID);
        }
      }

      if (updated.length === 0) {
        await AsyncStorage.setItem(STORAGE_KEY_USE_MOCK_DATA, 'true');
        setIsMockData(true);
        isMockDataRef.current = true;
      }
    },
    [cleanupDeviceSubscriptions, clearReconnectTimer],
  );

  const reconnect = useCallback(async () => {
    savedSensorsRef.current.forEach((s) => {
      clearReconnectTimer(s.deviceId);
      reconnectAttemptRef.current.delete(s.deviceId);
      cleanupDeviceSubscriptions(s.deviceId);
    });
    await Promise.allSettled(savedSensorsRef.current.map((s) => connectSingle(s)));
  }, [cleanupDeviceSubscriptions, clearReconnectTimer, connectSingle]);

  const setMockMode = useCallback(
    async (useMock: boolean) => {
      await AsyncStorage.setItem(STORAGE_KEY_USE_MOCK_DATA, useMock ? 'true' : 'false');

      if (useMock) {
        isMockDataRef.current = true;
        connectionsRef.current.forEach((conn, deviceId) => {
          manualDisconnectIdsRef.current.add(deviceId);
          clearReconnectTimer(deviceId);
          reconnectAttemptRef.current.delete(deviceId);
          cleanupDeviceSubscriptions(deviceId);
          if (conn.device) {
            bleManager.cancelDeviceConnection(deviceId).catch(() => {
              /* ignore */
            });
          }
        });
        loadMockData();
      } else {
        setIsMockData(false);
        isMockDataRef.current = false;
        await Promise.allSettled(savedSensorsRef.current.map((s) => connectSingle(s)));
      }
    },
    [cleanupDeviceSubscriptions, clearReconnectTimer, connectSingle, loadMockData],
  );

  const sendSmartIrrCommand = useCallback(async (command: string): Promise<void> => {
    const deviceId = activeSensorIdRef.current;
    const conn = deviceId ? connectionsRef.current.get(deviceId) : undefined;
    if (
      isMockDataRef.current ||
      !deviceId ||
      !conn ||
      conn.status !== 'connected' ||
      !conn.hasSmartIrrRx
    ) {
      throw new Error('SMARTIRR_NOT_CONNECTED');
    }

    const encodedBytes =
      typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(command) : null;

    const nextWrite = writeQueueRef.current.then(async () => {
      if (!encodedBytes || encodedBytes.length <= BLE_WRITE_CHUNK_BYTES) {
        await bleManager.writeCharacteristicWithResponseForDevice(
          deviceId,
          SMARTIRR_SERVICE_UUID,
          SMARTIRR_RX_CHARACTERISTIC_UUID,
          encodeUtf8ToBase64(command),
        );
        return;
      }

      // Fragment only if payload exceeds safe ATT write size
      for (let offset = 0; offset < encodedBytes.length; offset += BLE_WRITE_CHUNK_BYTES) {
        const slice = encodedBytes.subarray(offset, offset + BLE_WRITE_CHUNK_BYTES);
        let chunkStr = '';
        for (let i = 0; i < slice.length; i++) chunkStr += String.fromCharCode(slice[i]);
        await bleManager.writeCharacteristicWithResponseForDevice(
          deviceId,
          SMARTIRR_SERVICE_UUID,
          SMARTIRR_RX_CHARACTERISTIC_UUID,
          globalThis.btoa(chunkStr),
        );
      }
    });

    writeQueueRef.current = nextWrite.catch(() => undefined);
    await nextWrite;
  }, []);

  const subscribeSmartIrrLines = useCallback((listener: (line: string) => void) => {
    smartIrrListenersRef.current.add(listener);
    return () => {
      smartIrrListenersRef.current.delete(listener);
    };
  }, []);

  const activeConn = activeSensorId ? sensors.get(activeSensorId) : undefined;

  let overallStatus: ConnectionStatus = 'disconnected';
  if (isMockData) {
    overallStatus = 'mock_mode';
  } else if (activeConn) {
    overallStatus = activeConn.status;
  } else if (sensors.size === 0) {
    overallStatus = 'disconnected';
  }

  const activeSaved = savedSensors.find((s) => s.deviceId === activeSensorId);
  const hasSmartIrrProtocol = Boolean(
    !isMockData &&
      activeConn &&
      activeConn.status === 'connected' &&
      activeConn.hasSmartIrrTx &&
      activeConn.hasSmartIrrRx,
  );

  const allSensors: ConnectedSensor[] = savedSensors.map((saved) => {
    const conn = sensors.get(saved.deviceId);
    return {
      deviceId: saved.deviceId,
      name: saved.name,
      sensorDbId: saved.sensorDbId,
      status: isMockData ? 'mock_mode' : (conn?.status ?? 'disconnected'),
      metrics: conn?.metrics ?? null,
      error: conn?.error ?? null,
    };
  });

  return {
    metrics: activeConn?.metrics ?? null,
    connectionStatus: overallStatus,
    isMockData,
    error: activeConn?.error ?? null,
    deviceName: activeSaved?.name ?? null,
    reconnect,
    setMockMode,

    allSensors,
    activeSensorId,
    setActiveSensor,
    addSensor,
    removeSensor,

    hasSmartIrrProtocol,
    sendSmartIrrCommand,
    subscribeSmartIrrLines,
  };
}
