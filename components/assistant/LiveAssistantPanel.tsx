import { MaterialIcons } from '@expo/vector-icons';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionConfirmationCard } from '@/components/assistant/ActionConfirmationCard';
import { ThemedText } from '@/components/themed-text';
import { EcoColors } from '@/constants/theme';
import { useAgent } from '@/contexts/agent-context';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTranslation } from '@/i18n';
import { stopAssistantSpeech } from '@/services/agent/transports/live-session-transport';

interface LiveAssistantPanelProps {
  onClose: () => void;
}

export function LiveAssistantPanel({ onClose }: LiveAssistantPanelProps) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { strings } = useTranslation();
  const {
    messages,
    pendingAction,
    isProcessing,
    isUsageLimitReached,
    sendLiveTurn,
    confirmPendingAction,
    cancelPendingAction,
  } = useAgent();

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const cameraRef = useRef<CameraView>(null);

  const [isCameraEnabled, setIsCameraEnabled] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const [isRecording, setIsRecording] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const pulseScale = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion || (!isRecording && !isSpeaking)) {
      pulseScale.value = 1;
      return;
    }
    pulseScale.value = withRepeat(
      withTiming(1.12, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [isRecording, isSpeaking, pulseScale, reduceMotion]);

  useEffect(() => {
    return () => {
      void stopAssistantSpeech();
    };
  }, []);

  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  const showSettingsPrompt = (title: string, body: string) => {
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

  const handleToggleCamera = async () => {
    if (isCameraEnabled) {
      setIsCameraEnabled(false);
      setCameraReady(false);
      return;
    }

    const granted = cameraPermission?.granted
      ? true
      : (await requestCameraPermission()).granted;

    if (!granted) {
      showSettingsPrompt(
        strings.assistant.live.cameraPermissionDeniedTitle,
        strings.assistant.live.cameraPermissionDeniedBody,
      );
      return;
    }

    setIsCameraEnabled(true);
  };

  const captureOptionalFrame = async (): Promise<string | undefined> => {
    if (!isCameraEnabled || !cameraReady || !cameraRef.current) return undefined;
    try {
      const pic = await cameraRef.current.takePictureAsync({ quality: 0.75 });
      return pic?.uri;
    } catch {
      return undefined;
    }
  };

  const handleToggleSpeak = async () => {
    if (isProcessing || isUsageLimitReached) return;

    if (isRecording) {
      try {
        await audioRecorder.stop();
        setIsRecording(false);
        const audioUri = audioRecorder.uri ?? undefined;
        const frameUri = await captureOptionalFrame();
        if (audioUri) {
          await sendLiveTurn({
            audioUri,
            imageUri: frameUri,
            speakReply: true,
            onSpeechStart: () => setIsSpeaking(true),
            onSpeechEnd: () => setIsSpeaking(false),
          });
        }
      } catch {
        setIsRecording(false);
      }
      return;
    }

    await stopAssistantSpeech();
    setIsSpeaking(false);

    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      showSettingsPrompt(
        strings.assistant.live.micPermissionDeniedTitle,
        strings.assistant.live.micPermissionDeniedBody,
      );
      return;
    }

    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsRecording(true);
    } catch {
      setIsRecording(false);
    }
  };

  const handleAnalyzeCamera = async () => {
    if (!isCameraEnabled || !cameraReady || isProcessing || isUsageLimitReached) return;
    await stopAssistantSpeech();
    const frameUri = await captureOptionalFrame();
    if (!frameUri) return;
    await sendLiveTurn({
      imageUri: frameUri,
      promptText: strings.assistant.chat.defaultImagePrompt,
      speakReply: true,
      onSpeechStart: () => setIsSpeaking(true),
      onSpeechEnd: () => setIsSpeaking(false),
    });
  };

  const latestAssistant = [...messages]
    .reverse()
    .find((msg) => msg.role === 'assistant');

  const statusText = isRecording
    ? strings.assistant.live.micActive
    : isProcessing
      ? strings.assistant.live.thinkingStatus
      : isSpeaking
        ? strings.assistant.live.speakingStatus
        : strings.assistant.live.micReady;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: Math.max(insets.bottom, 16) + 120 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.liveHeaderCard}>
        <View style={styles.liveHeaderRow}>
          <Animated.View style={[styles.orb, isRecording && styles.orbRecording, orbStyle]}>
            <MaterialIcons
              name={isRecording ? 'graphic-eq' : isSpeaking ? 'volume-up' : 'mic'}
              size={28}
              color="#ffffff"
            />
          </Animated.View>
          <View style={styles.liveStatusTextWrap}>
            <ThemedText style={styles.liveTitle}>{strings.assistant.live.title}</ThemedText>
            <ThemedText style={styles.liveStatus}>{statusText}</ThemedText>
          </View>
          <TouchableOpacity
            style={styles.closeLiveBtn}
            onPress={() => {
              void stopAssistantSpeech();
              onClose();
            }}
            accessibilityLabel={strings.assistant.live.closeA11y}
          >
            <MaterialIcons name="chat-bubble-outline" size={20} color={EcoColors.primary} />
          </TouchableOpacity>
        </View>

        <ThemedText style={styles.subtitle}>{strings.assistant.live.subtitle}</ThemedText>

        {/* Camera Live Preview */}
        {isCameraEnabled ? (
          <View style={styles.cameraContainer}>
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              facing={facing}
              onCameraReady={() => setCameraReady(true)}
            />
            <View style={styles.cameraOverlayTop}>
              <View style={styles.cameraActivePill}>
                <View style={styles.cameraDot} />
                <ThemedText style={styles.cameraActiveText}>
                  {strings.assistant.live.cameraActive}
                </ThemedText>
              </View>
              <TouchableOpacity
                style={styles.cameraFlipBtn}
                onPress={() => setFacing((prev) => (prev === 'back' ? 'front' : 'back'))}
                accessibilityLabel={strings.assistant.live.flipCamera}
              >
                <MaterialIcons name="flip-camera-ios" size={20} color="#ffffff" />
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.cameraOffBox}>
            <MaterialIcons name="videocam-off" size={24} color={EcoColors.outline} />
            <ThemedText style={styles.cameraOffText}>
              {strings.assistant.live.cameraOff}
            </ThemedText>
          </View>
        )}

        {/* Live Controls */}
        <View style={styles.controlsRow}>
          <TouchableOpacity
            style={[
              styles.speakPrimaryBtn,
              isRecording && styles.speakRecordingBtn,
              (isProcessing || isUsageLimitReached) && styles.disabled,
            ]}
            onPress={() => void handleToggleSpeak()}
            disabled={isProcessing || isUsageLimitReached}
            accessibilityRole="button"
          >
            {isProcessing ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <MaterialIcons name={isRecording ? 'stop' : 'mic'} size={22} color="#ffffff" />
            )}
            <ThemedText style={styles.speakPrimaryText}>
              {isRecording
                ? strings.assistant.live.tapToStopAndSend
                : strings.assistant.live.tapToSpeak}
            </ThemedText>
          </TouchableOpacity>
        </View>

        <View style={styles.secondaryControlsRow}>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => void handleToggleCamera()}
            accessibilityRole="button"
          >
            <MaterialIcons
              name={isCameraEnabled ? 'videocam-off' : 'videocam'}
              size={18}
              color={EcoColors.primary}
            />
            <ThemedText style={styles.secondaryBtnText}>
              {isCameraEnabled
                ? strings.assistant.live.toggleCameraOff
                : strings.assistant.live.toggleCameraOn}
            </ThemedText>
          </TouchableOpacity>

          {isCameraEnabled && (
            <TouchableOpacity
              style={[styles.secondaryBtn, (!cameraReady || isProcessing) && styles.disabled]}
              onPress={() => void handleAnalyzeCamera()}
              disabled={!cameraReady || isProcessing || isUsageLimitReached}
              accessibilityRole="button"
            >
              <MaterialIcons name="center-focus-strong" size={18} color={EcoColors.primary} />
              <ThemedText style={styles.secondaryBtnText}>
                {strings.assistant.live.analyzeFrameButton}
              </ThemedText>
            </TouchableOpacity>
          )}

          {isSpeaking && (
            <TouchableOpacity
              style={styles.stopVoiceBtn}
              onPress={() => {
                void stopAssistantSpeech();
                setIsSpeaking(false);
              }}
            >
              <MaterialIcons name="volume-off" size={18} color={EcoColors.error} />
              <ThemedText style={styles.stopVoiceText}>
                {strings.assistant.live.stopVoice}
              </ThemedText>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {pendingAction && (
        <ActionConfirmationCard
          action={pendingAction}
          onConfirm={() => void confirmPendingAction()}
          onCancel={cancelPendingAction}
        />
      )}

      {latestAssistant && (
        <View style={styles.transcriptCard}>
          <ThemedText style={styles.transcriptLabel}>
            {strings.assistant.title}
          </ThemedText>
          <ThemedText style={styles.transcriptBody}>{latestAssistant.text}</ThemedText>
        </View>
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
  liveHeaderCard: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 24,
    padding: 18,
    gap: 14,
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 3,
  },
  liveHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  orb: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: EcoColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbRecording: {
    backgroundColor: EcoColors.error,
  },
  liveStatusTextWrap: {
    flex: 1,
    gap: 2,
  },
  liveTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 18,
    color: EcoColors.onSurface,
  },
  liveStatus: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
  },
  closeLiveBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: EcoColors.outline,
  },
  cameraContainer: {
    height: 240,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#111d15',
    position: 'relative',
  },
  camera: {
    flex: 1,
  },
  cameraOverlayTop: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cameraActivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: 'rgba(17, 29, 21, 0.72)',
  },
  cameraDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#4CAF50',
  },
  cameraActiveText: {
    fontSize: 11,
    color: '#ffffff',
    fontFamily: 'Inter_600SemiBold',
  },
  cameraFlipBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(17, 29, 21, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraOffBox: {
    height: 96,
    borderRadius: 18,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cameraOffText: {
    fontSize: 12,
    color: EcoColors.outline,
  },
  controlsRow: {
    flexDirection: 'row',
  },
  speakPrimaryBtn: {
    flex: 1,
    minHeight: 54,
    borderRadius: 18,
    backgroundColor: EcoColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  speakRecordingBtn: {
    backgroundColor: EcoColors.error,
  },
  speakPrimaryText: {
    fontSize: 16,
    fontFamily: 'Manrope_700Bold',
    color: '#ffffff',
  },
  secondaryControlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  secondaryBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: EcoColors.surfaceContainerLow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.primary,
  },
  stopVoiceBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#fff4f2',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stopVoiceText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    color: EcoColors.error,
  },
  transcriptCard: {
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 20,
    padding: 16,
    gap: 6,
  },
  transcriptLabel: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: EcoColors.outline,
  },
  transcriptBody: {
    fontSize: 14,
    lineHeight: 21,
    color: EcoColors.onSurface,
  },
  disabled: {
    opacity: 0.5,
  },
});
