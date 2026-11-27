import { MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { SmartIrrCsvRange } from '@/constants/smartirr';
import { EcoColors } from '@/constants/theme';
import { useSensorContext } from '@/contexts/sensor-context';
import { useSmartIrr } from '@/contexts/smartirr-context';
import { useTranslation } from '@/i18n';

const RANGES: SmartIrrCsvRange[] = ['all', '7d', '30d'];

export function DataSubView() {
  const insets = useSafeAreaInsets();
  const { strings } = useTranslation();
  const { connectionStatus, isMockData } = useSensorContext();
  const {
    dataSummary,
    syncState,
    hasControllerProtocol,
    syncRecords,
    exportCsv,
    clearLocalRecords,
  } = useSmartIrr();

  const [selectedRange, setSelectedRange] = useState<SmartIrrCsvRange>('all');
  const [isExporting, setIsExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  const isOffline = !isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol);

  const formattedLastSync = (() => {
    if (!dataSummary.lastSyncAt) return strings.monitoring.data.neverSynced;
    const date = new Date(dataSummary.lastSyncAt);
    if (Number.isNaN(date.getTime())) return strings.monitoring.data.neverSynced;
    return date.toLocaleString([], {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  })();

  const handleSync = async () => {
    setExportFeedback(null);
    await syncRecords();
  };

  const handleExportCsv = async () => {
    setExportFeedback(null);
    setIsExporting(true);
    try {
      const result = await exportCsv(selectedRange);
      setExportFeedback({ ok: result.ok, message: result.message });
    } finally {
      setIsExporting(false);
    }
  };

  const handleClear = () => {
    Alert.alert(
      strings.monitoring.data.confirmClearTitle,
      strings.monitoring.data.confirmClearBody,
      [
        { text: strings.common.cancel, style: 'cancel' },
        {
          text: strings.monitoring.data.confirmClearAction,
          style: 'destructive',
          onPress: () => {
            void clearLocalRecords().then((res) =>
              setExportFeedback({ ok: res.ok, message: res.message }),
            );
          },
        },
      ],
    );
  };

  const progressPct = Math.round(Math.max(0, Math.min(1, syncState.progress)) * 100);

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: Math.max(insets.bottom, 16) + 120 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {/* Summary Card */}
      <View style={styles.card}>
        <ThemedText style={styles.cardTitle}>{strings.monitoring.data.summaryTitle}</ThemedText>

        {dataSummary.count === 0 ? (
          <View style={styles.emptyBox}>
            <MaterialIcons name="inbox" size={26} color={EcoColors.outline} />
            <ThemedText style={styles.emptyTitle}>{strings.monitoring.data.emptyTitle}</ThemedText>
            <ThemedText style={styles.emptyBody}>{strings.monitoring.data.emptyBody}</ThemedText>
          </View>
        ) : (
          <View style={styles.summaryGrid}>
            <View style={styles.summaryCell}>
              <ThemedText style={styles.cellLabel}>
                {strings.monitoring.data.localRecordsLabel}
              </ThemedText>
              <ThemedText style={styles.cellValue}>{String(dataSummary.count)}</ThemedText>
            </View>
            <View style={styles.summaryCell}>
              <ThemedText style={styles.cellLabel}>
                {strings.monitoring.data.lastSeqLabel}
              </ThemedText>
              <ThemedText style={styles.cellValue}>
                {dataSummary.lastSeq != null ? `#${dataSummary.lastSeq}` : '—'}
              </ThemedText>
            </View>
            <View style={styles.summaryCell}>
              <ThemedText style={styles.cellLabel}>
                {strings.monitoring.data.rangeFromLabel}
              </ThemedText>
              <ThemedText style={styles.cellSmallValue}>{dataSummary.fromText}</ThemedText>
            </View>
            <View style={styles.summaryCell}>
              <ThemedText style={styles.cellLabel}>
                {strings.monitoring.data.rangeToLabel}
              </ThemedText>
              <ThemedText style={styles.cellSmallValue}>{dataSummary.toText}</ThemedText>
            </View>
          </View>
        )}

        <View style={styles.lastSyncRow}>
          <MaterialIcons name="history" size={16} color={EcoColors.outline} />
          <ThemedText style={styles.lastSyncLabel}>
            {strings.monitoring.data.lastSyncLabel}:
          </ThemedText>
          <ThemedText style={styles.lastSyncValue}>{formattedLastSync}</ThemedText>
        </View>
      </View>

      {/* Sync Card */}
      <View style={styles.card}>
        <ThemedText style={styles.cardTitle}>
          {strings.monitoring.data.syncSectionTitle}
        </ThemedText>
        <ThemedText style={styles.helperText}>
          {strings.monitoring.data.syncDescription}
        </ThemedText>

        {isOffline && (
          <ThemedText style={styles.offlineInline}>
            {strings.monitoring.irrigation.errors.notConnected}
          </ThemedText>
        )}

        <TouchableOpacity
          style={[styles.primaryButton, (syncState.active || isOffline) && styles.disabledButton]}
          onPress={() => void handleSync()}
          disabled={syncState.active || isOffline}
          accessibilityRole="button"
        >
          {syncState.active ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <MaterialIcons name="sync" size={20} color="#ffffff" />
          )}
          <ThemedText style={styles.primaryButtonText}>
            {syncState.active
              ? strings.monitoring.data.syncingButton
              : strings.monitoring.data.syncButton}
          </ThemedText>
        </TouchableOpacity>

        {(syncState.active || progressPct > 0) && (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
          </View>
        )}

        {syncState.statusMessage && (
          <ThemedText style={styles.statusOk}>{syncState.statusMessage}</ThemedText>
        )}
        {syncState.errorMessage && (
          <ThemedText style={styles.statusErr}>{syncState.errorMessage}</ThemedText>
        )}
      </View>

      {/* Export CSV Card */}
      <View style={styles.card}>
        <ThemedText style={styles.cardTitle}>
          {strings.monitoring.data.exportSectionTitle}
        </ThemedText>
        <ThemedText style={styles.helperText}>
          {strings.monitoring.data.exportDescription}
        </ThemedText>

        <ThemedText style={styles.fieldLabel}>
          {strings.monitoring.data.rangeFilterLabel}
        </ThemedText>
        <View style={styles.rangeSelector}>
          {RANGES.map((range) => {
            const active = selectedRange === range;
            return (
              <TouchableOpacity
                key={range}
                style={[styles.rangeChip, active && styles.rangeChipActive]}
                onPress={() => setSelectedRange(range)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <ThemedText style={[styles.rangeChipText, active && styles.rangeChipTextActive]}>
                  {strings.monitoring.data.ranges[range]}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={[styles.exportButton, isExporting && styles.disabledButton]}
          onPress={() => void handleExportCsv()}
          disabled={isExporting}
          accessibilityRole="button"
        >
          {isExporting ? (
            <ActivityIndicator size="small" color={EcoColors.primary} />
          ) : (
            <MaterialIcons name="download" size={20} color={EcoColors.primary} />
          )}
          <ThemedText style={styles.exportButtonText}>
            {isExporting
              ? strings.monitoring.data.exportingButton
              : strings.monitoring.data.exportButton}
          </ThemedText>
        </TouchableOpacity>

        {exportFeedback && (
          <ThemedText style={exportFeedback.ok ? styles.statusOk : styles.statusErr}>
            {exportFeedback.message}
          </ThemedText>
        )}

        {dataSummary.count > 0 && (
          <TouchableOpacity
            style={styles.clearButton}
            onPress={handleClear}
            accessibilityRole="button"
          >
            <MaterialIcons name="delete-outline" size={18} color={EcoColors.error} />
            <ThemedText style={styles.clearButtonText}>
              {strings.monitoring.data.clearButton}
            </ThemedText>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 14,
  },
  card: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 24,
    padding: 18,
    gap: 12,
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  cardTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 17,
    color: EcoColors.onSurface,
  },
  helperText: {
    fontSize: 13,
    lineHeight: 19,
    color: EcoColors.outline,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 14,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
    color: EcoColors.onSurface,
  },
  emptyBody: {
    fontSize: 13,
    color: EcoColors.outline,
    textAlign: 'center',
    lineHeight: 18,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  summaryCell: {
    width: '48%',
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 16,
    padding: 12,
    gap: 2,
  },
  cellLabel: {
    fontSize: 11,
    color: EcoColors.outline,
    fontFamily: 'Inter_600SemiBold',
  },
  cellValue: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 20,
    color: EcoColors.onSurface,
  },
  cellSmallValue: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    color: EcoColors.onSurface,
    marginTop: 2,
  },
  lastSyncRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingTop: 4,
  },
  lastSyncLabel: {
    fontSize: 12,
    color: EcoColors.outline,
  },
  lastSyncValue: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurface,
  },
  offlineInline: {
    fontSize: 12,
    color: EcoColors.error,
    fontFamily: 'Inter_600SemiBold',
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: EcoColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
  },
  disabledButton: {
    opacity: 0.48,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: EcoColors.surfaceContainerLow,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: EcoColors.primary,
  },
  statusOk: {
    fontSize: 13,
    color: EcoColors.primary,
    fontFamily: 'Inter_600SemiBold',
  },
  statusErr: {
    fontSize: 13,
    color: EcoColors.error,
    fontFamily: 'Inter_600SemiBold',
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  rangeSelector: {
    flexDirection: 'row',
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  rangeChip: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeChipActive: {
    backgroundColor: EcoColors.primary,
  },
  rangeChipText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  rangeChipTextActive: {
    color: '#ffffff',
  },
  exportButton: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: EcoColors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: '#cfe0c4',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  exportButtonText: {
    color: EcoColors.primary,
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
  },
  clearButton: {
    minHeight: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 2,
  },
  clearButtonText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.error,
  },
});
