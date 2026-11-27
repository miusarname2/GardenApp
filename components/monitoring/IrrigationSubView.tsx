import { MaterialIcons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import {
  SMARTIRR_LIMITS,
  SmartIrrConfig,
  SmartIrrMode,
} from '@/constants/smartirr';
import { EcoColors } from '@/constants/theme';
import { useSensorContext } from '@/contexts/sensor-context';
import { useSmartIrr } from '@/contexts/smartirr-context';
import { useTranslation } from '@/i18n';

const QUICK_DURATIONS = [30, 60, 120] as const;

type TimeFieldKey = 'h1' | 'h2' | 'h3' | 'h4' | 'vi' | 'vf';

function timeStringToDate(value: string): Date {
  const date = new Date();
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (match) {
    date.setHours(Number(match[1]), Number(match[2]), 0, 0);
  } else {
    date.setHours(7, 0, 0, 0);
  }
  return date;
}

function dateToTimeString(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function IrrigationSubView() {
  const insets = useSafeAreaInsets();
  const { t, strings } = useTranslation();
  const { connectionStatus, isMockData } = useSensorContext();
  const {
    telemetry,
    config,
    hasControllerProtocol,
    isBusy,
    isWatering,
    wateringRemainingSec,
    lastActionFeedback,
    setMode,
    startManualWatering,
    stopWatering,
    readConfig,
    saveConfig,
  } = useSmartIrr();

  const [durationText, setDurationText] = useState('60');
  const [durationError, setDurationError] = useState<string | null>(null);

  const [draft, setDraft] = useState<SmartIrrConfig>(config);
  const [draftNumbers, setDraftNumbers] = useState({
    dg: String(config.dg),
    hon: String(config.hon),
    hoff: String(config.hoff),
    da: String(config.da),
    rem: String(config.rem),
    max: String(config.max),
  });
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [activeTimeField, setActiveTimeField] = useState<TimeFieldKey | null>(null);
  const [iosPickerDate, setIosPickerDate] = useState<Date>(() => new Date());

  // Sync local form draft whenever controller config refreshes
  useEffect(() => {
    const timer = setTimeout(() => {
      setDraft(config);
      setDraftNumbers({
        dg: String(config.dg),
        hon: String(config.hon),
        hoff: String(config.hoff),
        da: String(config.da),
        rem: String(config.rem),
        max: String(config.max),
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [config]);

  const isOffline = !isMockData && (connectionStatus !== 'connected' || !hasControllerProtocol);
  const activeMode: SmartIrrMode = telemetry.modo ?? config.modo;

  const currentStateLabel = (() => {
    if (isBusy) return strings.monitoring.irrigation.states.busy;
    if (isWatering) {
      return wateringRemainingSec > 0
        ? t('monitoring.irrigation.states.watering', { seconds: wateringRemainingSec })
        : strings.monitoring.irrigation.states.wateringActive;
    }
    if (activeMode !== 'MANUAL') {
      return t('monitoring.irrigation.states.scheduled', {
        mode: strings.monitoring.status.modes[activeMode],
      });
    }
    return strings.monitoring.irrigation.states.idle;
  })();

  const handleSelectMode = (targetMode: SmartIrrMode) => {
    if (targetMode === activeMode || isBusy) return;
    if (isOffline) {
      Alert.alert(strings.monitoring.connection.offlineTitle, strings.monitoring.irrigation.errors.notConnected);
      return;
    }
    const modeLabel = strings.monitoring.status.modes[targetMode];
    Alert.alert(
      strings.monitoring.irrigation.confirmModeTitle,
      t('monitoring.irrigation.confirmModeBody', { mode: modeLabel }),
      [
        { text: strings.common.cancel, style: 'cancel' },
        {
          text: strings.monitoring.irrigation.confirmAction,
          onPress: () => {
            void setMode(targetMode);
          },
        },
      ],
    );
  };

  const handleStartWatering = () => {
    setDurationError(null);
    const parsed = Number.parseInt(durationText, 10);
    const { min, max } = SMARTIRR_LIMITS.manualDuration;
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      setDurationError(t('monitoring.irrigation.validation.durationRange', { min, max }));
      return;
    }
    if (isOffline) {
      Alert.alert(strings.monitoring.connection.offlineTitle, strings.monitoring.irrigation.errors.notConnected);
      return;
    }
    Alert.alert(
      strings.monitoring.irrigation.confirmWaterTitle,
      t('monitoring.irrigation.confirmWaterBody', { seconds: parsed }),
      [
        { text: strings.common.cancel, style: 'cancel' },
        {
          text: strings.monitoring.irrigation.waterButton,
          onPress: () => {
            void startManualWatering(parsed);
          },
        },
      ],
    );
  };

  const handleStopWatering = () => {
    if (isOffline) {
      Alert.alert(strings.monitoring.connection.offlineTitle, strings.monitoring.irrigation.errors.notConnected);
      return;
    }
    Alert.alert(
      strings.monitoring.irrigation.confirmStopTitle,
      strings.monitoring.irrigation.confirmStopBody,
      [
        { text: strings.common.cancel, style: 'cancel' },
        {
          text: strings.monitoring.irrigation.stopButton,
          style: 'destructive',
          onPress: () => {
            void stopWatering();
          },
        },
      ],
    );
  };

  const openTimePicker = (field: TimeFieldKey) => {
    setIosPickerDate(timeStringToDate(draft[field]));
    setActiveTimeField(field);
  };

  const onAndroidTimeChange = (event: DateTimePickerEvent, selected?: Date) => {
    const field = activeTimeField;
    setActiveTimeField(null);
    if (event.type === 'set' && selected && field) {
      const formatted = dateToTimeString(selected);
      setDraft((prev) => ({ ...prev, [field]: formatted }));
    }
  };

  const confirmIosTimePicker = () => {
    if (activeTimeField) {
      const formatted = dateToTimeString(iosPickerDate);
      setDraft((prev) => ({ ...prev, [activeTimeField]: formatted }));
    }
    setActiveTimeField(null);
  };

  const handleSaveSchedule = () => {
    setScheduleError(null);

    const dg = Number(draftNumbers.dg);
    const hon = Number(draftNumbers.hon);
    const hoff = Number(draftNumbers.hoff);
    const da = Number(draftNumbers.da);
    const rem = Number(draftNumbers.rem);
    const maxDaily = Number(draftNumbers.max);

    if (
      !Number.isFinite(dg) ||
      dg < SMARTIRR_LIMITS.pulse.min ||
      dg > SMARTIRR_LIMITS.pulse.max
    ) {
      setScheduleError(t('monitoring.irrigation.validation.pulseRange', SMARTIRR_LIMITS.pulse));
      return;
    }
    if (
      !Number.isFinite(da) ||
      da < SMARTIRR_LIMITS.pulse.min ||
      da > SMARTIRR_LIMITS.pulse.max
    ) {
      setScheduleError(t('monitoring.irrigation.validation.pulseRange', SMARTIRR_LIMITS.pulse));
      return;
    }
    if (
      !Number.isFinite(hon) ||
      hon < SMARTIRR_LIMITS.humidity.min ||
      hon > SMARTIRR_LIMITS.humidity.max ||
      !Number.isFinite(hoff) ||
      hoff < SMARTIRR_LIMITS.humidity.min ||
      hoff > SMARTIRR_LIMITS.humidity.max
    ) {
      setScheduleError(
        t('monitoring.irrigation.validation.humidityRange', SMARTIRR_LIMITS.humidity),
      );
      return;
    }
    if (hoff <= hon) {
      setScheduleError(strings.monitoring.irrigation.validation.humidityOrder);
      return;
    }
    if (
      !Number.isFinite(rem) ||
      rem < SMARTIRR_LIMITS.waitMinutes.min ||
      rem > SMARTIRR_LIMITS.waitMinutes.max
    ) {
      setScheduleError(
        t('monitoring.irrigation.validation.waitRange', SMARTIRR_LIMITS.waitMinutes),
      );
      return;
    }
    if (
      !Number.isFinite(maxDaily) ||
      maxDaily < SMARTIRR_LIMITS.dailyMax.min ||
      maxDaily > SMARTIRR_LIMITS.dailyMax.max
    ) {
      setScheduleError(
        t('monitoring.irrigation.validation.dailyMaxRange', SMARTIRR_LIMITS.dailyMax),
      );
      return;
    }

    void saveConfig({
      ...draft,
      dg: Math.round(dg),
      hon: Number(hon.toFixed(1)),
      hoff: Number(hoff.toFixed(1)),
      da: Math.round(da),
      rem: Math.round(rem),
      max: Math.round(maxDaily),
    });
  };

  const modes: SmartIrrMode[] = ['MANUAL', 'GERMINACION', 'AUTO'];
  const scheduleSlots: ('h1' | 'h2' | 'h3' | 'h4')[] = ['h1', 'h2', 'h3', 'h4'];

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: Math.max(insets.bottom, 16) + 120 },
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {isOffline && (
        <View style={styles.offlineNotice}>
          <MaterialIcons name="wifi-off" size={18} color={EcoColors.error} />
          <ThemedText style={styles.offlineNoticeText}>
            {strings.monitoring.irrigation.errors.notConnected}
          </ThemedText>
        </View>
      )}

      {lastActionFeedback && (
        <View
          style={[
            styles.feedbackBanner,
            lastActionFeedback.ok ? styles.feedbackOk : styles.feedbackErr,
          ]}
        >
          <MaterialIcons
            name={lastActionFeedback.ok ? 'check-circle-outline' : 'error-outline'}
            size={18}
            color={lastActionFeedback.ok ? EcoColors.primary : EcoColors.error}
          />
          <ThemedText
            style={[
              styles.feedbackText,
              { color: lastActionFeedback.ok ? EcoColors.primary : EcoColors.onErrorContainer },
            ]}
          >
            {lastActionFeedback.message}
          </ThemedText>
        </View>
      )}

      {/* Mode Selector Card */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <ThemedText style={styles.cardTitle}>
            {strings.monitoring.irrigation.modeSectionTitle}
          </ThemedText>
          <View style={styles.activeModeBadge}>
            <ThemedText style={styles.activeModeBadgeText}>
              {strings.monitoring.status.modes[activeMode]}
            </ThemedText>
          </View>
        </View>

        <View style={styles.modeSelector}>
          {modes.map((mode) => {
            const selected = activeMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                style={[styles.modeButton, selected && styles.modeButtonActive]}
                onPress={() => handleSelectMode(mode)}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <ThemedText style={[styles.modeButtonText, selected && styles.modeButtonTextActive]}>
                  {strings.monitoring.status.modes[mode]}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>

        <ThemedText style={styles.helperText}>
          {strings.monitoring.irrigation.modeDescriptions[activeMode]}
        </ThemedText>
      </View>

      {/* Immediate Manual Irrigation Card */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <ThemedText style={styles.cardTitle}>
            {strings.monitoring.irrigation.manualSectionTitle}
          </ThemedText>
          <View style={[styles.stateBadge, isWatering && styles.stateBadgeActive]}>
            {isBusy && <ActivityIndicator size="small" color={EcoColors.primary} />}
            <ThemedText style={[styles.stateBadgeText, isWatering && styles.stateBadgeTextActive]}>
              {currentStateLabel}
            </ThemedText>
          </View>
        </View>

        <ThemedText style={styles.fieldLabel}>
          {strings.monitoring.irrigation.durationLabel}
        </ThemedText>

        <View style={styles.quickDurationRow}>
          {QUICK_DURATIONS.map((sec) => {
            const active = durationText === String(sec);
            return (
              <TouchableOpacity
                key={sec}
                style={[styles.quickChip, active && styles.quickChipActive]}
                onPress={() => {
                  setDurationError(null);
                  setDurationText(String(sec));
                }}
              >
                <ThemedText style={[styles.quickChipText, active && styles.quickChipTextActive]}>
                  {t('monitoring.irrigation.quickDurationLabel', { seconds: sec })}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>

        <TextInput
          value={durationText}
          onChangeText={(value) => {
            setDurationError(null);
            setDurationText(value.replace(/[^0-9]/g, ''));
          }}
          keyboardType="number-pad"
          placeholder={strings.monitoring.irrigation.durationPlaceholder}
          placeholderTextColor={EcoColors.outline}
          style={styles.input}
          maxLength={3}
        />

        {durationError && <ThemedText style={styles.validationError}>{durationError}</ThemedText>}

        <View style={styles.actionButtonsRow}>
          <TouchableOpacity
            style={[styles.waterButton, (isBusy || isOffline) && styles.disabledButton]}
            onPress={handleStartWatering}
            disabled={isBusy || isOffline}
            accessibilityRole="button"
          >
            <MaterialIcons name="water-drop" size={20} color="#ffffff" />
            <ThemedText style={styles.waterButtonText}>
              {strings.monitoring.irrigation.waterButton}
            </ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.stopButton, (isBusy || isOffline) && styles.disabledButton]}
            onPress={handleStopWatering}
            disabled={isBusy || isOffline}
            accessibilityRole="button"
          >
            <MaterialIcons name="stop-circle" size={20} color={EcoColors.error} />
            <ThemedText style={styles.stopButtonText}>
              {strings.monitoring.irrigation.stopButton}
            </ThemedText>
          </TouchableOpacity>
        </View>
      </View>

      {/* Schedule & Parameters Card */}
      <View style={styles.card}>
        <ThemedText style={styles.cardTitle}>
          {strings.monitoring.irrigation.scheduleSectionTitle}
        </ThemedText>
        <ThemedText style={styles.helperText}>
          {strings.monitoring.irrigation.scheduleHint}
        </ThemedText>

        <ThemedText style={styles.subSectionTitle}>
          {strings.monitoring.irrigation.schedulesTitle}
        </ThemedText>

        <View style={styles.slotsList}>
          {scheduleSlots.map((slot, index) => {
            const val = draft[slot];
            return (
              <View key={slot} style={styles.slotRow}>
                <TouchableOpacity
                  style={styles.timePickerButton}
                  onPress={() => openTimePicker(slot)}
                  accessibilityRole="button"
                >
                  <MaterialIcons name="schedule" size={18} color={EcoColors.primary} />
                  <View style={styles.timePickerTextWrap}>
                    <ThemedText style={styles.timeSlotLabel}>
                      {t('monitoring.irrigation.scheduleSlot', { index: index + 1 })}
                    </ThemedText>
                    <ThemedText style={[styles.timeSlotValue, !val && styles.timeSlotUnset]}>
                      {val || strings.monitoring.irrigation.scheduleUnset}
                    </ThemedText>
                  </View>
                </TouchableOpacity>
                {val.length > 0 && (
                  <TouchableOpacity
                    style={styles.clearSlotButton}
                    onPress={() => setDraft((prev) => ({ ...prev, [slot]: '' }))}
                    accessibilityRole="button"
                  >
                    <ThemedText style={styles.clearSlotText}>
                      {strings.monitoring.irrigation.clearSchedule}
                    </ThemedText>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>

        <View style={styles.fieldRow}>
          <ThemedText style={styles.fieldLabel}>
            {strings.monitoring.irrigation.germPulseLabel}
          </ThemedText>
          <TextInput
            value={draftNumbers.dg}
            onChangeText={(dg) => setDraftNumbers((prev) => ({ ...prev, dg }))}
            keyboardType="number-pad"
            style={styles.input}
            maxLength={4}
          />
        </View>

        <ThemedText style={styles.subSectionTitle}>
          {strings.monitoring.irrigation.autoThresholdsTitle}
        </ThemedText>

        <View style={styles.twoColGrid}>
          <View style={styles.twoColItem}>
            <ThemedText style={styles.fieldLabel}>
              {strings.monitoring.irrigation.honLabel}
            </ThemedText>
            <TextInput
              value={draftNumbers.hon}
              onChangeText={(hon) => setDraftNumbers((prev) => ({ ...prev, hon }))}
              keyboardType="decimal-pad"
              style={styles.input}
              maxLength={5}
            />
          </View>
          <View style={styles.twoColItem}>
            <ThemedText style={styles.fieldLabel}>
              {strings.monitoring.irrigation.hoffLabel}
            </ThemedText>
            <TextInput
              value={draftNumbers.hoff}
              onChangeText={(hoff) => setDraftNumbers((prev) => ({ ...prev, hoff }))}
              keyboardType="decimal-pad"
              style={styles.input}
              maxLength={5}
            />
          </View>
          <View style={styles.twoColItem}>
            <ThemedText style={styles.fieldLabel}>
              {strings.monitoring.irrigation.daLabel}
            </ThemedText>
            <TextInput
              value={draftNumbers.da}
              onChangeText={(da) => setDraftNumbers((prev) => ({ ...prev, da }))}
              keyboardType="number-pad"
              style={styles.input}
              maxLength={4}
            />
          </View>
          <View style={styles.twoColItem}>
            <ThemedText style={styles.fieldLabel}>
              {strings.monitoring.irrigation.remLabel}
            </ThemedText>
            <TextInput
              value={draftNumbers.rem}
              onChangeText={(rem) => setDraftNumbers((prev) => ({ ...prev, rem }))}
              keyboardType="number-pad"
              style={styles.input}
              maxLength={4}
            />
          </View>
        </View>

        <View style={styles.fieldRow}>
          <ThemedText style={styles.fieldLabel}>
            {strings.monitoring.irrigation.maxLabel}
          </ThemedText>
          <TextInput
            value={draftNumbers.max}
            onChangeText={(max) => setDraftNumbers((prev) => ({ ...prev, max }))}
            keyboardType="number-pad"
            style={styles.input}
            maxLength={5}
          />
        </View>

        <ThemedText style={styles.subSectionTitle}>
          {strings.monitoring.irrigation.autoWindowTitle}
        </ThemedText>

        <View style={styles.twoColGrid}>
          <TouchableOpacity
            style={[styles.timePickerButton, styles.twoColItem]}
            onPress={() => openTimePicker('vi')}
            accessibilityRole="button"
          >
            <MaterialIcons name="wb-sunny" size={18} color={EcoColors.primary} />
            <View style={styles.timePickerTextWrap}>
              <ThemedText style={styles.timeSlotLabel}>
                {strings.monitoring.irrigation.windowStartLabel}
              </ThemedText>
              <ThemedText style={styles.timeSlotValue}>{draft.vi || '06:00'}</ThemedText>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.timePickerButton, styles.twoColItem]}
            onPress={() => openTimePicker('vf')}
            accessibilityRole="button"
          >
            <MaterialIcons name="nights-stay" size={18} color={EcoColors.tertiary} />
            <View style={styles.timePickerTextWrap}>
              <ThemedText style={styles.timeSlotLabel}>
                {strings.monitoring.irrigation.windowEndLabel}
              </ThemedText>
              <ThemedText style={styles.timeSlotValue}>{draft.vf || '18:00'}</ThemedText>
            </View>
          </TouchableOpacity>
        </View>

        {scheduleError && <ThemedText style={styles.validationError}>{scheduleError}</ThemedText>}

        <View style={styles.scheduleActions}>
          <TouchableOpacity
            style={[styles.secondaryActionBtn, (isBusy || isOffline) && styles.disabledButton]}
            onPress={() => void readConfig()}
            disabled={isBusy || isOffline}
          >
            <ThemedText style={styles.secondaryActionText}>
              {strings.monitoring.irrigation.readFromBoard}
            </ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.primaryActionBtn, (isBusy || isOffline) && styles.disabledButton]}
            onPress={handleSaveSchedule}
            disabled={isBusy || isOffline}
          >
            <ThemedText style={styles.primaryActionText}>
              {strings.monitoring.irrigation.saveToBoard}
            </ThemedText>
          </TouchableOpacity>
        </View>
      </View>

      {/* Native Android Time Picker */}
      {Platform.OS === 'android' && activeTimeField !== null && (
        <DateTimePicker
          value={timeStringToDate(draft[activeTimeField])}
          mode="time"
          is24Hour
          display="default"
          onChange={onAndroidTimeChange}
        />
      )}

      {/* Native iOS Time Picker inside clean Modal */}
      {Platform.OS === 'ios' && activeTimeField !== null && (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => setActiveTimeField(null)}
        >
          <View style={styles.iosModalOverlay}>
            <View style={styles.iosModalCard}>
              <DateTimePicker
                value={iosPickerDate}
                mode="time"
                is24Hour
                display="spinner"
                onChange={(_, selected) => {
                  if (selected) setIosPickerDate(selected);
                }}
              />
              <View style={styles.iosModalActions}>
                <TouchableOpacity
                  style={styles.secondaryActionBtn}
                  onPress={() => setActiveTimeField(null)}
                >
                  <ThemedText style={styles.secondaryActionText}>
                    {strings.common.cancel}
                  </ThemedText>
                </TouchableOpacity>
                <TouchableOpacity style={styles.primaryActionBtn} onPress={confirmIosTimePicker}>
                  <ThemedText style={styles.primaryActionText}>
                    {strings.monitoring.irrigation.confirmAction}
                  </ThemedText>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 14,
  },
  offlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#fff4f2',
  },
  offlineNoticeText: {
    flex: 1,
    fontSize: 12,
    color: EcoColors.error,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 16,
  },
  feedbackOk: {
    backgroundColor: '#e7f4e4',
  },
  feedbackErr: {
    backgroundColor: EcoColors.errorContainer,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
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
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 17,
    color: EcoColors.onSurface,
  },
  activeModeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(32, 98, 35, 0.1)',
  },
  activeModeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: EcoColors.primary,
  },
  modeSelector: {
    flexDirection: 'row',
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 16,
    padding: 4,
    gap: 4,
  },
  modeButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  modeButtonActive: {
    backgroundColor: EcoColors.primary,
  },
  modeButtonText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  modeButtonTextActive: {
    color: '#ffffff',
  },
  helperText: {
    fontSize: 13,
    lineHeight: 19,
    color: EcoColors.outline,
  },
  stateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  stateBadgeActive: {
    backgroundColor: 'rgba(32, 98, 35, 0.14)',
  },
  stateBadgeText: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  stateBadgeTextActive: {
    color: EcoColors.primary,
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  quickDurationRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickChip: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickChipActive: {
    backgroundColor: EcoColors.primary,
  },
  quickChipText: {
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
    color: EcoColors.onSurface,
  },
  quickChipTextActive: {
    color: '#ffffff',
  },
  input: {
    minHeight: 48,
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 14,
    paddingHorizontal: 14,
    color: EcoColors.onSurface,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#dce6d5',
  },
  validationError: {
    fontSize: 12,
    color: EcoColors.error,
    fontFamily: 'Inter_600SemiBold',
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  waterButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 16,
    backgroundColor: EcoColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  waterButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
  },
  stopButton: {
    minHeight: 50,
    paddingHorizontal: 20,
    borderRadius: 16,
    backgroundColor: '#fff4f2',
    borderWidth: 1,
    borderColor: '#efc4be',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  stopButtonText: {
    color: EcoColors.error,
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
  },
  disabledButton: {
    opacity: 0.48,
  },
  subSectionTitle: {
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
    color: EcoColors.onSurface,
    marginTop: 4,
  },
  slotsList: {
    gap: 8,
  },
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timePickerButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: EcoColors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: '#dce6d5',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timePickerTextWrap: {
    flex: 1,
  },
  timeSlotLabel: {
    fontSize: 11,
    color: EcoColors.outline,
  },
  timeSlotValue: {
    fontSize: 15,
    fontFamily: 'Manrope_700Bold',
    color: EcoColors.onSurface,
  },
  timeSlotUnset: {
    color: EcoColors.outline,
    fontFamily: 'Inter_400Regular',
  },
  clearSlotButton: {
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#f3f5f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearSlotText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.outline,
  },
  fieldRow: {
    gap: 6,
  },
  twoColGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  twoColItem: {
    width: '48%',
    gap: 6,
  },
  scheduleActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  secondaryActionBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  secondaryActionText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurface,
    textAlign: 'center',
  },
  primaryActionBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: EcoColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  primaryActionText: {
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
    color: '#ffffff',
    textAlign: 'center',
  },
  iosModalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(17, 26, 15, 0.42)',
  },
  iosModalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 18,
    gap: 14,
  },
  iosModalActions: {
    flexDirection: 'row',
    gap: 10,
  },
});
