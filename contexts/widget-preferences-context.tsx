import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getDeviceLocale, translate } from '@/i18n';

export interface WidgetItem {
  id: string;
  title: string;
  enabled: boolean;
  size: 'small' | 'large';
}

export interface GardenPreferences {
  plantName: string;
  plantSpecies: string;
  plantImage: string;
  dashboardWidgets: WidgetItem[];
  historyWidgets: WidgetItem[];
}

const STORAGE_KEY = 'garden-widget-preferences-v1';

const ALLOWED_DASHBOARD_WIDGET_IDS = new Set([
  'plant',
  'hydration',
  'light',
  'temperature',
  'humidity',
  'panelBattery',
  'careTip',
  'environment',
]);

function buildDefaultPreferences(): GardenPreferences {
  const locale = getDeviceLocale();
  return {
    plantName: translate(locale, 'plantCard.defaultName'),
    plantSpecies: translate(locale, 'plantCard.defaultSpecies'),
    plantImage: 'garden',
    dashboardWidgets: [
      { id: 'plant', title: translate(locale, 'widgets.titles.plant'), enabled: true, size: 'large' },
      { id: 'hydration', title: translate(locale, 'widgets.titles.hydration'), enabled: true, size: 'small' },
      { id: 'light', title: translate(locale, 'widgets.titles.light'), enabled: true, size: 'small' },
      { id: 'temperature', title: translate(locale, 'widgets.titles.temperature'), enabled: true, size: 'small' },
      { id: 'humidity', title: translate(locale, 'widgets.titles.humidity'), enabled: true, size: 'small' },
      { id: 'panelBattery', title: translate(locale, 'widgets.titles.panelBattery'), enabled: true, size: 'small' },
      { id: 'careTip', title: translate(locale, 'widgets.titles.careTip'), enabled: false, size: 'large' },
      { id: 'environment', title: translate(locale, 'widgets.titles.environment'), enabled: false, size: 'small' },
    ],
    historyWidgets: [
      { id: 'plant', title: translate(locale, 'widgets.titles.plant'), enabled: true, size: 'large' },
      { id: 'growthChart', title: 'Growth Index', enabled: true, size: 'large' },
      { id: 'growthIndex', title: 'Growth Summary', enabled: true, size: 'large' },
      { id: 'summary', title: 'Summary', enabled: true, size: 'large' },
      { id: 'careTip', title: translate(locale, 'widgets.titles.careTip'), enabled: false, size: 'large' },
      { id: 'environment', title: translate(locale, 'widgets.titles.environment'), enabled: false, size: 'large' },
      { id: 'events', title: 'Events', enabled: false, size: 'large' },
    ],
  };
}

export const DEFAULT_PREFERENCES: GardenPreferences = buildDefaultPreferences();

function mergeWidgets(
  saved: unknown,
  defaults: WidgetItem[],
  limit: number,
  allowedIds?: Set<string>,
): WidgetItem[] {
  const savedWidgets: unknown[] = Array.isArray(saved) ? saved : [];
  const merged = defaults.map((defaultWidget) => {
    const stored = savedWidgets.find(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && 'id' in item && item.id === defaultWidget.id,
    );
    return {
      ...defaultWidget,
      title: defaultWidget.title,
      enabled: typeof stored?.enabled === 'boolean' ? stored.enabled : defaultWidget.enabled,
      size: stored?.size === 'small' || stored?.size === 'large' ? stored.size : defaultWidget.size,
    };
  });

  savedWidgets.forEach((item) => {
    if (
      typeof item === 'object' &&
      item !== null &&
      'id' in item &&
      typeof item.id === 'string' &&
      (!allowedIds || allowedIds.has(item.id)) &&
      !defaults.some((widget) => widget.id === item.id)
    ) {
      const customWidget = item as Record<string, unknown>;
      if (
        typeof customWidget.title === 'string' &&
        typeof customWidget.enabled === 'boolean' &&
        (customWidget.size === 'small' || customWidget.size === 'large')
      ) {
        merged.push({
          id: item.id,
          title: customWidget.title,
          enabled: customWidget.enabled,
          size: customWidget.size,
        });
      }
    }
  });

  const sorted = merged.sort((first, second) => {
    const firstIndex = savedWidgets.findIndex(
      (item) => typeof item === 'object' && item !== null && 'id' in item && item.id === first.id,
    );
    const secondIndex = savedWidgets.findIndex(
      (item) => typeof item === 'object' && item !== null && 'id' in item && item.id === second.id,
    );
    if (firstIndex < 0 && secondIndex < 0) return 0;
    if (firstIndex < 0) return 1;
    if (secondIndex < 0) return -1;
    return firstIndex - secondIndex;
  });

  let enabledCount = 0;
  return sorted.map((widget) => {
    if (!widget.enabled) return widget;
    enabledCount += 1;
    return enabledCount <= limit ? widget : { ...widget, enabled: false };
  });
}

function mergePreferences(saved: unknown): GardenPreferences {
  const defaults = buildDefaultPreferences();
  if (typeof saved !== 'object' || saved === null) return defaults;
  const value = saved as Partial<GardenPreferences>;

  return {
    plantName: typeof value.plantName === 'string' ? value.plantName : defaults.plantName,
    plantSpecies: typeof value.plantSpecies === 'string' ? value.plantSpecies : defaults.plantSpecies,
    plantImage: typeof value.plantImage === 'string' ? value.plantImage : defaults.plantImage,
    dashboardWidgets: mergeWidgets(
      value.dashboardWidgets,
      defaults.dashboardWidgets,
      8,
      ALLOWED_DASHBOARD_WIDGET_IDS,
    ),
    historyWidgets: mergeWidgets(value.historyWidgets, defaults.historyWidgets, 4),
  };
}

interface WidgetPreferencesContextValue {
  preferences: GardenPreferences;
  isLoaded: boolean;
  loadError: string | null;
  savePreferences: (preferences: GardenPreferences) => Promise<void>;
}

const WidgetPreferencesContext = createContext<WidgetPreferencesContextValue | null>(null);

export function WidgetPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferences] = useState<GardenPreferences>(() => buildDefaultPreferences());
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadPreferences = async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (active && stored) setPreferences(mergePreferences(JSON.parse(stored)));
      } catch (error) {
        console.warn('[WidgetPreferences] Failed to load saved preferences:', error);
        if (active) setLoadError(translate(getDeviceLocale(), 'plantSettings.loadError'));
      } finally {
        if (active) setIsLoaded(true);
      }
    };

    void loadPreferences();
    return () => {
      active = false;
    };
  }, []);

  const savePreferences = useCallback(async (nextPreferences: GardenPreferences) => {
    const normalized = mergePreferences(nextPreferences);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    setPreferences(normalized);
    setLoadError(null);
  }, []);

  const value = useMemo(
    () => ({ preferences, isLoaded, loadError, savePreferences }),
    [preferences, isLoaded, loadError, savePreferences],
  );

  return <WidgetPreferencesContext.Provider value={value}>{children}</WidgetPreferencesContext.Provider>;
}

export function useWidgetPreferences() {
  const context = useContext(WidgetPreferencesContext);
  if (!context) {
    throw new Error('useWidgetPreferences must be used within a WidgetPreferencesProvider.');
  }
  return context;
}
