import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiveSparkline } from '@/components/monitoring/LiveSparkline';
import { ThemedText } from '@/components/themed-text';
import { EcoColors } from '@/constants/theme';
import { useSensorContext } from '@/contexts/sensor-context';
import { useSmartIrr } from '@/contexts/smartirr-context';
import { useTranslation } from '@/i18n';
import { formatSmartIrrLocalTime } from '@/services/smartirr-csv';

export function StatusSubView() {
  const insets = useSafeAreaInsets();
  const { t, strings } = useTranslation();
  const { connectionStatus, isMockData, error: sensorError, reconnect } = useSensorContext();
  const {
    telemetry,
    config,
    liveSamples,
    hasControllerProtocol,
    isInitialLoading,
    lastIrrigationText,
    controllerError,
  } = useSmartIrr();

  const [showTechDetails, setShowTechDetails] = useState(false);
  const [showSoilDetails, setShowSoilDetails] = useState(false);

  const zonaMin = telemetry.zona ?? config.zona;
  const isOffline = !isMockData && connectionStatus !== 'connected';
  const isConnecting = !isMockData && connectionStatus === 'connecting';

  const modeText = telemetry.modo ? strings.monitoring.status.modes[telemetry.modo] : '—';
  const todaySeconds = telemetry.rh != null ? `${Math.round(telemetry.rh)} s` : '—';
  const todayMaxText =
    telemetry.rmax != null
      ? t('monitoring.status.todayIrrigationMax', { max: Math.round(telemetry.rmax) })
      : null;

  const formatNextIrrigation = (): string => {
    const prox = telemetry.prox;
    if (prox != null && prox >= 0) {
      if (prox < 60) {
        return t('monitoring.status.nextInMinutes', { min: Math.round(prox) });
      }
      const hours = Math.floor(prox / 60);
      const min = Math.round(prox % 60);
      return t('monitoring.status.nextInHoursMinutes', { hours, min });
    }
    if (telemetry.modo === 'GERMINACION') {
      const slots = [config.h1, config.h2, config.h3, config.h4].filter(Boolean);
      if (slots.length > 0) return slots[0];
    }
    return '—';
  };

  const boardClockText = telemetry.ep ? formatSmartIrrLocalTime(telemetry.ep, zonaMin) : '—';
  const boardClockNote =
    telemetry.he === 2
      ? strings.monitoring.status.clockSynced
      : telemetry.he === 1
        ? strings.monitoring.status.clockEstimated
        : telemetry.ep === 0 || telemetry.ep == null
          ? strings.monitoring.status.clockUnset
          : '';

  const connectivityMeta = (() => {
    if (isMockData) {
      return {
        label: strings.monitoring.connection.demo,
        color: EcoColors.tertiary,
        bg: 'rgba(50, 92, 90, 0.12)',
      };
    }
    if (connectionStatus === 'connected') {
      return {
        label: strings.monitoring.connection.connected,
        color: EcoColors.primary,
        bg: 'rgba(32, 98, 35, 0.12)',
      };
    }
    if (connectionStatus === 'connecting') {
      return {
        label: strings.monitoring.connection.connecting,
        color: '#b7791f',
        bg: '#f8ecd6',
      };
    }
    if (connectionStatus === 'error') {
      return {
        label: strings.monitoring.connection.error,
        color: EcoColors.error,
        bg: EcoColors.errorContainer,
      };
    }
    return {
      label: strings.monitoring.connection.disconnected,
      color: EcoColors.outline,
      bg: 'rgba(112, 122, 108, 0.12)',
    };
  })();

  const soilHumidityText =
    telemetry.h != null && Number.isFinite(telemetry.h) ? `${telemetry.h.toFixed(0)}%` : '—';
  const soilTempText =
    telemetry.ts != null && Number.isFinite(telemetry.ts) ? `${telemetry.ts.toFixed(1)}°C` : '—';

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: Math.max(insets.bottom, 16) + 120 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {(isInitialLoading || isConnecting) && (
        <View style={styles.stateBanner}>
          <ActivityIndicator size="small" color={EcoColors.primary} />
          <ThemedText style={styles.stateBannerText}>{strings.monitoring.connection.loading}</ThemedText>
        </View>
      )}

      {isOffline && !isConnecting && (
        <View style={styles.offlineCard}>
          <View style={styles.offlineHeader}>
            <MaterialIcons name="bluetooth-disabled" size={20} color={EcoColors.error} />
            <ThemedText style={styles.offlineTitle}>
              {strings.monitoring.connection.offlineTitle}
            </ThemedText>
          </View>
          <ThemedText style={styles.offlineBody}>
            {strings.monitoring.connection.offlineBody}
          </ThemedText>
          <View style={styles.offlineActions}>
            <TouchableOpacity
              style={styles.primaryPillBtn}
              onPress={() => router.push('/settings')}
            >
              <ThemedText style={styles.primaryPillText}>
                {strings.monitoring.connection.connectAction}
              </ThemedText>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryPillBtn} onPress={() => void reconnect()}>
              <ThemedText style={styles.secondaryPillText}>
                {strings.monitoring.connection.retryAction}
              </ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {isMockData && (
        <View style={styles.demoNotice}>
          <MaterialIcons name="science" size={18} color={EcoColors.tertiary} />
          <ThemedText style={styles.demoNoticeText}>
            {strings.monitoring.connection.demoNotice}
          </ThemedText>
        </View>
      )}

      {!isMockData && connectionStatus === 'connected' && !hasControllerProtocol && (
        <View style={styles.demoNotice}>
          <MaterialIcons name="info-outline" size={18} color={EcoColors.tertiary} />
          <ThemedText style={styles.demoNoticeText}>
            {strings.monitoring.connection.controllerOnlyNotice}
          </ThemedText>
        </View>
      )}

      {(controllerError || sensorError) && (
        <View style={styles.errorBanner}>
          <MaterialIcons name="error-outline" size={18} color={EcoColors.error} />
          <ThemedText style={styles.errorBannerText}>
            {controllerError ?? sensorError}
          </ThemedText>
        </View>
      )}

      {/* Block 1: Riego y registro */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleWrap}>
            <MaterialIcons name="water-drop" size={20} color={EcoColors.primary} />
            <ThemedText style={styles.cardTitle}>
              {strings.monitoring.status.irrigationAndLogTitle}
            </ThemedText>
          </View>
          {Boolean(telemetry.al) && (
            <View style={styles.alarmChip}>
              <ThemedText style={styles.alarmChipText}>
                {strings.monitoring.status.alarmBadge}
              </ThemedText>
            </View>
          )}
        </View>

        <View style={styles.metricsGrid}>
          <View style={styles.metricCell}>
            <ThemedText style={styles.metricLabel}>
              {strings.monitoring.status.modeLabel}
            </ThemedText>
            <ThemedText style={styles.metricValue}>{modeText}</ThemedText>
          </View>

          <View style={styles.metricCell}>
            <ThemedText style={styles.metricLabel}>
              {strings.monitoring.status.todayIrrigationLabel}
            </ThemedText>
            <ThemedText style={styles.metricValue}>{todaySeconds}</ThemedText>
            {todayMaxText && <ThemedText style={styles.metricNote}>{todayMaxText}</ThemedText>}
          </View>

          <View style={styles.metricCell}>
            <ThemedText style={styles.metricLabel}>
              {strings.monitoring.status.nextIrrigationLabel}
            </ThemedText>
            <ThemedText style={styles.metricValue}>{formatNextIrrigation()}</ThemedText>
          </View>

          <View style={styles.metricCell}>
            <ThemedText style={styles.metricLabel}>
              {strings.monitoring.status.lastIrrigationLabel}
            </ThemedText>
            <ThemedText style={styles.metricValue}>{lastIrrigationText ?? '—'}</ThemedText>
          </View>
        </View>

        <View style={styles.clockRow}>
          <MaterialIcons name="schedule" size={16} color={EcoColors.outline} />
          <ThemedText style={styles.clockLabel}>
            {strings.monitoring.status.boardClockLabel}:
          </ThemedText>
          <ThemedText style={styles.clockValue}>{boardClockText}</ThemedText>
          {boardClockNote.length > 0 && (
            <ThemedText style={styles.clockNote}>· {boardClockNote}</ThemedText>
          )}
        </View>

        <TouchableOpacity
          style={styles.expandBtn}
          onPress={() => setShowTechDetails((prev) => !prev)}
          accessibilityRole="button"
        >
          <ThemedText style={styles.expandBtnText}>
            {showTechDetails
              ? strings.monitoring.status.hideTechnicalDetails
              : strings.monitoring.status.showTechnicalDetails}
          </ThemedText>
          <MaterialIcons
            name={showTechDetails ? 'expand-less' : 'expand-more'}
            size={20}
            color={EcoColors.primary}
          />
        </TouchableOpacity>

        {showTechDetails && (
          <View style={styles.detailsGrid}>
            <View style={styles.detailItem}>
              <ThemedText style={styles.detailLabel}>
                {strings.monitoring.status.batteryVoltage}
              </ThemedText>
              <ThemedText style={styles.detailValue}>
                {telemetry.v != null ? `${telemetry.v.toFixed(2)} V` : '—'}
              </ThemedText>
            </View>
            <View style={styles.detailItem}>
              <ThemedText style={styles.detailLabel}>
                {strings.monitoring.status.pumpDuty}
              </ThemedText>
              <ThemedText style={styles.detailValue}>
                {telemetry.d != null
                  ? telemetry.d > 0
                    ? `${strings.monitoring.status.pumpRunning} (${Math.round(telemetry.d * 100)}%)`
                    : strings.monitoring.status.pumpOff
                  : '—'}
              </ThemedText>
            </View>
            <View style={styles.detailItem}>
              <ThemedText style={styles.detailLabel}>
                {strings.monitoring.status.boardRecords}
              </ThemedText>
              <ThemedText style={styles.detailValue}>
                {telemetry.nreg != null ? String(telemetry.nreg) : '—'}
              </ThemedText>
            </View>
            <View style={styles.detailItem}>
              <ThemedText style={styles.detailLabel}>
                {strings.monitoring.status.ambientTemp}
              </ThemedText>
              <ThemedText style={styles.detailValue}>
                {telemetry.te != null ? `${telemetry.te.toFixed(1)}°C` : '—'}
              </ThemedText>
            </View>
          </View>
        )}
      </View>

      {/* Block 2: Suelo */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleWrap}>
            <MaterialIcons name="grass" size={20} color={EcoColors.secondary} />
            <ThemedText style={styles.cardTitle}>{strings.monitoring.status.soilTitle}</ThemedText>
          </View>
          <View style={[styles.connPill, { backgroundColor: connectivityMeta.bg }]}>
            <View style={[styles.connDot, { backgroundColor: connectivityMeta.color }]} />
            <ThemedText style={[styles.connText, { color: connectivityMeta.color }]}>
              {connectivityMeta.label}
            </ThemedText>
          </View>
        </View>

        <View style={styles.soilRow}>
          <View style={styles.soilTile}>
            <ThemedText style={styles.metricLabel}>
              {strings.monitoring.status.soilHumidityLabel}
            </ThemedText>
            <ThemedText style={styles.soilBigValue}>{soilHumidityText}</ThemedText>
          </View>
          <View style={styles.soilTile}>
            <ThemedText style={styles.metricLabel}>
              {strings.monitoring.status.soilTempLabel}
            </ThemedText>
            <ThemedText style={styles.soilBigValue}>{soilTempText}</ThemedText>
          </View>
        </View>

        {telemetry.so != null && (
          <ThemedText style={[styles.probeNote, telemetry.so === 0 && styles.probeError]}>
            {telemetry.so === 1
              ? strings.monitoring.status.soilProbeOk
              : strings.monitoring.status.soilProbeMissing}
          </ThemedText>
        )}

        <TouchableOpacity
          style={styles.expandBtn}
          onPress={() => setShowSoilDetails((prev) => !prev)}
          accessibilityRole="button"
        >
          <ThemedText style={styles.expandBtnText}>
            {showSoilDetails
              ? strings.monitoring.status.hideSoilDetails
              : strings.monitoring.status.showSoilDetails}
          </ThemedText>
          <MaterialIcons
            name={showSoilDetails ? 'expand-less' : 'expand-more'}
            size={20}
            color={EcoColors.primary}
          />
        </TouchableOpacity>

        {showSoilDetails && (
          <View style={styles.detailsGrid}>
            <View style={styles.detailItem}>
              <ThemedText style={styles.detailLabel}>
                {strings.monitoring.status.soilCeLabel}
              </ThemedText>
              <ThemedText style={styles.detailValue}>
                {telemetry.ce != null ? `${Math.round(telemetry.ce)} µS/cm` : '—'}
              </ThemedText>
            </View>
            <View style={styles.detailItem}>
              <ThemedText style={styles.detailLabel}>
                {strings.monitoring.status.soilPhLabel}
              </ThemedText>
              <ThemedText style={styles.detailValue}>
                {telemetry.ph != null ? telemetry.ph.toFixed(1) : '—'}
              </ThemedText>
            </View>
            <View style={styles.detailItem}>
              <ThemedText style={styles.detailLabel}>
                {strings.monitoring.status.soilNpkLabel}
              </ThemedText>
              <ThemedText style={styles.detailValue}>
                {telemetry.nn != null && telemetry.pp != null && telemetry.kk != null
                  ? `${telemetry.nn} / ${telemetry.pp} / ${telemetry.kk}`
                  : '—'}
              </ThemedText>
            </View>
          </View>
        )}
      </View>

      {/* Block 3: Envío / datos en vivo */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleWrap}>
            <MaterialIcons name="show-chart" size={20} color={EcoColors.tertiary} />
            <ThemedText style={styles.cardTitle}>{strings.monitoring.status.liveTitle}</ThemedText>
          </View>
        </View>

        <LiveSparkline
          samples={liveSamples}
          emptyTitle={strings.monitoring.status.liveEmptyTitle}
          emptyBody={strings.monitoring.status.liveEmptyBody}
          caption={strings.monitoring.status.liveHumidityCaption}
          currentValueText={soilHumidityText}
          streamStatusText={
            connectionStatus === 'connected'
              ? strings.monitoring.status.liveActive
              : isMockData
                ? strings.monitoring.status.liveDemo
                : strings.monitoring.status.livePaused
          }
          isLiveActive={connectionStatus === 'connected' || isMockData}
        />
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
  stateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  stateBannerText: {
    fontSize: 13,
    color: EcoColors.onSurfaceVariant,
  },
  offlineCard: {
    padding: 16,
    borderRadius: 20,
    backgroundColor: '#fff4f2',
    borderWidth: 1,
    borderColor: '#f3d1cc',
    gap: 8,
  },
  offlineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  offlineTitle: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 15,
    color: EcoColors.error,
  },
  offlineBody: {
    fontSize: 13,
    color: '#5a2a26',
    lineHeight: 19,
  },
  offlineActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  primaryPillBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: EcoColors.primary,
  },
  primaryPillText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: '#ffffff',
  },
  secondaryPillBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d9dfdb',
  },
  secondaryPillText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurface,
  },
  demoNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#e8f1ef',
  },
  demoNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: EcoColors.onTertiaryFixedVariant,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: EcoColors.errorContainer,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: EcoColors.onErrorContainer,
  },
  card: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 24,
    padding: 18,
    gap: 14,
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 17,
    color: EcoColors.onSurface,
  },
  alarmChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: EcoColors.errorContainer,
  },
  alarmChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: EcoColors.onErrorContainer,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCell: {
    width: '48%',
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 16,
    padding: 12,
    gap: 2,
  },
  metricLabel: {
    fontSize: 11,
    color: EcoColors.outline,
    fontFamily: 'Inter_600SemiBold',
  },
  metricValue: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 18,
    color: EcoColors.onSurface,
    marginTop: 2,
  },
  metricNote: {
    fontSize: 11,
    color: EcoColors.outline,
  },
  clockRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
  },
  clockLabel: {
    fontSize: 12,
    color: EcoColors.outline,
  },
  clockValue: {
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
    color: EcoColors.onSurface,
  },
  clockNote: {
    fontSize: 12,
    color: EcoColors.outline,
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e5ecdf',
    minHeight: 40,
  },
  expandBtnText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
  },
  detailsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  detailItem: {
    width: '48%',
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#f6faf1',
    gap: 2,
  },
  detailLabel: {
    fontSize: 11,
    color: EcoColors.outline,
  },
  detailValue: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurface,
  },
  connPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  connDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  connText: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
  },
  soilRow: {
    flexDirection: 'row',
    gap: 12,
  },
  soilTile: {
    flex: 1,
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 18,
    padding: 14,
  },
  soilBigValue: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 28,
    color: EcoColors.onSurface,
    letterSpacing: -0.6,
    marginTop: 4,
  },
  probeNote: {
    fontSize: 12,
    color: EcoColors.outline,
  },
  probeError: {
    color: EcoColors.error,
    fontWeight: '600',
  },
});
