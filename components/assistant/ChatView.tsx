import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionConfirmationCard } from '@/components/assistant/ActionConfirmationCard';
import { ThemedText } from '@/components/themed-text';
import { EcoColors } from '@/constants/theme';
import { useAgent } from '@/contexts/agent-context';
import { useSensorContext } from '@/contexts/sensor-context';
import { useTranslation } from '@/i18n';
import { DAILY_TURN_LIMIT } from '@/services/agent/memory';
import { getConfiguredProxyUrl } from '@/services/agent/transports/llm-proxy-transport';
import { speakAssistantText } from '@/services/agent/transports/live-session-transport';

export function ChatView() {
  const insets = useSafeAreaInsets();
  const { locale, t, strings } = useTranslation();
  const { connectionStatus, isMockData } = useSensorContext();
  const {
    messages,
    pendingAction,
    isHistoryLoading,
    isProcessing,
    activeToolName,
    errorMessage,
    dailyUsage,
    isUsageLimitReached,
    sendChatMessage,
    confirmPendingAction,
    cancelPendingAction,
  } = useAgent();

  const [inputText, setInputText] = useState('');
  const [attachedImageUri, setAttachedImageUri] = useState<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const hasProxy = Boolean(getConfiguredProxyUrl());
  const isControllerOffline = !isMockData && connectionStatus !== 'connected';

  useEffect(() => {
    const timer = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
    return () => clearTimeout(timer);
  }, [messages.length, pendingAction?.id, isProcessing]);

  const showDeniedAlert = (title: string, body: string) => {
    Alert.alert(title, body, [
      { text: strings.common.cancel, style: 'cancel' },
      {
        text: strings.common.openSettings,
        onPress: () => {
          void Linking.openSettings();
        },
      },
    ]);
  };

  const handlePickGallery = async () => {
    const current = await ImagePicker.getMediaLibraryPermissionsAsync();
    const granted = current.granted
      ? true
      : (await ImagePicker.requestMediaLibraryPermissionsAsync()).granted;

    if (!granted) {
      showDeniedAlert(
        strings.plantSettings.permissions.galleryDeniedTitle,
        strings.plantSettings.permissions.galleryDeniedBody,
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!result.canceled && result.assets[0]?.uri) {
      setAttachedImageUri(result.assets[0].uri);
    }
  };

  const handleTakePhoto = async () => {
    const current = await ImagePicker.getCameraPermissionsAsync();
    const granted = current.granted
      ? true
      : (await ImagePicker.requestCameraPermissionsAsync()).granted;

    if (!granted) {
      showDeniedAlert(
        strings.plantSettings.permissions.cameraDeniedTitle,
        strings.plantSettings.permissions.cameraDeniedBody,
      );
      return;
    }

    try {
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setAttachedImageUri(result.assets[0].uri);
      }
    } catch {
      Alert.alert(
        strings.plantSettings.permissions.cameraUnavailableTitle,
        strings.plantSettings.permissions.cameraUnavailableBody,
      );
    }
  };

  const handleSend = () => {
    const trimmed = inputText.trim();
    if ((!trimmed && !attachedImageUri) || isProcessing || isUsageLimitReached) return;
    const img = attachedImageUri ?? undefined;
    setInputText('');
    setAttachedImageUri(null);
    void sendChatMessage(trimmed, img);
  };

  const suggestions = [
    strings.assistant.chat.suggestions.humidity,
    strings.assistant.chat.suggestions.status,
    strings.assistant.chat.suggestions.waterNow,
    strings.assistant.chat.suggestions.checkPlant,
  ];

  const toolStatusLabel = activeToolName
    ? t('assistant.chat.runningToolStatus', {
        tool: strings.assistant.chat.toolLabels[activeToolName] ?? activeToolName,
      })
    : strings.assistant.chat.typingStatus;

  const bottomBarOffset = Math.max(insets.bottom, 16) + 92;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 96 : 0}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {!hasProxy && (
          <View style={styles.warnBanner}>
            <MaterialIcons name="vpn-key" size={18} color="#9a5c00" />
            <ThemedText style={styles.warnBannerText}>
              {strings.assistant.errors.proxyNotConfigured}
            </ThemedText>
          </View>
        )}

        {isControllerOffline && (
          <View style={styles.offlineBanner}>
            <MaterialIcons name="bluetooth-disabled" size={16} color={EcoColors.error} />
            <ThemedText style={styles.offlineBannerText}>
              {strings.assistant.errors.offlineNotice}
            </ThemedText>
          </View>
        )}

        {isUsageLimitReached && (
          <View style={styles.errorBanner}>
            <MaterialIcons name="hourglass-empty" size={16} color={EcoColors.error} />
            <ThemedText style={styles.errorBannerText}>
              {t('assistant.errors.usageLimitReached', { limit: DAILY_TURN_LIMIT })}
            </ThemedText>
          </View>
        )}

        {errorMessage && !isUsageLimitReached && (
          <View style={styles.errorBanner}>
            <MaterialIcons name="error-outline" size={16} color={EcoColors.error} />
            <ThemedText style={styles.errorBannerText}>{errorMessage}</ThemedText>
          </View>
        )}

        {isHistoryLoading ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="small" color={EcoColors.primary} />
            <ThemedText style={styles.loadingText}>
              {strings.common.loadingPreferences}
            </ThemedText>
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <MaterialIcons name="auto-awesome" size={26} color={EcoColors.primary} />
            </View>
            <ThemedText style={styles.emptyTitle}>
              {strings.assistant.chat.emptyTitle}
            </ThemedText>
            <ThemedText style={styles.emptyBody}>
              {strings.assistant.chat.emptyBody}
            </ThemedText>
          </View>
        ) : (
          <View style={styles.messagesList}>
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <View
                  key={msg.id}
                  style={[
                    styles.bubble,
                    isUser ? styles.userBubble : styles.assistantBubble,
                    msg.isError && styles.errorBubble,
                  ]}
                >
                  {msg.source === 'live' && (
                    <ThemedText
                      style={[
                        styles.sourceTag,
                        isUser ? styles.sourceTagUser : styles.sourceTagAssistant,
                      ]}
                    >
                      {strings.assistant.chat.liveTag}
                    </ThemedText>
                  )}

                  {msg.imageUri && (
                    <Image
                      source={{ uri: msg.imageUri }}
                      style={styles.messageImage}
                      contentFit="cover"
                    />
                  )}

                  <View style={styles.bubbleTextRow}>
                    <ThemedText
                      style={[
                        styles.bubbleText,
                        isUser ? styles.userBubbleText : styles.assistantBubbleText,
                      ]}
                    >
                      {msg.text}
                    </ThemedText>
                    {!isUser && !msg.isError && (
                      <TouchableOpacity
                        style={styles.speakBtn}
                        onPress={() => speakAssistantText(msg.text, locale)}
                        accessibilityLabel={strings.assistant.chat.listenReplyA11y}
                      >
                        <MaterialIcons name="volume-up" size={16} color={EcoColors.primary} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {isProcessing && (
          <View style={styles.typingPill}>
            <ActivityIndicator size="small" color={EcoColors.primary} />
            <ThemedText style={styles.typingText}>{toolStatusLabel}</ThemedText>
          </View>
        )}

        {pendingAction && (
          <ActionConfirmationCard
            action={pendingAction}
            onConfirm={() => void confirmPendingAction()}
            onCancel={cancelPendingAction}
          />
        )}
      </ScrollView>

      {/* Bottom Composer Area (positioned safely above floating TabBar) */}
      <View style={[styles.composerWrap, { paddingBottom: bottomBarOffset }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.suggestionsRow}
          keyboardShouldPersistTaps="handled"
        >
          {suggestions.map((text) => (
            <TouchableOpacity
              key={text}
              style={styles.suggestionChip}
              onPress={() => void sendChatMessage(text)}
              disabled={isProcessing || isUsageLimitReached}
            >
              <ThemedText style={styles.suggestionText}>{text}</ThemedText>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {attachedImageUri && (
          <View style={styles.attachmentPreviewRow}>
            <Image
              source={{ uri: attachedImageUri }}
              style={styles.attachmentThumb}
              contentFit="cover"
            />
            <ThemedText style={styles.attachmentLabel} numberOfLines={1}>
              {strings.assistant.chat.photoAttachedLabel}
            </ThemedText>
            <TouchableOpacity
              onPress={() => setAttachedImageUri(null)}
              accessibilityLabel={strings.assistant.chat.removePhotoA11y}
              style={styles.removeAttachBtn}
            >
              <MaterialIcons name="close" size={18} color={EcoColors.outline} />
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.inputBar}>
          <TouchableOpacity
            style={styles.mediaBtn}
            onPress={() => void handlePickGallery()}
            accessibilityLabel={strings.assistant.chat.attachGalleryA11y}
          >
            <MaterialIcons name="photo-library" size={20} color={EcoColors.primary} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.mediaBtn}
            onPress={() => void handleTakePhoto()}
            accessibilityLabel={strings.assistant.chat.takePhotoA11y}
          >
            <MaterialIcons name="photo-camera" size={20} color={EcoColors.primary} />
          </TouchableOpacity>

          <TextInput
            value={inputText}
            onChangeText={setInputText}
            placeholder={strings.assistant.chat.inputPlaceholder}
            placeholderTextColor={EcoColors.outline}
            style={styles.textInput}
            multiline
            maxLength={500}
            returnKeyType="send"
            onSubmitEditing={handleSend}
          />

          <TouchableOpacity
            style={[
              styles.sendBtn,
              ((!inputText.trim() && !attachedImageUri) || isProcessing || isUsageLimitReached) &&
                styles.sendBtnDisabled,
            ]}
            onPress={handleSend}
            disabled={(!inputText.trim() && !attachedImageUri) || isProcessing || isUsageLimitReached}
            accessibilityLabel={strings.assistant.chat.sendA11y}
          >
            <MaterialIcons name="send" size={19} color="#ffffff" />
          </TouchableOpacity>
        </View>

        <ThemedText style={styles.usageText}>
          {t('assistant.usageCounter', { used: dailyUsage.count, limit: DAILY_TURN_LIMIT })}
        </ThemedText>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 10,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#f8ecd6',
  },
  warnBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: '#6b4300',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 14,
    backgroundColor: '#fff4f2',
  },
  offlineBannerText: {
    flex: 1,
    fontSize: 12,
    color: EcoColors.error,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 14,
    backgroundColor: EcoColors.errorContainer,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: EcoColors.onErrorContainer,
  },
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 32,
  },
  loadingText: {
    fontSize: 13,
    color: EcoColors.outline,
  },
  emptyCard: {
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 24,
    padding: 22,
    gap: 10,
    alignItems: 'flex-start',
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 18,
    color: EcoColors.onSurface,
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 20,
    color: EcoColors.onSurfaceVariant,
  },
  messagesList: {
    gap: 10,
  },
  bubble: {
    maxWidth: '88%',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 6,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: EcoColors.primary,
    borderBottomRightRadius: 6,
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    borderColor: '#e0ead8',
  },
  errorBubble: {
    backgroundColor: '#fff4f2',
    borderColor: '#f3d1cc',
  },
  sourceTag: {
    fontSize: 10,
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sourceTagUser: {
    color: 'rgba(255,255,255,0.8)',
  },
  sourceTagAssistant: {
    color: EcoColors.tertiary,
  },
  messageImage: {
    width: 180,
    height: 135,
    borderRadius: 12,
  },
  bubbleTextRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
    flexShrink: 1,
  },
  userBubbleText: {
    color: '#ffffff',
  },
  assistantBubbleText: {
    color: EcoColors.onSurface,
  },
  speakBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typingPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 16,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  typingText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
  },
  composerWrap: {
    backgroundColor: EcoColors.background,
    borderTopWidth: 1,
    borderTopColor: '#dce6d5',
    paddingTop: 8,
    paddingHorizontal: 14,
    gap: 8,
  },
  suggestionsRow: {
    gap: 8,
    paddingRight: 12,
  },
  suggestionChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dce6d5',
    justifyContent: 'center',
  },
  suggestionText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
  },
  attachmentPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 6,
    borderRadius: 14,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  attachmentThumb: {
    width: 40,
    height: 40,
    borderRadius: 10,
  },
  attachmentLabel: {
    flex: 1,
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
  },
  removeAttachBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    backgroundColor: '#ffffff',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#d9e3d2',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  mediaBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    minHeight: 40,
    maxHeight: 96,
    paddingVertical: 8,
    paddingHorizontal: 4,
    fontSize: 14,
    color: EcoColors.onSurface,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: EcoColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  usageText: {
    fontSize: 10,
    color: EcoColors.outline,
    textAlign: 'right',
  },
});
