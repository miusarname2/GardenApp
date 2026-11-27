import React from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { SmartIrrLiveSample } from '@/constants/smartirr';
import { EcoColors } from '@/constants/theme';

interface LiveSparklineProps {
  samples: SmartIrrLiveSample[];
  emptyTitle: string;
  emptyBody: string;
  caption: string;
  currentValueText: string;
  streamStatusText: string;
  isLiveActive: boolean;
}

export function LiveSparkline({
  samples,
  emptyTitle,
  emptyBody,
  caption,
  currentValueText,
  streamStatusText,
  isLiveActive,
}: LiveSparklineProps) {
  const validValues = samples
    .map((sample) => sample.humidity)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));

  const recent = validValues.slice(-24);

  if (recent.length === 0) {
    return (
      <View style={styles.emptyWrap}>
        <ThemedText style={styles.emptyTitle}>{emptyTitle}</ThemedText>
        <ThemedText style={styles.emptyBody}>{emptyBody}</ThemedText>
      </View>
    );
  }

  const minVal = Math.min(...recent);
  const maxVal = Math.max(...recent);
  const spread = Math.max(maxVal - minVal, 6);

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View>
          <ThemedText style={styles.caption}>{caption}</ThemedText>
          <ThemedText style={styles.currentValue}>{currentValueText}</ThemedText>
        </View>
        <View style={[styles.livePill, !isLiveActive && styles.livePillPaused]}>
          <View style={[styles.liveDot, !isLiveActive && styles.liveDotPaused]} />
          <ThemedText style={[styles.liveText, !isLiveActive && styles.liveTextPaused]}>
            {streamStatusText}
          </ThemedText>
        </View>
      </View>

      <View style={styles.barsContainer} accessibilityLabel={caption}>
        {recent.map((value, index) => {
          const normalized = (value - minVal) / spread;
          const heightPct = Math.round(22 + normalized * 78);
          const isLatest = index === recent.length - 1;
          return (
            <View key={`sp-${index}`} style={styles.barColumn}>
              <View
                style={[
                  styles.bar,
                  {
                    height: `${heightPct}%`,
                    backgroundColor: isLatest ? EcoColors.primary : 'rgba(32, 98, 35, 0.28)',
                  },
                ]}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  caption: {
    fontSize: 12,
    color: EcoColors.outline,
    fontFamily: 'Inter_600SemiBold',
  },
  currentValue: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 26,
    color: EcoColors.onSurface,
    letterSpacing: -0.6,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(32, 98, 35, 0.1)',
  },
  livePillPaused: {
    backgroundColor: 'rgba(112, 122, 108, 0.12)',
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: EcoColors.primary,
  },
  liveDotPaused: {
    backgroundColor: EcoColors.outline,
  },
  liveText: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
  },
  liveTextPaused: {
    color: EcoColors.outline,
  },
  barsContainer: {
    height: 68,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingTop: 6,
  },
  barColumn: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '100%',
    borderRadius: 4,
    minHeight: 8,
  },
  emptyWrap: {
    paddingVertical: 14,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
    color: EcoColors.onSurface,
  },
  emptyBody: {
    fontSize: 13,
    color: EcoColors.outline,
    lineHeight: 18,
  },
});
