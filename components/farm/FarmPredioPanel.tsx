import { MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { InteractiveFarmMap } from '@/components/farm/InteractiveFarmMap';
import { ThemedText } from '@/components/themed-text';
import { EcoColors, Fonts } from '@/constants/theme';
import { GpsPoint, Predio, useFarm } from '@/contexts/farm-context';
import { useSensorContext } from '@/contexts/sensor-context';

interface FarmPredioPanelProps {
  visible: boolean;
  onClose: () => void;
}

export function FarmPredioPanel({ visible, onClose }: FarmPredioPanelProps) {
  const {
    fincas,
    activeFinca,
    activePredios,
    activePredio,
    setActiveFincaId,
    setActivePredioId,
    createFinca,
    deleteFinca,
    createPredio,
    updatePredio,
    deletePredio,
  } = useFarm();
  const { allSensors } = useSensorContext();

  const [mode, setMode] = useState<'list' | 'newFinca' | 'newPredio'>('list');
  const [mapEditMode, setMapEditMode] = useState<'pin' | 'polygon'>('polygon');

  // Finca form state
  const [fNombre, setFNombre] = useState('');
  const [fMunicipio, setFMunicipio] = useState('');
  const [fDepto, setFDepto] = useState('');
  const [fArea, setFArea] = useState('');
  const [fAltitud, setFAltitud] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fLoc, setFLoc] = useState<GpsPoint | null>(null);

  // Predio form state
  const [pCodigo, setPCodigo] = useState('');
  const [pNombre, setPNombre] = useState('');
  const [pArea, setPArea] = useState('');
  const [pAltitud, setPAltitud] = useState('');
  const [pPendiente, setPPendiente] = useState('');
  const [pPrioridad, setPPrioridad] = useState<Predio['prioridad']>('alta');
  const [pLoc, setPLoc] = useState<GpsPoint | null>(null);
  const [pPolygon, setPPolygon] = useState<GpsPoint[]>([]);
  const [pSensorMac, setPSensorMac] = useState<string | null>(null);

  const resetFincaForm = () => {
    setFNombre('');
    setFMunicipio('');
    setFDepto('');
    setFArea('');
    setFAltitud('');
    setFDesc('');
    setFLoc(null);
  };

  const resetPredioForm = () => {
    setPCodigo(`LOTE-${String(activePredios.length + 1).padStart(2, '0')}`);
    setPNombre('');
    setPArea('');
    setPAltitud(activeFinca?.altitud_msnm ? String(activeFinca.altitud_msnm) : '');
    setPPendiente('');
    setPPrioridad('alta');
    setPLoc(
      activeFinca?.lat && activeFinca?.lng
        ? { lat: activeFinca.lat, lng: activeFinca.lng }
        : null,
    );
    setPPolygon([]);
    setPSensorMac(null);
  };

  const handleSaveFinca = async () => {
    if (!fNombre.trim()) {
      Alert.alert('Campo requerido', 'Ingresa el nombre de la finca.');
      return;
    }
    const areaNum = Number(fArea.replace(',', '.')) || 1;
    const altNum = fAltitud.trim() ? Number(fAltitud) : null;
    await createFinca({
      nombre: fNombre.trim(),
      municipio: fMunicipio.trim() || 'Sin municipio',
      departamento: fDepto.trim() || 'Sin departamento',
      area_ha: areaNum,
      altitud_msnm: Number.isFinite(altNum) ? altNum : null,
      lat: fLoc?.lat ?? null,
      lng: fLoc?.lng ?? null,
      descripcion: fDesc.trim(),
    });
    resetFincaForm();
    setMode('list');
  };

  const handleSavePredio = async () => {
    if (!activeFinca) {
      Alert.alert('Finca requerida', 'Primero crea o selecciona una finca.');
      return;
    }
    if (!pNombre.trim()) {
      Alert.alert('Campo requerido', 'Ingresa el nombre del predio o lote.');
      return;
    }
    const areaNum = Number(pArea.replace(',', '.')) || 1;
    const altNum = pAltitud.trim() ? Number(pAltitud) : null;
    const pendNum = pPendiente.trim() ? Number(pPendiente.replace(',', '.')) : null;
    const centroid =
      pPolygon.length > 0
        ? {
            lat: Number((pPolygon.reduce((s, p) => s + p.lat, 0) / pPolygon.length).toFixed(6)),
            lng: Number((pPolygon.reduce((s, p) => s + p.lng, 0) / pPolygon.length).toFixed(6)),
          }
        : pLoc;

    await createPredio({
      finca_id: activeFinca.id,
      codigo: pCodigo.trim() || 'LOTE',
      nombre: pNombre.trim(),
      area_ha: areaNum,
      prioridad: pPrioridad,
      altitud_msnm: Number.isFinite(altNum) ? altNum : null,
      pendiente_grados: Number.isFinite(pendNum) ? pendNum : null,
      lat: centroid?.lat ?? null,
      lng: centroid?.lng ?? null,
      polygon: pPolygon,
      sensor_mac: pSensorMac,
    });
    resetPredioForm();
    setMode('list');
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => {
                if (mode !== 'list') setMode('list');
                else onClose();
              }}
            >
              <MaterialIcons name="arrow-back" size={22} color={EcoColors.primary} />
            </TouchableOpacity>
            <View>
              <ThemedText style={styles.headerEyebrow}>CONFIGURACIÓN TERRITORIAL</ThemedText>
              <ThemedText style={styles.headerTitle}>
                {mode === 'newFinca'
                  ? 'Nueva Finca'
                  : mode === 'newPredio'
                    ? 'Nuevo Predio / Lote'
                    : 'Fincas y Predios'}
              </ThemedText>
            </View>
          </View>
          <TouchableOpacity style={styles.iconBtn} onPress={onClose}>
            <MaterialIcons name="close" size={22} color={EcoColors.outline} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {mode === 'list' && (
            <>
              {/* FINCAS */}
              <View style={styles.sectionHeader}>
                <ThemedText style={styles.sectionTitle}>Mis Fincas ({fincas.length})</ThemedText>
                <TouchableOpacity
                  style={styles.addChipBtn}
                  onPress={() => {
                    resetFincaForm();
                    setMode('newFinca');
                  }}
                >
                  <MaterialIcons name="add" size={16} color={EcoColors.onPrimary} />
                  <ThemedText style={styles.addChipBtnText}>Nueva finca</ThemedText>
                </TouchableOpacity>
              </View>

              <View style={styles.listGap}>
                {fincas.map((finca) => {
                  const isSelected = activeFinca?.id === finca.id;
                  return (
                    <TouchableOpacity
                      key={finca.id}
                      style={[styles.card, isSelected && styles.cardActive]}
                      onPress={() => void setActiveFincaId(finca.id)}
                    >
                      <View style={styles.cardRow}>
                        <View style={[styles.badgeIcon, isSelected && styles.badgeIconActive]}>
                          <MaterialIcons
                            name="agriculture"
                            size={20}
                            color={isSelected ? EcoColors.onPrimary : EcoColors.primary}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <ThemedText style={styles.cardTitle}>{finca.nombre}</ThemedText>
                          <ThemedText style={styles.cardSubtitle}>
                            {finca.municipio}, {finca.departamento} · {finca.area_ha} ha
                            {finca.altitud_msnm ? ` · ${finca.altitud_msnm} msnm` : ''}
                          </ThemedText>
                        </View>
                        {fincas.length > 1 && (
                          <TouchableOpacity
                            onPress={() =>
                              Alert.alert('Eliminar finca', `¿Eliminar ${finca.nombre} y sus predios?`, [
                                { text: 'Cancelar', style: 'cancel' },
                                {
                                  text: 'Eliminar',
                                  style: 'destructive',
                                  onPress: () => void deleteFinca(finca.id),
                                },
                              ])
                            }
                          >
                            <MaterialIcons name="delete-outline" size={20} color={EcoColors.outline} />
                          </TouchableOpacity>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* PREDIOS */}
              <View style={[styles.sectionHeader, { marginTop: 24 }]}>
                <ThemedText style={styles.sectionTitle}>
                  Predios de {activeFinca?.nombre ?? 'la finca'} ({activePredios.length})
                </ThemedText>
                <TouchableOpacity
                  style={styles.addChipBtn}
                  onPress={() => {
                    resetPredioForm();
                    setMode('newPredio');
                  }}
                >
                  <MaterialIcons name="add" size={16} color={EcoColors.onPrimary} />
                  <ThemedText style={styles.addChipBtnText}>Nuevo predio</ThemedText>
                </TouchableOpacity>
              </View>

              <View style={styles.listGap}>
                {activePredios.length === 0 && (
                  <ThemedText style={styles.emptyText}>
                    Esta finca aún no tiene predios. Toca «Nuevo predio» para registrar uno.
                  </ThemedText>
                )}

                {activePredios.map((predio) => {
                  const isSelected = activePredio?.id === predio.id;
                  return (
                    <TouchableOpacity
                      key={predio.id}
                      style={[styles.card, isSelected && styles.cardActive]}
                      onPress={() => void setActivePredioId(predio.id)}
                    >
                      <View style={styles.cardRow}>
                        <View style={[styles.badgeIcon, isSelected && styles.badgeIconActive]}>
                          <MaterialIcons
                            name="terrain"
                            size={20}
                            color={isSelected ? EcoColors.onPrimary : EcoColors.primary}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <View style={styles.titleLine}>
                            <ThemedText style={styles.cardTitle}>{predio.nombre}</ThemedText>
                            <View style={styles.prioBadge}>
                              <ThemedText style={styles.prioText}>{predio.prioridad}</ThemedText>
                            </View>
                          </View>
                          <ThemedText style={styles.cardSubtitle}>
                            {predio.codigo ? `${predio.codigo} · ` : ''}
                            {predio.area_ha} ha
                            {predio.altitud_msnm ? ` · ${predio.altitud_msnm} msnm` : ''}
                            {predio.polygon.length >= 3 ? ` · Polígono (${predio.polygon.length} pts)` : ''}
                          </ThemedText>
                        </View>
                        <TouchableOpacity
                          onPress={() =>
                            Alert.alert('Eliminar predio', `¿Eliminar ${predio.nombre}?`, [
                              { text: 'Cancelar', style: 'cancel' },
                              {
                                text: 'Eliminar',
                                style: 'destructive',
                                onPress: () => void deletePredio(predio.id),
                              },
                            ])
                          }
                        >
                          <MaterialIcons name="delete-outline" size={20} color={EcoColors.outline} />
                        </TouchableOpacity>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* MAPA DEL PREDIO ACTIVO */}
              {activePredio && (
                <View style={styles.mapBox}>
                  <View style={styles.sectionHeader}>
                    <ThemedText style={styles.sectionTitle}>
                      Ubicación de {activePredio.nombre}
                    </ThemedText>
                    <View style={styles.modeToggle}>
                      <TouchableOpacity
                        style={[styles.modeBtn, mapEditMode === 'pin' && styles.modeBtnActive]}
                        onPress={() => setMapEditMode('pin')}
                      >
                        <ThemedText style={styles.modeBtnText}>Punto</ThemedText>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.modeBtn, mapEditMode === 'polygon' && styles.modeBtnActive]}
                        onPress={() => setMapEditMode('polygon')}
                      >
                        <ThemedText style={styles.modeBtnText}>Perímetro</ThemedText>
                      </TouchableOpacity>
                    </View>
                  </View>

                  <InteractiveFarmMap
                    centerLat={activePredio.lat}
                    centerLng={activePredio.lng}
                    polygon={activePredio.polygon}
                    mode={mapEditMode}
                    onLocationChange={(pt) =>
                      void updatePredio(activePredio.id, { lat: pt.lat, lng: pt.lng })
                    }
                    onPolygonChange={(pts) =>
                      void updatePredio(activePredio.id, { polygon: pts })
                    }
                  />
                </View>
              )}
            </>
          )}

          {mode === 'newFinca' && (
            <View style={styles.form}>
              <ThemedText style={styles.label}>Nombre de la finca *</ThemedText>
              <TextInput
                style={styles.input}
                value={fNombre}
                onChangeText={setFNombre}
                placeholder="Ej. Finca La Esperanza"
                placeholderTextColor={EcoColors.outline}
              />

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Municipio</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={fMunicipio}
                    onChangeText={setFMunicipio}
                    placeholder="Ej. Jardín"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Departamento</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={fDepto}
                    onChangeText={setFDepto}
                    placeholder="Ej. Antioquia"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Área total (ha)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={fArea}
                    onChangeText={setFArea}
                    keyboardType="decimal-pad"
                    placeholder="Ej. 15.5"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Altitud (msnm)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={fAltitud}
                    onChangeText={setFAltitud}
                    keyboardType="numeric"
                    placeholder="Ej. 1750"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
              </View>

              <ThemedText style={styles.label}>Descripción</ThemedText>
              <TextInput
                style={[styles.input, { minHeight: 68 }]}
                value={fDesc}
                onChangeText={setFDesc}
                multiline
                placeholder="Características generales de la finca..."
                placeholderTextColor={EcoColors.outline}
              />

              <ThemedText style={styles.label}>Ubicación GPS en el mapa</ThemedText>
              <InteractiveFarmMap
                centerLat={fLoc?.lat ?? null}
                centerLng={fLoc?.lng ?? null}
                mode="pin"
                height={210}
                onLocationChange={setFLoc}
              />

              <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleSaveFinca()}>
                <ThemedText style={styles.primaryBtnText}>Guardar Finca</ThemedText>
              </TouchableOpacity>
            </View>
          )}

          {mode === 'newPredio' && (
            <View style={styles.form}>
              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Código</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={pCodigo}
                    onChangeText={setPCodigo}
                    placeholder="LOTE-02"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
                <View style={{ flex: 2 }}>
                  <ThemedText style={styles.label}>Nombre del predio *</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={pNombre}
                    onChangeText={setPNombre}
                    placeholder="Ej. Lote Quebrada Norte"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Área (ha)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={pArea}
                    onChangeText={setPArea}
                    keyboardType="decimal-pad"
                    placeholder="Ej. 3.5"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Altitud (msnm)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={pAltitud}
                    onChangeText={setPAltitud}
                    keyboardType="numeric"
                    placeholder="Ej. 1820"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Pendiente (°)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={pPendiente}
                    onChangeText={setPPendiente}
                    keyboardType="decimal-pad"
                    placeholder="Ej. 15"
                    placeholderTextColor={EcoColors.outline}
                  />
                </View>
              </View>

              <ThemedText style={styles.label}>Prioridad de restauración</ThemedText>
              <View style={styles.chipRow}>
                {(['alta', 'media', 'baja'] as const).map((prio) => (
                  <TouchableOpacity
                    key={prio}
                    style={[styles.chip, pPrioridad === prio && styles.chipActive]}
                    onPress={() => setPPrioridad(prio)}
                  >
                    <ThemedText style={[styles.chipText, pPrioridad === prio && styles.chipTextActive]}>
                      {prio.toUpperCase()}
                    </ThemedText>
                  </TouchableOpacity>
                ))}
              </View>

              {allSensors.length > 0 && (
                <>
                  <ThemedText style={styles.label}>Vincular sensor BLE (opcional)</ThemedText>
                  <View style={styles.chipRow}>
                    {allSensors.map((s) => (
                      <TouchableOpacity
                        key={s.deviceId}
                        style={[styles.chip, pSensorMac === s.deviceId && styles.chipActive]}
                        onPress={() =>
                          setPSensorMac((prev) => (prev === s.deviceId ? null : s.deviceId))
                        }
                      >
                        <ThemedText
                          style={[styles.chipText, pSensorMac === s.deviceId && styles.chipTextActive]}
                        >
                          {s.name}
                        </ThemedText>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              <ThemedText style={styles.label}>Perímetro y GPS del predio</ThemedText>
              <InteractiveFarmMap
                centerLat={pLoc?.lat ?? null}
                centerLng={pLoc?.lng ?? null}
                polygon={pPolygon}
                mode="polygon"
                height={210}
                onLocationChange={setPLoc}
                onPolygonChange={setPPolygon}
              />

              <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleSavePredio()}>
                <ThemedText style={styles.primaryBtnText}>Guardar Predio</ThemedText>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: EcoColors.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: EcoColors.surfaceContainerHigh,
    backgroundColor: EcoColors.surfaceContainerLowest,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: EcoColors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerEyebrow: {
    fontSize: 10,
    fontFamily: Fonts.label,
    color: EcoColors.tertiary,
    letterSpacing: 0.8,
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: Fonts.headline,
    color: EcoColors.primary,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: Fonts.headline,
    color: EcoColors.onSurface,
  },
  addChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: EcoColors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
  },
  addChipBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 12,
    fontFamily: Fonts.label,
  },
  listGap: {
    gap: 10,
  },
  card: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: EcoColors.surfaceContainerHigh,
  },
  cardActive: {
    borderColor: EcoColors.primary,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badgeIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: EcoColors.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeIconActive: {
    backgroundColor: EcoColors.primary,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontFamily: Fonts.headline,
    color: EcoColors.onSurface,
  },
  cardSubtitle: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
    marginTop: 2,
  },
  prioBadge: {
    backgroundColor: EcoColors.secondaryContainer,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  prioText: {
    fontSize: 10,
    fontFamily: Fonts.label,
    color: EcoColors.onSecondaryContainer,
    textTransform: 'uppercase',
  },
  emptyText: {
    fontSize: 13,
    color: EcoColors.onSurfaceVariant,
    fontStyle: 'italic',
    paddingVertical: 8,
  },
  mapBox: {
    marginTop: 24,
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: EcoColors.surfaceContainerHigh,
    gap: 10,
  },
  modeToggle: {
    flexDirection: 'row',
    backgroundColor: EcoColors.surfaceContainer,
    borderRadius: 10,
    padding: 2,
  },
  modeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  modeBtnActive: {
    backgroundColor: EcoColors.surfaceContainerLowest,
  },
  modeBtnText: {
    fontSize: 11,
    fontFamily: Fonts.label,
    color: EcoColors.primary,
  },
  form: {
    gap: 12,
  },
  label: {
    fontSize: 12,
    fontFamily: Fonts.label,
    color: EcoColors.onSurfaceVariant,
    marginTop: 4,
  },
  input: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: EcoColors.onSurface,
    fontFamily: Fonts.body,
  },
  row2: {
    flexDirection: 'row',
    gap: 10,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: EcoColors.surfaceContainer,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
  },
  chipActive: {
    backgroundColor: EcoColors.primary,
    borderColor: EcoColors.primary,
  },
  chipText: {
    fontSize: 12,
    fontFamily: Fonts.label,
    color: EcoColors.onSurface,
  },
  chipTextActive: {
    color: EcoColors.onPrimary,
  },
  primaryBtn: {
    marginTop: 12,
    backgroundColor: EcoColors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 15,
    fontFamily: Fonts.headline,
  },
});
