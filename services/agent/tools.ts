import { SMARTIRR_LIMITS, SmartIrrConfig, SmartIrrMode } from '@/constants/smartirr';
import { translate } from '@/i18n';
import type {
  AgentActionBridge,
  AgentToolName,
  HardwareToolName,
  LlmFunctionDeclaration,
  PendingHardwareAction,
} from './types';

export const AGENT_TOOL_DECLARATIONS: LlmFunctionDeclaration[] = [
  {
    name: 'get_system_status',
    description:
      'Obtiene el estado general del sistema: planta actual, modo de riego activo, riego de hoy, máximo diario, próximo riego, último riego, hora de la tarjeta y estado de conectividad.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_soil_metrics',
    description:
      'Obtiene las métricas actuales del suelo y energía: humedad del suelo (%), temperatura actual (°C), hidratación, luz, estado de sonda RS485, CE, pH, NPK y voltaje/batería.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_irrigation_schedule',
    description:
      'Obtiene la programación actual de riegos de la tarjeta: horarios h1-h4, pulso de germinación, umbrales hon/hoff de modo automático, pulso automático, espera entre pulsos, máximo diario y ventana horaria.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_recent_readings',
    description:
      'Obtiene las últimas lecturas recientes en vivo y el resumen de registros sincronizados.',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: {
          type: 'INTEGER',
          description: 'Número de muestras recientes a consultar (1 a 20). Por defecto 8.',
        },
      },
    },
  },
  {
    name: 'analyze_plant_image',
    description:
      'Registra el contexto de análisis visual sobre la imagen o frame de cámara adjunto en este turno para diagnosticar hojas, plagas, sustrato o estado físico del dispositivo.',
    parameters: {
      type: 'OBJECT',
      properties: {
        focusArea: {
          type: 'STRING',
          description: 'Zona o síntoma observado (hojas, tallo, sustrato, controlador).',
        },
      },
    },
  },
  {
    name: 'start_irrigation',
    description:
      'Solicita iniciar un riego manual inmediato por una duración en segundos (1 a 600 s). Siempre requiere confirmación explícita del usuario en pantalla.',
    parameters: {
      type: 'OBJECT',
      properties: {
        durationSeconds: {
          type: 'INTEGER',
          description: 'Duración del riego en segundos (entre 1 y 600).',
        },
        litersHint: {
          type: 'NUMBER',
          description: 'Opcional: volumen aproximado en litros solicitado por el usuario para validar límites.',
        },
      },
      required: ['durationSeconds'],
    },
  },
  {
    name: 'stop_irrigation',
    description:
      'Solicita detener inmediatamente la bomba de riego. Siempre requiere confirmación explícita del usuario en pantalla.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'set_irrigation_mode',
    description:
      'Solicita cambiar el modo del controlador de riego (MANUAL, GERMINACION o AUTO). Siempre requiere confirmación explícita del usuario en pantalla.',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: {
          type: 'STRING',
          description: 'Modo destino del controlador.',
          enum: ['MANUAL', 'GERMINACION', 'AUTO'],
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'update_irrigation_schedule',
    description:
      'Solicita modificar parámetros de programación del controlador (horarios h1..h4 en HH:MM o "no", dg, hon, hoff, da, rem, max, vi, vf). Siempre requiere confirmación explícita en pantalla.',
    parameters: {
      type: 'OBJECT',
      properties: {
        h1: { type: 'STRING', description: 'Horario 1 en HH:MM o "no" para desactivar.' },
        h2: { type: 'STRING', description: 'Horario 2 en HH:MM o "no" para desactivar.' },
        h3: { type: 'STRING', description: 'Horario 3 en HH:MM o "no" para desactivar.' },
        h4: { type: 'STRING', description: 'Horario 4 en HH:MM o "no" para desactivar.' },
        dg: { type: 'INTEGER', description: 'Pulso en germinación en segundos (5-600).' },
        hon: { type: 'NUMBER', description: 'Humedad mínima para iniciar riego automático (1-99%).' },
        hoff: { type: 'NUMBER', description: 'Humedad objetivo para detener riego automático (1-99%).' },
        da: { type: 'INTEGER', description: 'Pulso en modo automático en segundos (5-600).' },
        rem: { type: 'INTEGER', description: 'Espera entre pulsos en minutos (1-120).' },
        max: { type: 'INTEGER', description: 'Máximo diario de bomba en segundos (30-7200).' },
        vi: { type: 'STRING', description: 'Inicio de ventana automática en HH:MM.' },
        vf: { type: 'STRING', description: 'Fin de ventana automática en HH:MM.' },
      },
    },
  },
];

