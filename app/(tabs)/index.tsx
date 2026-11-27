import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DashboardMetricCard } from '@/components/DashboardMetricCard';
import { EditableWidget, WidgetBounds } from '@/components/EditableWidget';
import { PlantHealthCard } from '@/components/PlantHealthCard';
import { PlantSettingsPanel } from '@/components/PlantSettingsPanel';
import { ThemedText } from '@/components/themed-text';
import { WidgetActionSheet } from '@/components/WidgetActionSheet';
import { EcoColors } from '@/constants/theme';
import { useSensorContext } from '@/contexts/sensor-context';
import { useWidgetPreferences, WidgetItem } from '@/contexts/widget-preferences-context';
import { useTranslation } from '@/i18n';

const MAX_DASHBOARD_WIDGETS = 8;

export default function DashboardScreen() {
  const insets = useSafeAreaInsets();
  const { t, strings } = useTranslation();
  const { metrics, connectionStatus } = useSensorContext();
  const { preferences, savePreferences } = useWidgetPreferences();

  const [positionVersion, setPositionVersion] = useState(0);
  const [dragOrder, setDragOrder] = useState<WidgetItem[] | null>(null);
  const [isWidgetSheetOpen, setIsWidgetSheetOpen] = useState(false);
  const [isPlantPanelOpen, setIsPlantPanelOpen] = useState(false);
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);

  const widgets = dragOrder ?? preferences.dashboardWidgets;
  const widgetBounds = useRef<Record<string, WidgetBounds>>({});
  const lastDropTarget = useRef<string | null>(null);
  const widgetsRef = useRef(widgets);

  useEffect(() => {
    widgetsRef.current = widgets;
  }, [widgets]);

  const persistWidgets = async (nextWidgets: WidgetItem[]) => {
    try {
      await savePreferences({ ...preferences, dashboardWidgets: nextWidgets });
    } catch (error) {
      console.warn('[Dashboard] Failed to save widgets:', error);
      Alert.alert(strings.dashboard.saveWidgetsErrorTitle, strings.dashboard.saveWidgetsErrorBody);
    } finally {
      setDragOrder(null);
    }
  };

  const handleWidgetDrag = (id: string, x: number, y: number) => {
    if (id === 'plant') return null;
    const enabledIds = new Set(
      widgetsRef.current
        .filter((widget) => widget.enabled && widget.id !== 'plant')
        .map((widget) => widget.id),
    );
    const target = Object.entries(widgetBounds.current).find(
      ([targetId, bounds]) =>
        targetId !== id &&
        enabledIds.has(targetId) &&
        x >= bounds.x + bounds.width * 0.25 &&
        x <= bounds.x + bounds.width * 0.75 &&
        y >= bounds.y + bounds.height * 0.25 &&
        y <= bounds.y + bounds.height * 0.75,
    );
    if (!target || lastDropTarget.current === target[0]) return null;

    const sourceIndex = widgetsRef.current.findIndex((widget) => widget.id === id);
    const targetIndex = widgetsRef.current.findIndex((widget) => widget.id === target[0]);
    if (sourceIndex < 0 || targetIndex < 0) return null;
    const sourceBounds = widgetBounds.current[id];
    const targetBounds = widgetBounds.current[target[0]];
    if (!sourceBounds || !targetBounds) return null;

    lastDropTarget.current = target[0];
    const next = [...widgetsRef.current];
    [next[sourceIndex], next[targetIndex]] = [next[targetIndex], next[sourceIndex]];
    widgetBounds.current[id] = targetBounds;
    widgetBounds.current[target[0]] = sourceBounds;
    widgetsRef.current = next;
    setDragOrder(next);

    return {
      layoutDeltaX: targetBounds.x + targetBounds.width / 2 - sourceBounds.x - sourceBounds.width / 2,
      layoutDeltaY: targetBounds.y + targetBounds.height / 2 - sourceBounds.y - sourceBounds.height / 2,
    };
  };

  const updateWidget = (id: string, updates: Partial<WidgetItem>) => {
    const next = widgetsRef.current.map((widget) =>
      widget.id === id ? { ...widget, ...updates } : widget,
    );
    widgetsRef.current = next;
    setDragOrder(next);
    void persistWidgets(next);
  };

  const moveWidget = (id: string, direction: 'up' | 'down') => {
    const current = widgetsRef.current;
    const activeIndexes = current.flatMap((widget, index) => (widget.enabled ? [index] : []));
    const currentPosition = activeIndexes.findIndex((index) => current[index].id === id);
    const targetPosition = currentPosition + (direction === 'up' ? -1 : 1);
    if (currentPosition < 0 || targetPosition < 0 || targetPosition >= activeIndexes.length) return;

    const next = [...current];
    const currentIndex = activeIndexes[currentPosition];
    const targetIndex = activeIndexes[targetPosition];
    [next[currentIndex], next[targetIndex]] = [next[targetIndex], next[currentIndex]];
    widgetsRef.current = next;
    setDragOrder(next);
    void persistWidgets(next);
  };

  const addWidget = (id: string) => {
    const count = widgetsRef.current.filter((widget) => widget.enabled).length;
    if (count >= MAX_DASHBOARD_WIDGETS) {
      Alert.alert(
        strings.dashboard.widgetLimitTitle,
        t('dashboard.widgetLimitBody', { max: MAX_DASHBOARD_WIDGETS }),
      );
      return;
    }
    updateWidget(id, { enabled: true });
  };

  const getWidgetTitle = (widget: WidgetItem) => {
    const key = `widgets.titles.${widget.id}`;
    const translated = t(key);
    return translated === key ? widget.title : translated;
  };

  const metricValues = {
    hydration: metrics?.hydration ?? 68,
    light: metrics?.light ?? 1200,
    temp: metrics?.temp ?? 24,
    humidity: metrics?.humidity ?? 52,
    batPanel: metrics?.batPanel ?? 92,
  };

  const renderWidget = (widget: WidgetItem) => {
    const title = getWidgetTitle(widget);

    const metricCards: Record<string, React.ReactNode> = {
      hydration: (
        <DashboardMetricCard
          icon="water-drop"
          title={title}
          value={`${metricValues.hydration}%`}
          color={EcoColors.primary}
          backgroundColor={EcoColors.surfaceContainerLow}
        />
      ),
      light: (
        <DashboardMetricCard
          icon="light-mode"
          title={title}
          value={`${(metricValues.light / 1000).toFixed(1)}k`}
          detail={strings.dashboard.lightOptimalDetail}
          color={EcoColors.tertiary}
          backgroundColor={EcoColors.surfaceContainerHighest}
        />
      ),
      temperature: (
        <DashboardMetricCard
          icon="thermostat"
          title={title}
          value={`${metricValues.temp}°C`}
          color={EcoColors.error}
          backgroundColor={EcoColors.surfaceContainerHigh}
        />
      ),
      humidity: (
        <DashboardMetricCard
          icon="waves"
          title={title}
          value={`${metricValues.humidity}%`}
          color={EcoColors.secondary}
          backgroundColor={EcoColors.surfaceContainer}
        />
      ),
      panelBattery: (
        <DashboardMetricCard
          icon="solar-power"
          title={title}
          value={`${metricValues.batPanel}%`}
          color={EcoColors.primary}
          backgroundColor={EcoColors.surfaceContainerLow}
        />
      ),
    };

    let content: React.ReactNode;
    if (widget.id === 'plant') {
      content = (
        <PlantHealthCard
          plantName={preferences.plantName}
          plantSpecies={preferences.plantSpecies}
          plantImage={preferences.plantImage}
          widgetTitle={title}
          compact={widget.size === 'small'}
        />
      );
    } else if (metricCards[widget.id]) {
      content = metricCards[widget.id];
    } else if (widget.id === 'environment') {
      content = (
        <DashboardMetricCard
          icon="air"
          title={title}
          value={`${metricValues.temp}°C`}
          detail={t('dashboard.environmentDetail', { humidity: metricValues.humidity })}
          color={EcoColors.secondary}
          backgroundColor="#e5efeb"
        />
      );
    } else if (widget.id === 'careTip') {
      content = (
        <View style={[styles.tipCard, widget.size === 'small' && styles.compactTipCard]}>
          <MaterialIcons name="lightbulb" size={24} color={EcoColors.primary} />
          <View style={styles.tipContent}>
            <ThemedText style={styles.tipTitle}>{title}</ThemedText>
            <ThemedText style={styles.tipDescription}>
              {metricValues.hydration < 40
                ? strings.dashboard.careTipLow
                : strings.dashboard.careTipOk}
            </ThemedText>
          </View>
        </View>
      );
    } else {
      return null;
    }

    return (
      <EditableWidget
        key={widget.id}
        widget={widget}
        positionVersion={positionVersion}
        style={[styles.widget, widget.size === 'large' ? styles.fullWidth : styles.halfWidth]}
        onPosition={(id, bounds) => {
          widgetBounds.current[id] = bounds;
        }}
        onDrag={handleWidgetDrag}
        onLongPress={(selected) => {
          setSelectedWidgetId(selected.id);
          setIsWidgetSheetOpen(true);
        }}
        onDragEnd={() => {
          lastDropTarget.current = null;
          void persistWidgets(widgetsRef.current);
        }}
      >
        {content}
      </EditableWidget>
    );
  };

  const enabledWidgets = widgets.filter((widget) => widget.enabled);
  const plantWidget = enabledWidgets.find((widget) => widget.id === 'plant');
  const metricWidgets = enabledWidgets.filter((widget) => widget.id !== 'plant');

  return (
    <View style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.topBar}>
        <View style={styles.headerContent}>
          <ThemedText style={styles.headerTitle}>{strings.appName}</ThemedText>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => router.push('/settings')}
              accessibilityLabel={strings.dashboard.connectSensorsA11y}
            >
              <MaterialIcons
                name={connectionStatus === 'connected' ? 'bluetooth-connected' : 'bluetooth-disabled'}
                size={22}
                color={connectionStatus === 'connected' ? EcoColors.primary : EcoColors.outline}
              />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconButton}
              onPress={() => setIsPlantPanelOpen(true)}
              accessibilityLabel={strings.dashboard.editPlantA11y}
            >
              <MaterialIcons name="edit" size={22} color={EcoColors.primary} />
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={100}
        onScrollEndDrag={() => setPositionVersion((version) => version + 1)}
        onMomentumScrollEnd={() => setPositionVersion((version) => version + 1)}
      >
        {plantWidget && <View style={styles.plantWidgetSection}>{renderWidget(plantWidget)}</View>}

        <View style={styles.metricsSectionHeader}>
          <View style={styles.metricsTitleWrap}>
            <ThemedText type="labelSmall" style={styles.sectionLabel}>
              {strings.dashboard.realTimeMetricsEyebrow}
            </ThemedText>
            <ThemedText type="headlineLarge" style={styles.sectionTitle}>
              {strings.dashboard.realTimeMetricsTitle}
            </ThemedText>
          </View>
          <TouchableOpacity
            style={styles.customizeButton}
            onPress={() => {
              setSelectedWidgetId(null);
              setIsWidgetSheetOpen(true);
            }}
            accessibilityLabel={strings.dashboard.customizeWidgetsA11y}
          >
            <MaterialIcons name="dashboard-customize" size={18} color={EcoColors.primary} />
            <ThemedText style={styles.customizeButtonText}>
              {strings.dashboard.customizeWidgetsLabel}
            </ThemedText>
          </TouchableOpacity>
        </View>

        <View style={styles.widgetsContainer}>{metricWidgets.map(renderWidget)}</View>
      </ScrollView>

      <TouchableOpacity
        activeOpacity={0.85}
        style={[styles.fab, { bottom: Math.max(insets.bottom, 16) + 90 }]}
        accessibilityLabel={strings.dashboard.waterNowA11y}
      >
        <LinearGradient
          colors={[EcoColors.primary, '#3a7b3a']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.fabGradient}
        >
          <MaterialIcons name="water-drop" size={20} color="white" />
          <ThemedText style={styles.fabText}>{strings.dashboard.waterNow}</ThemedText>
        </LinearGradient>
      </TouchableOpacity>

      <WidgetActionSheet
        visible={isWidgetSheetOpen}
        selectedWidget={widgets.find((widget) => widget.id === selectedWidgetId) ?? null}
        activeWidgets={enabledWidgets}
        availableWidgets={widgets.filter((widget) => !widget.enabled)}
        activeWidgetCount={enabledWidgets.length}
        maxWidgets={MAX_DASHBOARD_WIDGETS}
        onClose={() => setIsWidgetSheetOpen(false)}
        onAdd={addWidget}
        onMove={moveWidget}
        onToggleSize={(id) => {
          const widget = widgetsRef.current.find((item) => item.id === id);
          if (widget) updateWidget(id, { size: widget.size === 'large' ? 'small' : 'large' });
        }}
        onRemove={(id) => updateWidget(id, { enabled: false })}
      />

      <PlantSettingsPanel
        visible={isPlantPanelOpen}
        onClose={() => setIsPlantPanelOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: EcoColors.background,
  },
  topBar: {
    backgroundColor: '#eff6e7',
    zIndex: 10,
  },
  headerContent: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 6,
  },
  headerTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 22,
    color: EcoColors.primary,
    letterSpacing: -0.8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(112, 122, 108, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 160,
  },
  plantWidgetSection: {
    marginBottom: 8,
  },
  metricsSectionHeader: {
    marginTop: 28,
    marginBottom: 20,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  metricsTitleWrap: {
    flex: 1,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    color: '#707a6c',
  },
  sectionTitle: {
    fontWeight: '800',
    color: '#171d14',
    letterSpacing: -0.5,
    marginTop: 4,
  },
  customizeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  customizeButtonText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
  },
  widgetsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  halfWidth: {
    width: '48%',
  },
  widget: {
    marginBottom: 8,
  },
  fullWidth: {
    width: '100%',
  },
  tipCard: {
    minHeight: 110,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    padding: 20,
    borderRadius: 24,
    backgroundColor: '#eff6e7',
  },
  compactTipCard: {
    minHeight: 110,
    padding: 12,
    gap: 8,
  },
  tipContent: {
    flex: 1,
  },
  tipTitle: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 16,
    color: '#171d14',
    marginBottom: 6,
  },
  tipDescription: {
    color: '#40493d',
    fontSize: 13,
    lineHeight: 19,
  },
  fab: {
    position: 'absolute',
    bottom: 110,
    right: 24,
    zIndex: 50,
    borderRadius: 24,
    shadowColor: '#206223',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  fabGradient: {
    height: 60,
    paddingHorizontal: 24,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  fabText: {
    color: 'white',
    fontFamily: 'Manrope_700Bold',
    fontSize: 14,
    letterSpacing: 0.5,
  },
});
