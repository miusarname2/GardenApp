import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { Device } from 'react-native-ble-plx';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CatalogoEspeciesPanel } from '@/components/farm/CatalogoEspeciesPanel';
import { DiagnosticoPanel } from '@/components/farm/DiagnosticoPanel';
import { FarmPredioPanel } from '@/components/farm/FarmPredioPanel';
import { PlanificadorProyectoPanel } from '@/components/farm/PlanificadorProyectoPanel';
import { PlantSettingsPanel } from '@/components/PlantSettingsPanel';
import { ThemedText } from '@/components/themed-text';
import { bleManager } from '@/constants/ble';
import { EcoColors } from '@/constants/theme';
import { useFarm } from '@/contexts/farm-context';
import { useSensorContext } from '@/contexts/sensor-context';
import { useTranslation } from '@/i18n';
import { isAiProxyConfigured } from '@/services/agent/ai-proxy-client';

const PulseCircle = ({ delay = 0 }: { delay?: number }) => {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(0.8);

  useEffect(() => {
    scale.value = withRepeat(
      withDelay(
        delay,
        withTiming(1.5, { duration: 3000, easing: Easing.out(Easing.quad) }),
      ),
      -1,
      false,
    );
    opacity.value = withRepeat(
      withDelay(
        delay,
        withTiming(0, { duration: 3000, easing: Easing.out(Easing.quad) }),
      ),
      -1,
      false,
    );
  }, [delay, opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  return <Animated.View style={[styles.pulseCircle, animatedStyle]} />;
};

export default function SettingsScreen() {
  const { strings } = useTranslation();
  const [isScanning, setIsScanning] = useState(false);
  const [devices, setDevices] = useState<Record<string, Device>>({});
  const [currentPage, setCurrentPage] = useState(1);
  const [isPlantPanelOpen, setIsPlantPanelOpen] = useState(false);
  const [isFarmPanelOpen, setIsFarmPanelOpen] = useState(false);
  const [isDiagnosticoPanelOpen, setIsDiagnosticoPanelOpen] = useState(false);
  const [isCatalogoPanelOpen, setIsCatalogoPanelOpen] = useState(false);
  const [isPlanificadorPanelOpen, setIsPlanificadorPanelOpen] = useState(false);
  const PAGE_SIZE = 6;

  const { activeFinca, activePredio, diagnostico, especies, selectedSpeciesIds, proyectos } =
    useFarm();

  const {
    connectionStatus,
    isMockData,
    deviceName,
    error: sensorError,
    setMockMode,
    reconnect,
    allSensors,
    activeSensorId,
    setActiveSensor,
    addSensor,
    removeSensor,
  } = useSensorContext();

  const manager = bleManager;
  const scanTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const requestPermissions = async () => {
    if (Platform.OS === 'android') {
      if (Platform.Version >= 31) {
        const result = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
          PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        ]);
        return (
          result['android.permission.BLUETOOTH_SCAN'] === PermissionsAndroid.RESULTS.GRANTED &&
          result['android.permission.BLUETOOTH_CONNECT'] === PermissionsAndroid.RESULTS.GRANTED &&
          result['android.permission.ACCESS_FINE_LOCATION'] === PermissionsAndroid.RESULTS.GRANTED
        );
      } else {
        const result = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        );
        return result === PermissionsAndroid.RESULTS.GRANTED;
      }
    }
    return true;
  };

  const stopScan = () => {
    manager.stopDeviceScan();
    setIsScanning(false);
  };

  const startScan = async () => {
    if (isScanning) return;

    const hasPermission = await requestPermissions();
    if (!hasPermission) {
      console.warn('Bluetooth permissions denied');
      return;
    }

    setIsScanning(true);
    setDevices({});
    setCurrentPage(1);

    manager.startDeviceScan(null, null, (error, device) => {
      if (error) {
        console.warn('Scan error:', error);
        setIsScanning(false);
        return;
      }

      if (device) {
        setDevices((prev) => ({
          ...prev,
          [device.id]: device,
        }));
      }
    });

    if (scanTimeout.current) clearTimeout(scanTimeout.current);
    scanTimeout.current = setTimeout(() => {
      stopScan();
    }, 10000);
  };

  useEffect(() => {
    return () => {
      manager.stopDeviceScan();
      if (scanTimeout.current) clearTimeout(scanTimeout.current);
    };
  }, [manager]);

  const sortedDevices = Object.values(devices).sort(
    (a, b) => (b.rssi || -100) - (a.rssi || -100),
  );

  const totalPages = Math.ceil(sortedDevices.length / PAGE_SIZE);
  const paginatedDevices = sortedDevices.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const handleConnectDiscoveredDevice = async (device: Device) => {
    stopScan();
    const resolvedName = device.name || `Sensor ${device.id.slice(-4)}`;
    try {
      await addSensor(device.id, resolvedName);
    } catch (error) {
      console.warn('[Settings] Failed to add sensor:', error);
    }
  };

  const openTutorial = () => {
    void Linking.openURL('https://youtu.be/dQw4w9WgXcQ?si=jxJGcK9vLzsNg7rW');
  };

  const openManual = () => {
    void Linking.openURL(
      'https://ontheline.trincoll.edu/images/bookdown/sample-local-pdf.pdf',
    );
  };

  return (
    <View style={styles.container}>
      <SafeAreaView edges={['top']} style={styles.topBar}>
        <View style={styles.headerContent}>
          <View style={styles.headerLeft}>
            <TouchableOpacity
              style={styles.headerIconButton}
              onPress={() => router.back()}
              accessibilityLabel={strings.common.back}
            >
              <MaterialIcons name="arrow-back" size={22} color={EcoColors.primary} />
            </TouchableOpacity>
            <View>
              <ThemedText style={styles.headerTitle}>{strings.appName}</ThemedText>
              <ThemedText style={styles.headerSubtitle}>{strings.settings.headerSubtitle}</ThemedText>
            </View>
          </View>
          <TouchableOpacity
            style={styles.headerIconButton}
            onPress={() =>
              manager.state().then((s) => console.log('BLE State:', s))
            }
          >
            <MaterialIcons
              name={connectionStatus === 'connected' ? 'bluetooth-connected' : 'bluetooth-disabled'}
              size={24}
              color={connectionStatus === 'connected' ? EcoColors.primary : EcoColors.outline}
            />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={styles.plantSettingsCard}
          onPress={() => setIsPlantPanelOpen(true)}
        >
          <View style={styles.plantSettingsIcon}>
            <MaterialIcons name="local-florist" size={22} color={EcoColors.primary} />
          </View>
          <View style={styles.plantSettingsText}>
            <ThemedText style={styles.plantSettingsTitle}>
              {strings.settings.plantCardTitle}
            </ThemedText>
            <ThemedText style={styles.plantSettingsDescription}>
              {strings.settings.plantCardSubtitle}
            </ThemedText>
          </View>
          <MaterialIcons name="chevron-right" size={24} color={EcoColors.outline} />
        </TouchableOpacity>

        <View style={[styles.sectionHeader, { marginBottom: 10 }]}>
          <ThemedText style={styles.sectionTitle}>Finca, Predios y Reforestación</ThemedText>
        </View>

        <TouchableOpacity
          style={styles.plantSettingsCard}
          onPress={() => setIsFarmPanelOpen(true)}
        >
          <View style={styles.plantSettingsIcon}>
            <MaterialIcons name="agriculture" size={22} color={EcoColors.primary} />
          </View>
          <View style={styles.plantSettingsText}>
            <ThemedText style={styles.plantSettingsTitle}>Fincas y Predios</ThemedText>
            <ThemedText style={styles.plantSettingsDescription}>
              {activeFinca
                ? `${activeFinca.nombre} · ${activePredio?.nombre ?? 'Sin predio'}`
                : 'Gestiona tus fincas, lotes y ubicación GPS'}
            </ThemedText>
          </View>
          <MaterialIcons name="chevron-right" size={24} color={EcoColors.outline} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.plantSettingsCard}
          onPress={() => setIsDiagnosticoPanelOpen(true)}
        >
          <View style={styles.plantSettingsIcon}>
            <MaterialIcons name="biotech" size={22} color={EcoColors.primary} />
          </View>
          <View style={styles.plantSettingsText}>
            <ThemedText style={styles.plantSettingsTitle}>
              Parámetros del Predio y Diagnóstico
            </ThemedText>
            <ThemedText style={styles.plantSettingsDescription}>
              {diagnostico
                ? `pH ${diagnostico.ph ?? '—'} · ${diagnostico.precipitacion_anual_mm ?? '—'} mm/año · Mapa y GPS`
                : 'Configura matriz edáfica, clima y ubicación'}
            </ThemedText>
          </View>
          <MaterialIcons name="chevron-right" size={24} color={EcoColors.outline} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.plantSettingsCard}
          onPress={() => setIsCatalogoPanelOpen(true)}
        >
          <View style={styles.plantSettingsIcon}>
            <MaterialIcons name="park" size={22} color={EcoColors.primary} />
          </View>
          <View style={styles.plantSettingsText}>
            <ThemedText style={styles.plantSettingsTitle}>Catálogo de Especies</ThemedText>
            <ThemedText style={styles.plantSettingsDescription}>
              {`${especies.length} especies disponibles · ${selectedSpeciesIds.length} seleccionadas`}
            </ThemedText>
          </View>
          <MaterialIcons name="chevron-right" size={24} color={EcoColors.outline} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.plantSettingsCard}
          onPress={() => setIsPlanificadorPanelOpen(true)}
        >
          <View style={styles.plantSettingsIcon}>
            <MaterialIcons name="architecture" size={22} color={EcoColors.primary} />
          </View>
          <View style={styles.plantSettingsText}>
            <ThemedText style={styles.plantSettingsTitle}>Planificador y Proyecto</ThemedText>
            <ThemedText style={styles.plantSettingsDescription}>
              {proyectos.length > 0
                ? `${proyectos.length} proyecto(s) en ${activePredio?.nombre ?? 'este predio'}`
                : 'Calcula plántulas, compost, agua e insumos'}
            </ThemedText>
          </View>
          <MaterialIcons name="chevron-right" size={24} color={EcoColors.outline} />
        </TouchableOpacity>

        <View style={[styles.statusRow, { marginBottom: 16 }]}>
          <MaterialIcons name="auto-awesome" size={16} color={EcoColors.primary} />
          <ThemedText style={styles.statusText}>
            {`${strings.settings.aiModeLabel}: ${isAiProxyConfigured() ? strings.settings.aiModeAdvanced : strings.settings.aiModeLocal}`}
          </ThemedText>
        </View>

        <View style={styles.dataSourceSection}>
          <View style={styles.dataSourceHeader}>
            <View style={styles.dataSourceInfo}>
              <View style={styles.dataSourceIconWrap}>
                <MaterialIcons
                  name={isMockData ? 'science' : 'sensors'}
                  size={24}
                  color={isMockData ? EcoColors.outline : EcoColors.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.dataSourceTitle}>
                  {isMockData ? 'Datos de Demostración' : 'Sensor en Vivo'}
                </ThemedText>
                <ThemedText style={styles.dataSourceDesc}>
                  {isMockData
                    ? 'Usando datos simulados de SQLite'
                    : deviceName
                      ? `Conectado a: ${deviceName}`
                      : 'Intentando conectar al sensor...'}
                </ThemedText>
              </View>
            </View>
            <Switch
              value={isMockData}
              onValueChange={(useMock) => setMockMode(useMock)}
              trackColor={{ false: EcoColors.primary, true: EcoColors.outlineVariant }}
              thumbColor={isMockData ? '#f4f3f4' : EcoColors.primaryContainer}
            />
          </View>

          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    connectionStatus === 'connected'
                      ? '#4CAF50'
                      : connectionStatus === 'connecting'
                        ? '#FFC107'
                        : connectionStatus === 'mock_mode'
                          ? EcoColors.outline
                          : connectionStatus === 'error'
                            ? '#F44336'
                            : EcoColors.outlineVariant,
                },
              ]}
            />
            <ThemedText style={styles.statusText}>
              {connectionStatus === 'connected'
                ? 'Conectado'
                : connectionStatus === 'connecting'
                  ? 'Conectando...'
                  : connectionStatus === 'mock_mode'
                    ? 'Modo demostración'
                    : connectionStatus === 'error'
                      ? 'Error de conexión'
                      : 'Desconectado'}
            </ThemedText>
            {(connectionStatus === 'disconnected' || connectionStatus === 'error') && !isMockData && (
              <TouchableOpacity onPress={reconnect} style={styles.reconnectBtn}>
                <MaterialIcons name="refresh" size={16} color={EcoColors.primary} />
                <ThemedText style={styles.reconnectText}>Reconectar</ThemedText>
              </TouchableOpacity>
            )}
          </View>

          {sensorError && <ThemedText style={styles.errorText}>{sensorError}</ThemedText>}
        </View>

        {!isMockData && allSensors.length > 0 && (
          <View style={styles.mySensorsSection}>
            <View style={styles.sectionHeader}>
              <ThemedText style={styles.sectionTitle}>Mis Sensores</ThemedText>
            </View>
            <View style={styles.deviceList}>
              {allSensors.map((sensor) => {
                const isActive = sensor.deviceId === activeSensorId;
                return (
                  <TouchableOpacity
                    key={sensor.deviceId}
                    style={[styles.deviceCard, isActive && styles.deviceCardActive]}
                    onPress={() => setActiveSensor(sensor.deviceId)}
                  >
                    <View style={styles.deviceInfo}>
                      <View style={styles.deviceIconContainer}>
                        <MaterialIcons
                          name="sensors"
                          size={24}
                          color={isActive ? EcoColors.primary : EcoColors.outline}
                        />
                      </View>
                      <View>
                        <ThemedText style={styles.deviceName}>{sensor.name}</ThemedText>
                        <ThemedText style={styles.deviceStatus}>ID: {sensor.deviceId}</ThemedText>
                      </View>
                    </View>
                    <View style={styles.deviceAction}>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor:
                              sensor.status === 'connected'
                                ? '#4CAF50'
                                : sensor.status === 'connecting'
                                  ? '#FFC107'
                                  : '#F44336',
                          },
                        ]}
                      />
                      <TouchableOpacity
                        onPress={() => {
                          Alert.alert(
                            'Eliminar Sensor',
                            `¿Estás seguro de que deseas eliminar ${sensor.name}?`,
                            [
                              { text: 'Cancelar', style: 'cancel' },
                              {
                                text: 'Eliminar',
                                style: 'destructive',
                                onPress: () => removeSensor(sensor.deviceId),
                              },
                            ],
                          );
                        }}
                      >
                        <MaterialIcons name="delete-outline" size={20} color={EcoColors.outline} />
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        <View style={styles.visualizerSection}>
          <View style={styles.pulseContainer}>
            {isScanning && (
              <>
                <PulseCircle delay={0} />
                <PulseCircle delay={1000} />
              </>
            )}
            <TouchableOpacity
              activeOpacity={0.9}
              style={styles.scannerDisk}
              onPress={isScanning ? stopScan : startScan}
            >
              <LinearGradient
                colors={
                  isScanning
                    ? ['#3a7b3a', EcoColors.primary]
                    : [EcoColors.primary, '#3a7b3a']
                }
                style={styles.scannerGradient}
              >
                <MaterialIcons
                  name={isScanning ? 'bluetooth-audio' : 'bluetooth-searching'}
                  size={40}
                  color="white"
                />
              </LinearGradient>
              <ThemedText style={styles.scannerStatus}>
                {isScanning ? 'Detener' : 'Buscando...'}
              </ThemedText>
            </TouchableOpacity>
          </View>
          <ThemedText style={styles.scannerInstructions}>
            {isScanning
              ? 'Escaneando dispositivos cercanos...'
              : 'Asegúrate de que tu sensor esté encendido'}
          </ThemedText>
        </View>

        <View style={styles.devicesSection}>
          <View style={styles.sectionHeader}>
            <ThemedText style={styles.sectionTitle}>Dispositivos Cerca</ThemedText>
            <View style={styles.countBadge}>
              <ThemedText style={styles.countText}>
                {sortedDevices.length} encontrados
              </ThemedText>
            </View>
          </View>

          <View style={styles.deviceList}>
            {sortedDevices.length === 0 && !isScanning && (
              <ThemedText style={styles.emptyText}>
                Presiona el círculo para buscar sensores.
              </ThemedText>
            )}

            {paginatedDevices.map((device, index) => (
              <TouchableOpacity
                key={device.id}
                style={[
                  styles.deviceCard,
                  index === 0 && currentPage === 1 && styles.deviceCardActive,
                ]}
                onPress={() => void handleConnectDiscoveredDevice(device)}
              >
                <View style={styles.deviceInfo}>
                  <View style={styles.deviceIconContainer}>
                    <MaterialIcons
                      name={device.name ? 'sensors' : 'bluetooth'}
                      size={24}
                      color={device.name ? EcoColors.primary : EcoColors.outline}
                    />
                  </View>
                  <View>
                    <ThemedText style={styles.deviceName}>
                      {device.name || 'Sensor sin nombre'}
                    </ThemedText>
                    <ThemedText style={styles.deviceStatus}>ID: {device.id}</ThemedText>
                  </View>
                </View>
                <View style={styles.deviceAction}>
                  <SignalBars
                    level={Math.max(
                      1,
                      Math.min(4, Math.floor((100 + (device.rssi || -100)) / 15)),
                    )}
                    color={EcoColors.primary}
                  />
                  <TouchableOpacity
                    style={styles.pageBtn}
                    onPress={() => void handleConnectDiscoveredDevice(device)}
                  >
                    <MaterialIcons name="add" size={24} color={EcoColors.primary} />
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          {totalPages > 1 && (
            <View style={styles.paginationRow}>
              <TouchableOpacity
                disabled={currentPage === 1}
                onPress={() => setCurrentPage((prev) => prev - 1)}
                style={[styles.pageBtn, currentPage === 1 && { opacity: 0.3 }]}
              >
                <MaterialIcons name="navigate-before" size={24} color={EcoColors.primary} />
              </TouchableOpacity>
              <ThemedText style={styles.pageIndicator}>
                Página {currentPage} de {totalPages}
              </ThemedText>
              <TouchableOpacity
                disabled={currentPage === totalPages}
                onPress={() => setCurrentPage((prev) => prev + 1)}
                style={[styles.pageBtn, currentPage === totalPages && { opacity: 0.3 }]}
              >
                <MaterialIcons name="navigate-next" size={24} color={EcoColors.primary} />
              </TouchableOpacity>
            </View>
          )}
        </View>

        <View style={styles.guideCard}>
          <LinearGradient
            colors={[EcoColors.primaryContainer, '#beebe7']}
            style={styles.guideGradient}
          >
            <View style={styles.guideContent}>
              <ThemedText style={styles.guideTitle}>¿Problemas al conectar?</ThemedText>
              <ThemedText style={styles.guideDesc}>
                Asegúrate de que el sensor Bluetooth LE esté a menos de 2 metros del dispositivo móvil.
              </ThemedText>
              <View style={styles.guideButtons}>
                <TouchableOpacity style={styles.guideMainBtn} onPress={openTutorial}>
                  <ThemedText style={styles.guideMainBtnText}>Ver tutorial</ThemedText>
                </TouchableOpacity>
                <TouchableOpacity style={styles.guideSecondaryBtn} onPress={openManual}>
                  <MaterialIcons
                    name="description"
                    size={16}
                    color={EcoColors.onTertiaryFixed}
                  />
                  <ThemedText style={styles.guideSecondaryBtnText}>
                    Manual de Usuario
                  </ThemedText>
                </TouchableOpacity>
              </View>
            </View>
            <MaterialIcons
              name="help"
              size={120}
              color="rgba(0, 32, 30, 0.05)"
              style={styles.guideBackgroundIcon}
            />
          </LinearGradient>
        </View>
      </ScrollView>

      <PlantSettingsPanel
        visible={isPlantPanelOpen}
        onClose={() => setIsPlantPanelOpen(false)}
      />

      <FarmPredioPanel
        visible={isFarmPanelOpen}
        onClose={() => setIsFarmPanelOpen(false)}
      />

      <DiagnosticoPanel
        visible={isDiagnosticoPanelOpen}
        onClose={() => setIsDiagnosticoPanelOpen(false)}
      />

      <CatalogoEspeciesPanel
        visible={isCatalogoPanelOpen}
        onClose={() => setIsCatalogoPanelOpen(false)}
      />

      <PlanificadorProyectoPanel
        visible={isPlanificadorPanelOpen}
        onClose={() => setIsPlanificadorPanelOpen(false)}
      />
    </View>
  );
}

const SignalBars = ({ level, color }: { level: number; color: string }) => (
  <View style={styles.signalContainer}>
    {[1, 2, 3, 4].map((i) => (
      <View
        key={i}
        style={[
          styles.signalBar,
          {
            height: i * 4,
            backgroundColor: i <= level ? color : EcoColors.outlineVariant,
          },
        ]}
      />
    ))}
  </View>
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAF9',
  },
  plantSettingsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    borderRadius: 20,
    padding: 16,
    marginBottom: 20,
    gap: 12,
  },
  plantSettingsIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plantSettingsText: {
    flex: 1,
  },
  plantSettingsTitle: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 15,
    color: '#171d14',
  },
  plantSettingsDescription: {
    fontSize: 12,
    color: EcoColors.outline,
    marginTop: 3,
  },
  dataSourceSection: {
    backgroundColor: 'white',
    borderRadius: 24,
    padding: 20,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  dataSourceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  dataSourceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  dataSourceIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  dataSourceTitle: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 16,
    color: '#171d14',
    marginBottom: 4,
  },
  dataSourceDesc: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    color: EcoColors.outline,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#E1E3DF',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    color: '#171d14',
    flex: 1,
  },
  reconnectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: EcoColors.primaryContainer,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 4,
  },
  reconnectText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    color: EcoColors.primary,
  },
  errorText: {
    marginTop: 12,
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    color: '#F44336',
  },
  mySensorsSection: {
    marginBottom: 32,
  },
  topBar: {
    backgroundColor: '#eff6e7',
    zIndex: 10,
  },
  headerContent: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontFamily: 'Manrope_800ExtraBold',
    fontSize: 20,
    color: EcoColors.primary,
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 12,
    color: EcoColors.outline,
  },
  headerIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(112, 122, 108, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 64,
  },
  visualizerSection: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  pulseContainer: {
    width: 200,
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 32,
  },
  pulseCircle: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 2,
    borderColor: 'rgba(32, 98, 35, 0.15)',
  },
  scannerDisk: {
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#171d14',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
    elevation: 8,
    zIndex: 10,
  },
  scannerGradient: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  scannerStatus: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 18,
    color: EcoColors.primary,
  },
  scannerInstructions: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
    color: EcoColors.outline,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
    textAlign: 'center',
  },
  devicesSection: {
    marginTop: 24,
    minHeight: 200,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  sectionTitle: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 20,
    color: '#171d14',
  },
  countBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: EcoColors.primaryContainer,
    borderRadius: 99,
  },
  countText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 10,
    color: EcoColors.onPrimary,
  },
  deviceList: {
    gap: 16,
  },
  emptyText: {
    textAlign: 'center',
    color: EcoColors.outline,
    fontFamily: 'Inter_500Medium',
    paddingVertical: 40,
  },
  deviceCard: {
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 24,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  deviceCardActive: {
    borderLeftWidth: 4,
    borderLeftColor: EcoColors.primary,
  },
  deviceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    flex: 1,
  },
  deviceIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceName: {
    fontFamily: 'Inter_700Bold',
    fontSize: 15,
    color: '#171d14',
  },
  deviceStatus: {
    fontFamily: 'Inter_500Medium',
    fontSize: 10,
    color: EcoColors.outline,
  },
  deviceAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  signalContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: 20,
  },
  signalBar: {
    width: 4,
    borderRadius: 2,
  },
  paginationRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
    gap: 16,
  },
  pageBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  pageIndicator: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    color: EcoColors.primary,
  },
  guideCard: {
    marginTop: 40,
    borderRadius: 32,
    overflow: 'hidden',
  },
  guideGradient: {
    padding: 24,
    position: 'relative',
  },
  guideContent: {
    zIndex: 10,
  },
  guideTitle: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 18,
    color: EcoColors.onTertiaryFixed,
    marginBottom: 8,
  },
  guideDesc: {
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
    color: EcoColors.onTertiaryFixedVariant,
    lineHeight: 20,
    marginBottom: 20,
  },
  guideButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  guideMainBtn: {
    backgroundColor: EcoColors.tertiary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  guideMainBtnText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 12,
    color: 'white',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  guideSecondaryBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.5)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(50, 92, 90, 0.1)',
  },
  guideSecondaryBtnText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 12,
    color: EcoColors.onTertiaryFixed,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  guideBackgroundIcon: {
    position: 'absolute',
    right: -10,
    bottom: -10,
    transform: [{ rotate: '15deg' }],
  },
});
