import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { getPlantImageSource, PLANT_IMAGE_OPTIONS } from '@/constants/plant-images';
import { EcoColors } from '@/constants/theme';
import { GardenPreferences, useWidgetPreferences } from '@/contexts/widget-preferences-context';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useTranslation } from '@/i18n';

interface PlantSettingsPanelProps {
  visible: boolean;
  onClose: () => void;
}

const OPEN_DURATION_MS = 380;
const CLOSE_DURATION_MS = 320;

interface PanelBodyProps {
  onClose: () => void;
}

function PlantSettingsPanelBody({ onClose }: PanelBodyProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { t, strings } = useTranslation();
  const { preferences, isLoaded, loadError, savePreferences } = useWidgetPreferences();

  const [draft, setDraft] = useState<GardenPreferences>(preferences);
  const [isSaving, setIsSaving] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [permissionNotice, setPermissionNotice] = useState<{ title: string; body: string } | null>(null);

  const offscreenY = -Math.max(windowHeight, 800);
  const translateY = useSharedValue(reduceMotion ? 0 : offscreenY);
  const backdropOpacity = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (isClosing) {
      if (reduceMotion) {
        onClose();
        return;
      }

      backdropOpacity.value = withTiming(0, {
        duration: CLOSE_DURATION_MS - 40,
        easing: Easing.in(Easing.quad),
      });
      translateY.value = withTiming(
        offscreenY,
        {
          duration: CLOSE_DURATION_MS,
          easing: Easing.bezier(0.4, 0, 1, 1),
        },
        (finished) => {
          if (finished) {
            runOnJS(onClose)();
          }
        },
      );
      return;
    }

    if (reduceMotion) {
      translateY.value = 0;
      backdropOpacity.value = 1;
      return;
    }

    backdropOpacity.value = withTiming(1, {
      duration: 280,
      easing: Easing.out(Easing.quad),
    });
    translateY.value = withTiming(0, {
      duration: OPEN_DURATION_MS,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
    });
  }, [backdropOpacity, isClosing, offscreenY, onClose, reduceMotion, translateY]);

  const handleClose = useCallback(() => {
    if (isClosing) return;
    if (reduceMotion) {
      onClose();
      return;
    }
    setIsClosing(true);
  }, [isClosing, onClose, reduceMotion]);

  const curtainStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  const showPermissionDeniedAlert = (title: string, body: string) => {
    setPermissionNotice({ title, body });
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

  const handlePickFromGallery = async () => {
    setPermissionNotice(null);
    const current = await ImagePicker.getMediaLibraryPermissionsAsync();
    const granted = current.granted
      ? true
      : (await ImagePicker.requestMediaLibraryPermissionsAsync()).granted;

    if (!granted) {
      showPermissionDeniedAlert(
        strings.plantSettings.permissions.galleryDeniedTitle,
        strings.plantSettings.permissions.galleryDeniedBody,
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });

    if (!result.canceled && result.assets[0]?.uri) {
      setDraft((prev) => ({ ...prev, plantImage: result.assets[0].uri }));
    }
  };

  const handleTakePhoto = async () => {
    setPermissionNotice(null);
    const current = await ImagePicker.getCameraPermissionsAsync();
    const granted = current.granted
      ? true
      : (await ImagePicker.requestCameraPermissionsAsync()).granted;

    if (!granted) {
      showPermissionDeniedAlert(
        strings.plantSettings.permissions.cameraDeniedTitle,
        strings.plantSettings.permissions.cameraDeniedBody,
      );
      return;
    }

    try {
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setDraft((prev) => ({ ...prev, plantImage: result.assets[0].uri }));
      }
    } catch (error) {
      console.warn('[PlantSettingsPanel] Camera error:', error);
      Alert.alert(
        strings.plantSettings.permissions.cameraUnavailableTitle,
        strings.plantSettings.permissions.cameraUnavailableBody,
      );
    }
  };

  const handleSave = async () => {
    const isPreset = PLANT_IMAGE_OPTIONS.some((option) => option.id === draft.plantImage);
    const isLocalOrWebUri = /^(file:\/\/|content:\/\/|ph:\/\/|assets-library:\/\/|https?:\/\/)/i.test(
      draft.plantImage,
    );

    if (draft.plantImage.length > 0 && !isPreset && !isLocalOrWebUri) {
      Alert.alert(strings.plantSettings.invalidImageTitle, strings.plantSettings.invalidImageBody);
      return;
    }

    setIsSaving(true);
    try {
      await savePreferences({
        ...preferences,
        plantName: draft.plantName.trim() || strings.plantCard.defaultName,
        plantSpecies: draft.plantSpecies.trim(),
        plantImage: draft.plantImage || PLANT_IMAGE_OPTIONS[0].id,
      });
      handleClose();
    } catch (error) {
      console.warn('[PlantSettingsPanel] Failed to save preferences:', error);
      Alert.alert(strings.plantSettings.saveErrorTitle, strings.plantSettings.saveErrorBody);
    } finally {
      setIsSaving(false);
    }
  };

  const isCustomImage =
    draft.plantImage.length > 0 &&
    !PLANT_IMAGE_OPTIONS.some((option) => option.id === draft.plantImage);

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.backdrop, backdropStyle]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityLabel={strings.common.close}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.curtain,
          {
            paddingTop: Math.max(insets.top, 12),
            maxHeight: windowHeight * 0.92,
          },
          curtainStyle,
        ]}
      >
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.iconButton}
            onPress={handleClose}
            accessibilityLabel={strings.common.close}
          >
            <MaterialIcons name="close" size={24} color={EcoColors.primary} />
          </TouchableOpacity>
          <ThemedText style={styles.headerTitle}>{strings.plantSettings.title}</ThemedText>
          <TouchableOpacity
            style={[styles.saveButton, isSaving && styles.disabledButton]}
            onPress={() => void handleSave()}
            disabled={isSaving || !isLoaded}
          >
            <ThemedText style={styles.saveButtonText}>
              {isSaving ? strings.common.saving : strings.common.save}
            </ThemedText>
          </TouchableOpacity>
        </View>

        {!isLoaded ? (
          <View style={styles.loadingContainer}>
            <ThemedText style={styles.loadingText}>{strings.common.loadingPreferences}</ThemedText>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(insets.bottom, 20) + 12 },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {loadError && <ThemedText style={styles.errorText}>{loadError}</ThemedText>}

            <View style={styles.section}>
              <ThemedText style={styles.sectionTitle}>{strings.plantSettings.title}</ThemedText>
              <ThemedText style={styles.helperText}>{strings.plantSettings.helper}</ThemedText>

              <ThemedText style={styles.fieldLabel}>{strings.plantSettings.nameLabel}</ThemedText>
              <TextInput
                value={draft.plantName}
                onChangeText={(plantName) => setDraft((current) => ({ ...current, plantName }))}
                placeholder={strings.plantSettings.namePlaceholder}
                placeholderTextColor={EcoColors.outline}
                style={styles.input}
                maxLength={60}
              />

              <ThemedText style={styles.fieldLabel}>{strings.plantSettings.speciesLabel}</ThemedText>
              <TextInput
                value={draft.plantSpecies}
                onChangeText={(plantSpecies) => setDraft((current) => ({ ...current, plantSpecies }))}
                placeholder={strings.plantSettings.speciesPlaceholder}
                placeholderTextColor={EcoColors.outline}
                style={styles.input}
                maxLength={80}
              />

              <ThemedText style={styles.fieldLabel}>{strings.plantSettings.availablePhotos}</ThemedText>
              <View style={styles.imageOptions}>
                {PLANT_IMAGE_OPTIONS.map((option) => {
                  const optionLabel = t(option.labelKey);
                  return (
                    <TouchableOpacity
                      key={option.id}
                      style={[
                        styles.imageOption,
                        draft.plantImage === option.id && styles.imageOptionSelected,
                      ]}
                      onPress={() => {
                        setPermissionNotice(null);
                        setDraft((current) => ({ ...current, plantImage: option.id }));
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={t('plantSettings.usePhotoA11y', { label: optionLabel })}
                    >
                      <Image source={option.source} style={styles.optionImage} contentFit="cover" />
                      <ThemedText style={styles.optionLabel}>{optionLabel}</ThemedText>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <ThemedText style={styles.fieldLabel}>{strings.plantSettings.ownImageLabel}</ThemedText>
              <ThemedText style={styles.helperText}>{strings.plantSettings.ownImageHelper}</ThemedText>

              <View style={styles.mediaActions}>
                <TouchableOpacity
                  style={styles.mediaButton}
                  onPress={() => void handlePickFromGallery()}
                  accessibilityRole="button"
                  accessibilityLabel={strings.plantSettings.chooseFromGalleryA11y}
                >
                  <View style={styles.mediaIconWrap}>
                    <MaterialIcons name="photo-library" size={20} color={EcoColors.primary} />
                  </View>
                  <ThemedText style={styles.mediaButtonText}>
                    {strings.plantSettings.chooseFromGallery}
                  </ThemedText>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.mediaButton}
                  onPress={() => void handleTakePhoto()}
                  accessibilityRole="button"
                  accessibilityLabel={strings.plantSettings.takePhotoA11y}
                >
                  <View style={styles.mediaIconWrap}>
                    <MaterialIcons name="photo-camera" size={20} color={EcoColors.primary} />
                  </View>
                  <ThemedText style={styles.mediaButtonText}>
                    {strings.plantSettings.takePhoto}
                  </ThemedText>
                </TouchableOpacity>
              </View>

              {permissionNotice && (
                <View style={styles.permissionBanner}>
                  <MaterialIcons name="lock-outline" size={20} color="#9b2c2c" />
                  <View style={styles.permissionBannerText}>
                    <ThemedText style={styles.permissionBannerTitle}>
                      {permissionNotice.title}
                    </ThemedText>
                    <ThemedText style={styles.permissionBannerBody}>
                      {permissionNotice.body}
                    </ThemedText>
                    <TouchableOpacity
                      style={styles.settingsLinkButton}
                      onPress={() => void Linking.openSettings()}
                    >
                      <ThemedText style={styles.settingsLinkText}>
                        {strings.common.openSettings}
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {isCustomImage && (
                <View style={styles.customPreviewRow}>
                  <Image
                    source={getPlantImageSource(draft.plantImage)}
                    style={styles.imagePreview}
                    contentFit="cover"
                  />
                  <TouchableOpacity
                    style={styles.resetPhotoBtn}
                    onPress={() =>
                      setDraft((current) => ({ ...current, plantImage: PLANT_IMAGE_OPTIONS[0].id }))
                    }
                  >
                    <MaterialIcons name="refresh" size={16} color={EcoColors.primary} />
                    <ThemedText style={styles.resetPhotoText}>
                      {strings.plantSettings.removeCustomPhoto}
                    </ThemedText>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </ScrollView>
        )}

        <View style={styles.curtainHandleWrap}>
          <View style={styles.curtainHandle} />
        </View>
      </Animated.View>
    </View>
  );
}

export function PlantSettingsPanel({ visible, onClose }: PlantSettingsPanelProps) {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <PlantSettingsPanelBody onClose={onClose} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(17, 26, 15, 0.42)',
  },
  curtain: {
    width: '100%',
    backgroundColor: EcoColors.background,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 16,
  },
  header: {
    minHeight: 60,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#dce6d5',
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(112, 122, 108, 0.08)',
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: 'Manrope_800ExtraBold',
    color: EcoColors.primary,
  },
  saveButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: EcoColors.primary,
  },
  disabledButton: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: '#ffffff',
    fontWeight: '700',
  },
  loadingContainer: {
    padding: 32,
    alignItems: 'center',
  },
  loadingText: {
    color: EcoColors.primary,
  },
  content: {
    padding: 20,
  },
  section: {
    padding: 18,
    borderRadius: 24,
    backgroundColor: '#eff6e7',
  },
  sectionTitle: {
    fontSize: 20,
    fontFamily: 'Manrope_800ExtraBold',
    color: '#171d14',
    marginBottom: 4,
  },
  helperText: {
    color: '#707a6c',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#40493d',
    marginTop: 10,
    marginBottom: 6,
  },
  input: {
    minHeight: 48,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    paddingHorizontal: 14,
    marginBottom: 6,
    color: '#171d14',
    borderWidth: 1,
    borderColor: '#dce6d5',
  },
  imageOptions: {
    flexDirection: 'row',
    gap: 12,
  },
  imageOption: {
    flex: 1,
    padding: 6,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: '#ffffff',
  },
  imageOptionSelected: {
    borderColor: EcoColors.primary,
  },
  optionImage: {
    width: '100%',
    height: 90,
    borderRadius: 11,
  },
  optionLabel: {
    fontSize: 12,
    color: '#40493d',
    textAlign: 'center',
    marginVertical: 6,
  },
  mediaActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  mediaButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dce6d5',
  },
  mediaIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaButtonText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    color: '#171d14',
  },
  permissionBanner: {
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#fff0f0',
    borderWidth: 1,
    borderColor: '#f5c2c2',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  permissionBannerText: {
    flex: 1,
    gap: 4,
  },
  permissionBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#9b2c2c',
  },
  permissionBannerBody: {
    fontSize: 12,
    color: '#6b2020',
    lineHeight: 17,
  },
  settingsLinkButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#ffffff',
  },
  settingsLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: EcoColors.primary,
  },
  customPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  imagePreview: {
    width: 84,
    height: 84,
    borderRadius: 16,
    backgroundColor: '#dce6d5',
  },
  resetPhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dce6d5',
  },
  resetPhotoText: {
    fontSize: 12,
    fontWeight: '600',
    color: EcoColors.primary,
  },
  errorText: {
    color: '#9b2c2c',
    backgroundColor: '#fff0f0',
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
  curtainHandleWrap: {
    alignItems: 'center',
    paddingVertical: 8,
    backgroundColor: EcoColors.background,
  },
  curtainHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#c7d0c0',
  },
});
