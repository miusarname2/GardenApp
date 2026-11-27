import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AgentMessage } from './types';

const HISTORY_STORAGE_KEY = 'dtessa-ai-agent-history-v1';
const USAGE_STORAGE_KEY = 'dtessa-ai-agent-usage-v1';
const MAX_STORED_MESSAGES = 60;
const MAX_LLM_CONTEXT_MESSAGES = 12;
export const DAILY_TURN_LIMIT = 40;

export interface DailyUsageState {
  date: string;
  count: number;
}

function getTodayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function loadAgentHistory(): Promise<AgentMessage[]> {
  try {
    const raw = await AsyncStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-MAX_STORED_MESSAGES);
  } catch (err) {
    console.warn('[AgentMemory] Failed to load history:', err);
    return [];
  }
}

export async function saveAgentHistory(messages: AgentMessage[]): Promise<void> {
  try {
    const trimmed = messages.slice(-MAX_STORED_MESSAGES);
    await AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
  } catch (err) {
    console.warn('[AgentMemory] Failed to save history:', err);
  }
}

export async function clearAgentHistory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch (err) {
    console.warn('[AgentMemory] Failed to clear history:', err);
  }
}

export function buildBoundedContextHistory(messages: AgentMessage[]): AgentMessage[] {
  return messages
    .filter((m) => !m.isError && m.text.trim().length > 0)
    .slice(-MAX_LLM_CONTEXT_MESSAGES);
}

export async function loadDailyUsage(): Promise<DailyUsageState> {
  const today = getTodayDateKey();
  try {
    const raw = await AsyncStorage.getItem(USAGE_STORAGE_KEY);
    if (!raw) return { date: today, count: 0 };
    const parsed = JSON.parse(raw) as DailyUsageState;
    if (parsed.date !== today || typeof parsed.count !== 'number') {
      return { date: today, count: 0 };
    }
    return parsed;
  } catch {
    return { date: today, count: 0 };
  }
}

export async function incrementDailyUsage(): Promise<DailyUsageState> {
  const current = await loadDailyUsage();
  const next: DailyUsageState = {
    date: getTodayDateKey(),
    count: current.count + 1,
  };
  try {
    await AsyncStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore persistence failure for usage counter
  }
  return next;
}
