import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DataSubView } from '@/components/monitoring/DataSubView';
import { IrrigationSubView } from '@/components/monitoring/IrrigationSubView';
import { StatusSubView } from '@/components/monitoring/StatusSubView';
import { ThemedText } from '@/components/themed-text';
import { SmartIrrSubTab } from '@/constants/smartirr';
import { EcoColors } from '@/constants/theme';
import { useSensorContext } from '@/contexts/sensor-context';
import { useTranslation } from '@/i18n';

const SUBTABS: SmartIrrSubTab[] = ['status', 'irrigation', 'data'];

export default function MonitoringScreen() {
  const { strings } = useTranslation();
  const { connectionStatus, isMockData } = useSensorContext();
  const [activeSubtab, setActiveSubtab] = useState<SmartIrrSubTab>('status');

  const statusDotColor = isMockData
    ? EcoColors.tertiary
    : connectionStatus === 'connected'
      ? '#4CAF50'
      : connectionStatus === 'connecting'
        ? '#FFC107'
        : EcoColors.error;

  return (
    <View style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.topBar}>
        <View style={styles.headerContent}>
          <View style={styles.headerLeft}>
            <ThemedText style={styles.headerTitle}>{strings.appName}</ThemedText>
            <ThemedText style={styles.headerSubtitle}>{strings.monitoring.title}</ThemedText>
          </View>
          <TouchableOpacity
            style={styles.bleButton}
            onPress={() => router.push('/settings')}
            accessibilityLabel={strings.dashboard.connectSensorsA11y}
          >
            <View style={[styles.bleDot, { backgroundColor: statusDotColor }]} />
            <MaterialIcons
              name={connectionStatus === 'connected' ? 'bluetooth-connected' : 'bluetooth'}
              size={20}
              color={connectionStatus === 'connected' ? EcoColors.primary : EcoColors.outline}
            />
          </TouchableOpacity>
        </View>

        {/* Sub-navigation segmented control (distinct from bottom main tab bar) */}
        <View
          style={styles.segmentedWrapper}
          accessibilityRole="tablist"
          accessibilityLabel={strings.monitoring.subtabs.groupA11y}
        >
          {SUBTABS.map((tab) => {
            const selected = activeSubtab === tab;
            return (
              <TouchableOpacity
                key={tab}
                style={[styles.segmentTab, selected && styles.segmentTabActive]}
                onPress={() => setActiveSubtab(tab)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                activeOpacity={0.8}
              >
                <ThemedText style={[styles.segmentText, selected && styles.segmentTextActive]}>
                  {strings.monitoring.subtabs[tab]}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      </SafeAreaView>

      {/* Keep subviews mounted to preserve state and scroll position instantaneously */}
      <View style={styles.subviewHost}>
        <View style={[styles.subviewPane, activeSubtab !== 'status' && styles.hiddenPane]}>
          <StatusSubView />
        </View>
        <View style={[styles.subviewPane, activeSubtab !== 'irrigation' && styles.hiddenPane]}>
          <IrrigationSubView />
        </View>
        <View style={[styles.subviewPane, activeSubtab !== 'data' && styles.hiddenPane]}>
          <DataSubView />
        </View>
      </View>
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
    borderBottomWidth: 1,
    borderBottomColor: '#dce6d5',
  },
  headerContent: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  headerTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 22,
    color: EcoColors.primary,
    letterSpacing: -0.8,
  },
  headerSubtitle: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.outline,
  },
  bleButton: {
    minWidth: 44,
    height: 40,
    paddingHorizontal: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(112, 122, 108, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  bleDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  segmentedWrapper: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 4,
    borderRadius: 16,
    backgroundColor: '#e0ead8',
    gap: 4,
  },
  segmentTab: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentTabActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  segmentText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  segmentTextActive: {
    color: EcoColors.primary,
    fontFamily: 'Manrope_700Bold',
  },
  subviewHost: {
    flex: 1,
  },
  subviewPane: {
    flex: 1,
  },
  hiddenPane: {
    display: 'none',
  },
});