const HARDWARE_TOOLS = new Set<HardwareToolName>([
  'start_irrigation',
  'stop_irrigation',
  'set_irrigation_mode',
  'update_irrigation_schedule',
]);

export function isHardwareTool(name: string): name is HardwareToolName {
  return HARDWARE_TOOLS.has(name as HardwareToolName);
}

export function executeReadTool(
  name: AgentToolName,
  args: Record<string, unknown>,
  bridge: AgentActionBridge,
): Record<string, unknown> {
  if (name === 'get_system_status') {
    const t = bridge.telemetry;
    return {
      plantName: bridge.plantName,
      plantSpecies: bridge.plantSpecies,
      connectionStatus: bridge.connectionStatus,
      isDemoMode: bridge.isMockData,
      hasControllerProtocol: bridge.hasControllerProtocol,
      mode: t.modo ?? bridge.config.modo,
      todayIrrigationSeconds: t.rh ?? null,
      dailyMaxSeconds: t.rmax ?? bridge.config.max,
      nextIrrigationInMinutes: t.prox ?? null,
      lastIrrigation: bridge.lastIrrigationText,
      boardEpochSeconds: t.ep ?? null,
      boardClockState: t.he ?? null,
      irrigationAlarmActive: Boolean(t.al),
      pumpDuty: t.d ?? null,
    };
  }

  if (name === 'get_soil_metrics') {
    const t = bridge.telemetry;
    const m = bridge.metrics;
    return {
      soilHumidityPct: t.h ?? m?.humidity ?? null,
      substrateHydrationPct: m?.hydration ?? null,
      soilTemperatureC: t.ts ?? m?.temp ?? null,
      ambientTemperatureC: t.te ?? null,
      lightLux: m?.light ?? null,
      panelBatteryPct: m?.batPanel ?? null,
      batteryVoltageV: t.v ?? null,
      rs485ProbeStatus: t.so == null ? 'unknown' : t.so === 1 ? 'ok' : 'no_response',
      ecUsCm: t.ce ?? null,
      ph: t.ph ?? null,
      npkMgKg:
        t.nn != null && t.pp != null && t.kk != null
          ? { n: t.nn, p: t.pp, k: t.kk }
          : null,
    };
  }

  if (name === 'get_irrigation_schedule') {
    return {
      ...bridge.config,
      recordsSynced: bridge.dataSummary.count,
      lastSyncAt: bridge.dataSummary.lastSyncAt,
    };
  }

  if (name === 'get_recent_readings') {
    const rawLimit = typeof args.limit === 'number' ? Math.round(args.limit) : 8;
    const limit = Math.max(1, Math.min(20, rawLimit));
    const samples = bridge.liveSamples.slice(-limit).map((sample) => ({
      atIso: new Date(sample.at).toISOString(),
      humidityPct: sample.humidity,
      soilTempC: sample.soilTemp,
      voltageV: sample.voltage,
    }));
    return {
      sampleCount: samples.length,
      samples,
      syncedSummary: bridge.dataSummary,
    };
  }

  if (name === 'analyze_plant_image') {
    return {
      status: 'image_attached_in_turn',
      plantName: bridge.plantName,
      plantSpecies: bridge.plantSpecies,
      focusArea: typeof args.focusArea === 'string' ? args.focusArea : 'general',
    };
  }

  return { error: `Unknown read tool: ${name}` };
}

function isValidTimeOrNo(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'no') return true;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed);
}

/**
 * Validates hardware tool arguments in code and constructs a PendingHardwareAction
 * for explicit UI confirmation. Never executes hardware mutations here.
 */
