export const SMARTIRR_SERVICE_UUID = '6e400001-5c1d-4a8a-9b1e-7a3d2f1c0a01';
export const SMARTIRR_TX_CHARACTERISTIC_UUID = '6e400002-5c1d-4a8a-9b1e-7a3d2f1c0a01';
export const SMARTIRR_RX_CHARACTERISTIC_UUID = '6e400003-5c1d-4a8a-9b1e-7a3d2f1c0a01';
export const SMARTIRR_SCAN_NAME_PREFIX = 'SmartIrr';

export const SMARTIRR_CSV_COLUMNS = [
  'seq',
  'epoch',
  'hora_estado',
  'arranque',
  'uptime_s',
  'tipo',
  'modo',
  'v_banco',
  'v_min',
  'i_media',
  'i_max',
  'wh_carga',
  'wh_descarga',
  't_ext',
  't_caja',
  't_suelo',
  'hum',
  'ce',
  'ph',
  'n',
  'p',
  'k',
  'ce_tope',
  'riego_s',
  'codigo',
  'i_bomba',
  'riego_auto',
  'led',
] as const;

export type SmartIrrCsvColumn = (typeof SMARTIRR_CSV_COLUMNS)[number];

export type SmartIrrMode = 'MANUAL' | 'GERMINACION' | 'AUTO';

export type SmartIrrSubTab = 'status' | 'irrigation' | 'data';

export type SmartIrrCsvRange = 'all' | '7d' | '30d';

export const SMARTIRR_RECORD_TYPES: Record<number, string> = {
  1: 'periodico',
  2: 'riego',
  3: 'hora',
  4: 'arranque',
  5: 'aviso',
  6: 'marca',
};

export const SMARTIRR_IRRIGATION_RESULTS = [
  'correcto',
  'proteccion',
  'detenido',
  'bateria_baja',
  'tanque_vacio',
  'sin_ina',
] as const;

export interface SmartIrrTelemetry {
  t?: number;
  ina?: number;
  v?: number;
  vb?: number;
  i?: number;
  p?: number;
  e?: string;
  whd?: number;
  whc?: number;
  nds?: number;
  rc?: number;
  te?: number;
  tc?: number;
  so?: number;
  h?: number;
  ts?: number;
  ce?: number;
  ph?: number;
  nn?: number;
  pp?: number;
  kk?: number;
  sat?: number;
  d?: number;
  led?: string;
  modo?: SmartIrrMode;
  ep?: number;
  he?: number;
  zona?: number;
  rh?: number;
  rmax?: number;
  prox?: number;
  al?: number;
  seq?: number;
  nreg?: number;
  cap?: number;
  arr?: number;
}

export interface SmartIrrLiveSample {
  at: number;
  humidity: number | null;
  soilTemp: number | null;
  voltage: number | null;
}

export interface SmartIrrConfig {
  modo: SmartIrrMode;
  h1: string; // HH:MM or ''
  h2: string;
  h3: string;
  h4: string;
  dg: number; // Germination pulse (5-600s)
  hon: number; // Auto start humidity threshold (1-99%)
  hoff: number; // Auto stop humidity threshold (1-99%)
  da: number; // Auto pulse (5-600s)
  rem: number; // Wait between pulses (1-120 min)
  max: number; // Daily pump max (30-7200s)
  vi: string; // Auto window start HH:MM
  vf: string; // Auto window end HH:MM
  log: number; // Periodic log interval (1-60 min)
  den: number; // Dense log duration after irrigation (0-240 min)
  ciclo: number; // Pump PWM duty cycle (5-100%)
  zona: number; // Timezone offset in minutes
}

export type SmartIrrRecord = Partial<Record<SmartIrrCsvColumn, number | null>> & {
  seq: number;
};

export const DEFAULT_SMARTIRR_CONFIG: SmartIrrConfig = {
  modo: 'GERMINACION',
  h1: '07:00',
  h2: '12:00',
  h3: '16:00',
  h4: '',
  dg: 60,
  hon: 25,
  hoff: 35,
  da: 60,
  rem: 10,
  max: 900,
  vi: '06:00',
  vf: '18:00',
  log: 5,
  den: 60,
  ciclo: 20,
  zona: -300,
};

export const SMARTIRR_LIMITS = {
  manualDuration: { min: 1, max: 600 },
  pulse: { min: 5, max: 600 },
  humidity: { min: 1, max: 99 },
  waitMinutes: { min: 1, max: 120 },
  dailyMax: { min: 30, max: 7200 },
} as const;
