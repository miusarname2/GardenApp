import { MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Alert, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChatView } from '@/components/assistant/ChatView';
import { LiveAssistantPanel } from '@/components/assistant/LiveAssistantPanel';
import { ThemedText } from '@/components/themed-text';
import { EcoColors } from '@/constants/theme';
import { useAgent } from '@/contexts/agent-context';
import { useTranslation } from '@/i18n';
import type { AgentMode } from '@/services/agent/types';

export default function ManualScreen() {
  const { strings } = useTranslation();
  const { messages, clearHistory } = useAgent();
  const [mode, setMode] = useState<AgentMode>('chat');

  const handleClear = () => {
    Alert.alert(
      strings.assistant.confirmClearTitle,
      strings.assistant.confirmClearBody,
      [
        { text: strings.common.cancel, style: 'cancel' },
        {
          text: strings.assistant.confirmClearAction,
          style: 'destructive',
          onPress: () => {
            void clearHistory();
          },
        },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.topBar}>
        <View style={styles.headerContent}>
          <View style={styles.headerLeft}>
            <ThemedText style={styles.headerTitle}>{strings.appName}</ThemedText>
            <ThemedText style={styles.headerSubtitle}>{strings.assistant.title}</ThemedText>
          </View>

          <View style={styles.headerActions}>
            <View style={styles.modeSwitch}>
              <TouchableOpacity
                style={[styles.modePill, mode === 'chat' && styles.modePillActive]}
                onPress={() => setMode('chat')}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === 'chat' }}
              >
                <MaterialIcons
                  name="chat-bubble-outline"
                  size={15}
                  color={mode === 'chat' ? '#ffffff' : EcoColors.onSurfaceVariant}
                />
                <ThemedText style={[styles.modeText, mode === 'chat' && styles.modeTextActive]}>
                  {strings.assistant.modeChat}
                </ThemedText>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modePill, mode === 'live' && styles.modePillActive]}
                onPress={() => setMode('live')}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === 'live' }}
              >
                <MaterialIcons
                  name="graphic-eq"
                  size={15}
                  color={mode === 'live' ? '#ffffff' : EcoColors.onSurfaceVariant}
                />
                <ThemedText style={[styles.modeText, mode === 'live' && styles.modeTextActive]}>
                  {strings.assistant.modeLive}
                </ThemedText>
              </TouchableOpacity>
            </View>

            {messages.length > 0 && (
              <TouchableOpacity
                style={styles.clearButton}
                onPress={handleClear}
                accessibilityLabel={strings.assistant.clearHistoryA11y}
              >
                <MaterialIcons name="delete-outline" size={20} color={EcoColors.outline} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </SafeAreaView>

      <View style={styles.content}>
        {mode === 'chat' ? (
          <ChatView />
        ) : (
          <LiveAssistantPanel onClose={() => setMode('chat')} />
        )}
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
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    gap: 8,
  },
  headerLeft: {
    flexShrink: 1,
  },
  headerTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 20,
    color: EcoColors.primary,
    letterSpacing: -0.7,
  },
  headerSubtitle: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.outline,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modeSwitch: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 16,
    backgroundColor: '#dde8d4',
    gap: 2,
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: 13,
  },
  modePillActive: {
    backgroundColor: EcoColors.primary,
  },
  modeText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.onSurfaceVariant,
  },
  modeTextActive: {
    color: '#ffffff',
  },
  clearButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(112, 122, 108, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
  },
});