export function validateAndPrepareHardwareAction(
  toolName: HardwareToolName,
  args: Record<string, unknown>,
  bridge: AgentActionBridge,
): { ok: true; action: PendingHardwareAction } | { ok: false; errorMessage: string } {
  const locale = bridge.locale;
  const canControl =
    bridge.isMockData || (bridge.connectionStatus === 'connected' && bridge.hasControllerProtocol);

  if (!canControl) {
    return {
      ok: false,
      errorMessage: translate(locale, 'assistant.errors.deviceOfflineForAction'),
    };
  }

  if (toolName === 'start_irrigation') {
    const rawSeconds = Number(args.durationSeconds);
    const seconds = Math.round(rawSeconds);
    if (
      !Number.isFinite(rawSeconds) ||
      seconds < SMARTIRR_LIMITS.manualDuration.min ||
      seconds > SMARTIRR_LIMITS.manualDuration.max
    ) {
      return {
        ok: false,
        errorMessage: translate(locale, 'monitoring.irrigation.validation.durationRange', {
          min: SMARTIRR_LIMITS.manualDuration.min,
          max: SMARTIRR_LIMITS.manualDuration.max,
        }),
      };
    }

    const litersHint = args.litersHint != null ? Number(args.litersHint) : null;
    if (litersHint != null && (!Number.isFinite(litersHint) || litersHint <= 0 || litersHint > 20)) {
      return {
        ok: false,
        errorMessage: translate(locale, 'assistant.errors.invalidLitersRange'),
      };
    }

    const todaySec = bridge.telemetry.rh ?? 0;
    const maxDaily = bridge.telemetry.rmax ?? bridge.config.max;
    if (todaySec + seconds > maxDaily) {
      return {
        ok: false,
        errorMessage: translate(locale, 'assistant.errors.exceedsDailyMax', {
          remaining: Math.max(0, maxDaily - todaySec),
          max: maxDaily,
        }),
      };
    }

    return {
      ok: true,
      action: {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        toolName,
        args: { durationSeconds: seconds },
        title: translate(locale, 'assistant.actions.startIrrigationTitle'),
        summary: translate(locale, 'assistant.actions.startIrrigationSummary', { seconds }),
        details: [
          translate(locale, 'assistant.actions.detailDuration', { seconds }),
          translate(locale, 'assistant.actions.detailDailyUsage', {
            used: Math.round(todaySec),
            max: Math.round(maxDaily),
          }),
        ],
        status: 'pending',
      },
    };
  }

  if (toolName === 'stop_irrigation') {
    return {
      ok: true,
      action: {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        toolName,
        args: {},
        title: translate(locale, 'assistant.actions.stopIrrigationTitle'),
        summary: translate(locale, 'assistant.actions.stopIrrigationSummary'),
        details: [translate(locale, 'assistant.actions.detailImmediateStop')],
        status: 'pending',
      },
    };
  }

  if (toolName === 'set_irrigation_mode') {
    const mode = args.mode;
    if (mode !== 'MANUAL' && mode !== 'GERMINACION' && mode !== 'AUTO') {
      return {
        ok: false,
        errorMessage: translate(locale, 'assistant.errors.invalidMode'),
      };
    }
    const modeLabel = translate(locale, `monitoring.status.modes.${mode}`);
    return {
      ok: true,
      action: {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        toolName,
        args: { mode },
        title: translate(locale, 'assistant.actions.setModeTitle'),
        summary: translate(locale, 'assistant.actions.setModeSummary', { mode: modeLabel }),
        details: [translate(locale, 'assistant.actions.detailTargetMode', { mode: modeLabel })],
        status: 'pending',
      },
    };
  }

  // update_irrigation_schedule
  const nextConfig: SmartIrrConfig = { ...bridge.config };
  const changedDetails: string[] = [];

  const timeFields: ('h1' | 'h2' | 'h3' | 'h4' | 'vi' | 'vf')[] = ['h1', 'h2', 'h3', 'h4', 'vi', 'vf'];
  for (const field of timeFields) {
    if (args[field] !== undefined) {
      if (!isValidTimeOrNo(args[field])) {
        return {
          ok: false,
          errorMessage: translate(locale, 'assistant.errors.invalidTimeFormat', { field }),
        };
      }
      const raw = String(args[field]).trim();
      const normalized = raw.toLowerCase() === 'no' ? '' : raw;
      if ((field === 'vi' || field === 'vf') && normalized === '') {
        return {
          ok: false,
          errorMessage: translate(locale, 'assistant.errors.invalidTimeFormat', { field }),
        };
      }
      nextConfig[field] = normalized;
      changedDetails.push(`${field.toUpperCase()}: ${normalized || translate(locale, 'monitoring.irrigation.scheduleUnset')}`);
    }
  }

  if (args.dg !== undefined) {
    const dg = Math.round(Number(args.dg));
    if (!Number.isFinite(dg) || dg < SMARTIRR_LIMITS.pulse.min || dg > SMARTIRR_LIMITS.pulse.max) {
      return {
        ok: false,
        errorMessage: translate(locale, 'monitoring.irrigation.validation.pulseRange', SMARTIRR_LIMITS.pulse),
      };
    }
    nextConfig.dg = dg;
    changedDetails.push(`dg: ${dg} s`);
  }

  if (args.da !== undefined) {
    const da = Math.round(Number(args.da));
    if (!Number.isFinite(da) || da < SMARTIRR_LIMITS.pulse.min || da > SMARTIRR_LIMITS.pulse.max) {
      return {
        ok: false,
        errorMessage: translate(locale, 'monitoring.irrigation.validation.pulseRange', SMARTIRR_LIMITS.pulse),
      };
    }
    nextConfig.da = da;
    changedDetails.push(`da: ${da} s`);
  }

  if (args.hon !== undefined) {
    const hon = Number(args.hon);
    if (!Number.isFinite(hon) || hon < SMARTIRR_LIMITS.humidity.min || hon > SMARTIRR_LIMITS.humidity.max) {
      return {
        ok: false,
        errorMessage: translate(locale, 'monitoring.irrigation.validation.humidityRange', SMARTIRR_LIMITS.humidity),
      };
    }
    nextConfig.hon = Number(hon.toFixed(1));
    changedDetails.push(`hon: ${nextConfig.hon}%`);
  }

  if (args.hoff !== undefined) {
    const hoff = Number(args.hoff);
    if (!Number.isFinite(hoff) || hoff < SMARTIRR_LIMITS.humidity.min || hoff > SMARTIRR_LIMITS.humidity.max) {
      return {
        ok: false,
        errorMessage: translate(locale, 'monitoring.irrigation.validation.humidityRange', SMARTIRR_LIMITS.humidity),
      };
    }
    nextConfig.hoff = Number(hoff.toFixed(1));
    changedDetails.push(`hoff: ${nextConfig.hoff}%`);
  }

  if (nextConfig.hoff <= nextConfig.hon) {
    return {
      ok: false,
      errorMessage: translate(locale, 'monitoring.irrigation.validation.humidityOrder'),
    };
  }

  if (args.rem !== undefined) {
    const rem = Math.round(Number(args.rem));
    if (!Number.isFinite(rem) || rem < SMARTIRR_LIMITS.waitMinutes.min || rem > SMARTIRR_LIMITS.waitMinutes.max) {
      return {
        ok: false,
        errorMessage: translate(locale, 'monitoring.irrigation.validation.waitRange', SMARTIRR_LIMITS.waitMinutes),
      };
    }
    nextConfig.rem = rem;
    changedDetails.push(`rem: ${rem} min`);
  }

  if (args.max !== undefined) {
    const max = Math.round(Number(args.max));
    if (!Number.isFinite(max) || max < SMARTIRR_LIMITS.dailyMax.min || max > SMARTIRR_LIMITS.dailyMax.max) {
      return {
        ok: false,
        errorMessage: translate(locale, 'monitoring.irrigation.validation.dailyMaxRange', SMARTIRR_LIMITS.dailyMax),
      };
    }
    nextConfig.max = max;
    changedDetails.push(`max: ${max} s`);
  }

  if (changedDetails.length === 0) {
    return {
      ok: false,
      errorMessage: translate(locale, 'monitoring.irrigation.noChanges'),
    };
  }

  return {
    ok: true,
    action: {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      toolName,
      args: nextConfig as unknown as Record<string, unknown>,
      title: translate(locale, 'assistant.actions.updateScheduleTitle'),
      summary: translate(locale, 'assistant.actions.updateScheduleSummary'),
      details: changedDetails,
      status: 'pending',
    },
  };
}

