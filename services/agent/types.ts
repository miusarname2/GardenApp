import type { SmartIrrConfig, SmartIrrMode, SmartIrrTelemetry } from '@/constants/smartirr';
import type { ConnectionStatus, SensorMetrics } from '@/constants/ble';
import type { SmartIrrDataSummary, SmartIrrSyncState } from '@/contexts/smartirr-context';
import type { SupportedLocale } from '@/i18n';

export type AgentMode = 'chat' | 'live';

export type AgentMessageSource = 'chat' | 'live';

export type HardwareToolName =
  | 'start_irrigation'
  | 'stop_irrigation'
  | 'set_irrigation_mode'
  | 'update_irrigation_schedule';

export type ReadToolName =
  | 'get_system_status'
  | 'get_soil_metrics'
  | 'get_irrigation_schedule'
  | 'get_recent_readings'
  | 'analyze_plant_image';

export type AgentToolName = HardwareToolName | ReadToolName;

export interface PendingHardwareAction {
  id: string;
  toolName: HardwareToolName;
  args: Record<string, unknown>;
  title: string;
  summary: string;
  details: string[];
  status: 'pending' | 'executing' | 'confirmed' | 'cancelled' | 'failed';
  resultMessage?: string;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageUri?: string;
  source: AgentMessageSource;
  createdAt: string;
  toolNames?: AgentToolName[];
  isError?: boolean;
}

export interface LlmFunctionDeclaration {
  name: AgentToolName;
  description: string;
  parameters: {
    type: 'OBJECT';
    properties: Record<
      string,
      {
        type: 'STRING' | 'NUMBER' | 'INTEGER' | 'BOOLEAN';
        description: string;
        enum?: string[];
      }
    >;
    required?: string[];
  };
}

export interface AgentActionBridge {
  locale: SupportedLocale;
  plantName: string;
  plantSpecies: string;
  connectionStatus: ConnectionStatus;
  isMockData: boolean;
  hasControllerProtocol: boolean;
  metrics: SensorMetrics | null;
  telemetry: SmartIrrTelemetry;
  config: SmartIrrConfig;
  liveSamples: { at: number; humidity: number | null; soilTemp: number | null; voltage: number | null }[];
  dataSummary: SmartIrrDataSummary;
  syncState: SmartIrrSyncState;
  lastIrrigationText: string | null;
  setMode: (mode: SmartIrrMode) => Promise<{ ok: boolean; message: string }>;
  startManualWatering: (seconds: number) => Promise<{ ok: boolean; message: string }>;
  stopWatering: () => Promise<{ ok: boolean; message: string }>;
  saveConfig: (nextConfig: SmartIrrConfig) => Promise<{ ok: boolean; message: string }>;
}

export interface AgentTurnInput {
  text?: string;
  imageUri?: string;
  audioBase64?: string;
  audioMimeType?: string;
  source: AgentMessageSource;
  history: AgentMessage[];
  bridge: AgentActionBridge;
  signal?: AbortSignal;
}

export interface PendingToolContinuation {
  conversation: {
    role: 'user' | 'assistant' | 'tool';
    content?: string;
    tool_calls?: { id: string; name: AgentToolName; arguments: Record<string, unknown> }[];
    tool_call_id?: string;
    name?: AgentToolName;
  }[];
  pendingCallId: string;
  pendingToolName: HardwareToolName;
  usedTools: AgentToolName[];
  locale: SupportedLocale;
}

export interface AgentTurnResult {
  userTranscript?: string;
  assistantText: string;
  usedTools: AgentToolName[];
  pendingAction?: PendingHardwareAction;
  continuation?: PendingToolContinuation;
  errorCode?: 'NO_PROXY' | 'OFFLINE' | 'RATE_LIMIT' | 'BLOCKED' | 'PAYLOAD_TOO_LARGE' | 'UNKNOWN';
}
