import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { EcoColors } from '@/constants/theme';
import { useTranslation } from '@/i18n';
import type { PendingHardwareAction } from '@/services/agent/types';

interface ActionConfirmationCardProps {
  action: PendingHardwareAction;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ActionConfirmationCard({
  action,
  onConfirm,
  onCancel,
}: ActionConfirmationCardProps) {
  const { strings } = useTranslation();
  const isExecuting = action.status === 'executing';

  return (
    <View style={styles.card} accessibilityRole="alert">
      <View style={styles.headerRow}>
        <View style={styles.badge}>
          <MaterialIcons name="verified-user" size={14} color={EcoColors.primary} />
          <ThemedText style={styles.badgeText}>
            {strings.assistant.actions.confirmationRequiredBadge}
          </ThemedText>
        </View>
      </View>

      <ThemedText style={styles.title}>{action.title}</ThemedText>
      <ThemedText style={styles.summary}>{action.summary}</ThemedText>

      {action.details.length > 0 && (
        <View style={styles.detailsBox}>
          {action.details.map((item, idx) => (
            <ThemedText key={`det-${idx}`} style={styles.detailItem}>
              • {item}
            </ThemedText>
          ))}
        </View>
      )}

      <View style={styles.buttonsRow}>
        <TouchableOpacity
          style={[styles.cancelButton, isExecuting && styles.disabled]}
          onPress={onCancel}
          disabled={isExecuting}
          accessibilityRole="button"
        >
          <ThemedText style={styles.cancelText}>
            {strings.assistant.actions.cancelButton}
          </ThemedText>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.confirmButton, isExecuting && styles.disabled]}
          onPress={onConfirm}
          disabled={isExecuting}
          accessibilityRole="button"
        >
          {isExecuting ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <MaterialIcons name="check" size={18} color="#ffffff" />
          )}
          <ThemedText style={styles.confirmText}>
            {isExecuting
              ? strings.assistant.actions.executing
              : strings.assistant.actions.confirmButton}
          </ThemedText>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1.5,
    borderColor: EcoColors.primary,
    gap: 10,
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: '#e7f4e4',
  },
  badgeText: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  title: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 16,
    color: EcoColors.onSurface,
  },
  summary: {
    fontSize: 14,
    lineHeight: 20,
    color: EcoColors.onSurfaceVariant,
  },
  detailsBox: {
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  detailItem: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurface,
  },
  buttonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  cancelButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: '#f1f4ee',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  confirmButton: {
    flex: 1.3,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: EcoColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmText: {
    fontSize: 14,
    fontFamily: 'Manrope_700Bold',
    color: '#ffffff',
  },
  disabled: {
    opacity: 0.55,
  },
});