/**
 * Executes a hardware action ONLY AFTER explicit UI confirmation.
 */
export async function executeConfirmedHardwareAction(
  action: PendingHardwareAction,
  bridge: AgentActionBridge,
): Promise<{ ok: boolean; message: string }> {
  const canControl =
    bridge.isMockData || (bridge.connectionStatus === 'connected' && bridge.hasControllerProtocol);
  if (!canControl) {
    return {
      ok: false,
      message: translate(bridge.locale, 'assistant.errors.deviceOfflineForAction'),
    };
  }

  if (action.toolName === 'start_irrigation') {
    const seconds = Math.round(Number(action.args.durationSeconds));
    if (
      !Number.isFinite(seconds) ||
      seconds < SMARTIRR_LIMITS.manualDuration.min ||
      seconds > SMARTIRR_LIMITS.manualDuration.max
    ) {
      return {
        ok: false,
        message: translate(bridge.locale, 'monitoring.irrigation.validation.durationRange', {
          min: SMARTIRR_LIMITS.manualDuration.min,
          max: SMARTIRR_LIMITS.manualDuration.max,
        }),
      };
    }
    return bridge.startManualWatering(seconds);
  }

  if (action.toolName === 'stop_irrigation') {
    return bridge.stopWatering();
  }

  if (action.toolName === 'set_irrigation_mode') {
    const mode = action.args.mode as SmartIrrMode;
    if (mode !== 'MANUAL' && mode !== 'GERMINACION' && mode !== 'AUTO') {
      return { ok: false, message: translate(bridge.locale, 'assistant.errors.invalidMode') };
    }
    return bridge.setMode(mode);
  }

  if (action.toolName === 'update_irrigation_schedule') {
    const nextConfig = action.args as unknown as SmartIrrConfig;
    return bridge.saveConfig(nextConfig);
  }

  return { ok: false, message: translate(bridge.locale, 'monitoring.irrigation.errors.commandFailed') };
}
