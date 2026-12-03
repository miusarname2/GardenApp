import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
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

import { ThemedText } from '@/components/themed-text';
import { EcoColors, Fonts } from '@/constants/theme';
import {
  calculateProjectMetrics,
  PatronSiembra,
  ProyectoInsumo,
  useFarm,
} from '@/contexts/farm-context';

interface PlanificadorProyectoPanelProps {
  visible: boolean;
  onClose: () => void;
}

const NEXT_SUPPLY_STATE: Record<ProyectoInsumo['estado'], ProyectoInsumo['estado']> = {
  pendiente: 'en_transito',
  en_transito: 'en_bodega',
  en_bodega: 'pendiente',
};

const SUPPLY_STATE_LABEL: Record<ProyectoInsumo['estado'], string> = {
  pendiente: 'Pendiente',
  en_transito: 'En tránsito',
  en_bodega: 'En bodega',
};

export function PlanificadorProyectoPanel({ visible, onClose }: PlanificadorProyectoPanelProps) {
  const {
    activeFinca,
    activePredio,
    especies,
    selectedSpeciesIds,
    proyectos,
    activeProyecto,
    setActiveProyectoId,
    proyectoEspecies,
    proyectoInsumos,
    createProyecto,
    deleteProyecto,
    updateInsumoEstado,
  } = useFarm();

  const [showCreate, setShowCreate] = useState(false);
  const [nombre, setNombre] = useState('Plan de reforestación');
  const [patron, setPatron] = useState<PatronSiembra>('tresbolillo');
  const [espaciado, setEspaciado] = useState('3.0');
  const [areaM2, setAreaM2] = useState(
    activePredio?.area_ha ? String(Math.round(activePredio.area_ha * 10000)) : '10000',
  );
  const [hoyoLado, setHoyoLado] = useState('40');
  const [hoyoProf, setHoyoProf] = useState('40');

  const calc = useMemo(
    () => (activeProyecto ? calculateProjectMetrics(activeProyecto) : null),
    [activeProyecto],
  );

  const speciesMap = useMemo(() => {
    const map = new Map<string, string>();
    especies.forEach((e) => map.set(e.id, e.nombre_comun));
    return map;
  }, [especies]);

  const handleCreate = async () => {
    if (!nombre.trim()) {
      Alert.alert('Campo requerido', 'Ingresa el nombre del proyecto.');
      return;
    }
    const spacingNum = Number(espaciado.replace(',', '.')) || 3;
    const areaNum = Number(areaM2.replace(',', '.')) || 10000;
    await createProyecto({
      nombre: nombre.trim(),
      patron,
      espaciado_m: spacingNum,
      area_restaurada_m2: areaNum,
      hoyo_lado_cm: Number(hoyoLado) || 40,
      hoyo_profundidad_cm: Number(hoyoProf) || 40,
    });
    setShowCreate(false);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <TouchableOpacity style={styles.iconBtn} onPress={onClose}>
              <MaterialIcons name="arrow-back" size={22} color={EcoColors.primary} />
            </TouchableOpacity>
            <View>
              <ThemedText style={styles.headerEyebrow}>MÓDULO 03 · PLANIFICADOR</ThemedText>
              <ThemedText style={styles.headerTitle}>Planificador y Proyecto</ThemedText>
            </View>
          </View>
          <TouchableOpacity style={styles.iconBtn} onPress={onClose}>
            <MaterialIcons name="close" size={22} color={EcoColors.outline} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.contextBanner}>
            <MaterialIcons name="terrain" size={18} color={EcoColors.primary} />
            <ThemedText style={styles.contextText}>
              {activeFinca?.nombre ?? 'Finca'} · {activePredio?.nombre ?? 'Sin predio'}
            </ThemedText>
            <TouchableOpacity
              style={styles.newProjBtn}
              onPress={() => {
                setAreaM2(
                  activePredio?.area_ha ? String(Math.round(activePredio.area_ha * 10000)) : '10000',
                );
                setShowCreate((prev) => !prev);
              }}
            >
              <MaterialIcons name={showCreate ? 'close' : 'add'} size={16} color={EcoColors.onPrimary} />
              <ThemedText style={styles.newProjBtnText}>
                {showCreate ? 'Cerrar' : 'Nuevo proyecto'}
              </ThemedText>
            </TouchableOpacity>
          </View>

          {showCreate && (
            <View style={styles.card}>
              <ThemedText style={styles.cardTitle}>Configurar nuevo proyecto</ThemedText>
              <ThemedText style={styles.helperText}>
                Se asociarán las {selectedSpeciesIds.length || 3} especies seleccionadas en el catálogo.
              </ThemedText>

              <ThemedText style={styles.label}>Nombre del proyecto</ThemedText>
              <TextInput
                style={styles.input}
                value={nombre}
                onChangeText={setNombre}
                placeholder="Ej. Restauración Naciente Alto"
                placeholderTextColor={EcoColors.outline}
              />

              <ThemedText style={styles.label}>Patrón de siembra</ThemedText>
              <View style={styles.chipRow}>
                {(['tresbolillo', 'cuadrado', 'rectangular'] as const).map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[styles.chip, patron === p && styles.chipActive]}
                    onPress={() => setPatron(p)}
                  >
                    <ThemedText style={[styles.chipText, patron === p && styles.chipTextActive]}>
                      {p}
                    </ThemedText>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Espaciado (m)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={espaciado}
                    onChangeText={setEspaciado}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Área a restaurar (m²)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={areaM2}
                    onChangeText={setAreaM2}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <View style={styles.row2}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Hoyo lado (cm)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={hoyoLado}
                    onChangeText={setHoyoLado}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Profundidad (cm)</ThemedText>
                  <TextInput
                    style={styles.input}
                    value={hoyoProf}
                    onChangeText={setHoyoProf}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleCreate()}>
                <ThemedText style={styles.primaryBtnText}>Crear Proyecto y Calcular</ThemedText>
              </TouchableOpacity>
            </View>
          )}

          {/* Selector de proyectos existentes */}
          {proyectos.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.projTabs}>
              {proyectos.map((proj) => {
                const active = activeProyecto?.id === proj.id;
                return (
                  <TouchableOpacity
                    key={proj.id}
                    style={[styles.projTab, active && styles.projTabActive]}
                    onPress={() => setActiveProyectoId(proj.id)}
                  >
                    <ThemedText style={[styles.projTabText, active && styles.projTabTextActive]}>
                      {proj.nombre}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {!activeProyecto && !showCreate && (
            <View style={styles.emptyCard}>
              <MaterialIcons name="forest" size={32} color={EcoColors.primary} />
              <ThemedText style={styles.emptyTitle}>Sin proyectos en este predio</ThemedText>
              <ThemedText style={styles.emptyDesc}>
                Toca «Nuevo proyecto» para calcular plántulas, compost, agua inicial e insumos según el área del predio.
              </ThemedText>
            </View>
          )}

          {activeProyecto && calc && (
            <>
              <View style={styles.card}>
                <View style={styles.projHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <ThemedText style={styles.cardTitle}>{activeProyecto.nombre}</ThemedText>
                    <ThemedText style={styles.helperText}>
                      Patrón: {activeProyecto.patron} · {activeProyecto.espaciado_m} m · Hoyo {activeProyecto.hoyo_lado_cm}×{activeProyecto.hoyo_profundidad_cm} cm
                    </ThemedText>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      Alert.alert('Eliminar proyecto', `¿Eliminar ${activeProyecto.nombre}?`, [
                        { text: 'Cancelar', style: 'cancel' },
                        {
                          text: 'Eliminar',
                          style: 'destructive',
                          onPress: () => void deleteProyecto(activeProyecto.id),
                        },
                      ])
                    }
                  >
                    <MaterialIcons name="delete-outline" size={20} color={EcoColors.outline} />
                  </TouchableOpacity>
                </View>

                <View style={styles.metricsGrid}>
                  <View style={styles.metricBox}>
                    <ThemedText style={styles.metricLabel}>Plántulas</ThemedText>
                    <ThemedText style={styles.metricValue}>
                      {calc.plantulas_totales.toLocaleString('es-CO')}
                    </ThemedText>
                  </View>
                  <View style={styles.metricBox}>
                    <ThemedText style={styles.metricLabel}>Compost</ThemedText>
                    <ThemedText style={styles.metricValue}>
                      {calc.compost_kg.toLocaleString('es-CO')} kg
                    </ThemedText>
                  </View>
                  <View style={styles.metricBox}>
                    <ThemedText style={styles.metricLabel}>Agua inicial</ThemedText>
                    <ThemedText style={styles.metricValue}>
                      {calc.agua_inicial_l.toLocaleString('es-CO')} L
                    </ThemedText>
                  </View>
                  <View style={styles.metricBox}>
                    <ThemedText style={styles.metricLabel}>Área / Densidad</ThemedText>
                    <ThemedText style={styles.metricValue}>
                      {calc.area_ha} ha ({calc.densidad_por_ha}/ha)
                    </ThemedText>
                  </View>
                </View>
              </View>

              {/* Especies del proyecto */}
              <View style={styles.card}>
                <ThemedText style={styles.cardTitle}>Mezcla Botánica por Zona</ThemedText>
                {proyectoEspecies.map((pe) => (
                  <View key={pe.id} style={styles.listRow}>
                    <View style={{ flex: 1 }}>
                      <ThemedText style={styles.rowTitle}>
                        {speciesMap.get(pe.especie_id) ?? 'Especie nativa'}
                      </ThemedText>
                      <ThemedText style={styles.rowSub}>Zona: {pe.zona_plantacion.replace('_', ' ')}</ThemedText>
                    </View>
                    <ThemedText style={styles.rowStrong}>{pe.cantidad} plántulas</ThemedText>
                  </View>
                ))}
              </View>

              {/* Insumos */}
              <View style={styles.card}>
                <ThemedText style={styles.cardTitle}>Insumos del Proyecto</ThemedText>
                <ThemedText style={styles.helperText}>Toca el estado de cada insumo para actualizarlo.</ThemedText>
                {proyectoInsumos.map((ins) => (
                  <View key={ins.id} style={styles.listRow}>
                    <View style={{ flex: 1 }}>
                      <ThemedText style={styles.rowTitle}>{ins.nombre}</ThemedText>
                      <ThemedText style={styles.rowSub}>
                        {ins.cantidad} {ins.unidad} · {ins.ubicacion}
                      </ThemedText>
                    </View>
                    <TouchableOpacity
                      style={[
                        styles.stateBadge,
                        ins.estado === 'en_bodega'
                          ? styles.stateDone
                          : ins.estado === 'en_transito'
                            ? styles.stateTransit
                            : styles.statePending,
                      ]}
                      onPress={() => void updateInsumoEstado(ins.id, NEXT_SUPPLY_STATE[ins.estado])}
                    >
                      <ThemedText style={styles.stateBadgeText}>
                        {SUPPLY_STATE_LABEL[ins.estado]}
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </>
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
    gap: 14,
  },
  contextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: EcoColors.surfaceContainerLowest,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: EcoColors.surfaceContainerHigh,
  },
  contextText: {
    flex: 1,
    fontSize: 13,
    fontFamily: Fonts.headline,
    color: EcoColors.onSurface,
  },
  newProjBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: EcoColors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  newProjBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 12,
    fontFamily: Fonts.label,
  },
  card: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: EcoColors.surfaceContainerHigh,
    gap: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontFamily: Fonts.headline,
    color: EcoColors.primary,
  },
  helperText: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
  },
  label: {
    fontSize: 12,
    fontFamily: Fonts.label,
    color: EcoColors.onSurfaceVariant,
    marginTop: 2,
  },
  input: {
    backgroundColor: EcoColors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: EcoColors.onSurface,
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
    paddingHorizontal: 12,
    paddingVertical: 7,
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
    textTransform: 'capitalize',
  },
  chipTextActive: {
    color: EcoColors.onPrimary,
  },
  primaryBtn: {
    marginTop: 6,
    backgroundColor: EcoColors.primary,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 14,
    fontFamily: Fonts.headline,
  },
  projTabs: {
    gap: 8,
  },
  projTab: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: EcoColors.surfaceContainer,
  },
  projTabActive: {
    backgroundColor: EcoColors.primary,
  },
  projTabText: {
    fontSize: 13,
    fontFamily: Fonts.label,
    color: EcoColors.onSurface,
  },
  projTabTextActive: {
    color: EcoColors.onPrimary,
  },
  emptyCard: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: EcoColors.surfaceContainerHigh,
  },
  emptyTitle: {
    fontSize: 15,
    fontFamily: Fonts.headline,
    color: EcoColors.onSurface,
  },
  emptyDesc: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
    textAlign: 'center',
    lineHeight: 18,
  },
  projHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  metricBox: {
    width: '48%',
    backgroundColor: EcoColors.surfaceContainerLow,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: EcoColors.surfaceContainerHigh,
  },
  metricLabel: {
    fontSize: 11,
    color: EcoColors.onSurfaceVariant,
  },
  metricValue: {
    fontSize: 16,
    fontFamily: Fonts.headline,
    color: EcoColors.primary,
    marginTop: 2,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: EcoColors.surfaceContainer,
  },
  rowTitle: {
    fontSize: 14,
    fontFamily: Fonts.headline,
    color: EcoColors.onSurface,
  },
  rowSub: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
  },
  rowStrong: {
    fontSize: 13,
    fontFamily: Fonts.headline,
    color: EcoColors.primary,
  },
  stateBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  statePending: {
    backgroundColor: EcoColors.surfaceContainerHigh,
  },
  stateTransit: {
    backgroundColor: '#fef3c7',
  },
  stateDone: {
    backgroundColor: EcoColors.secondaryContainer,
  },
  stateBadgeText: {
    fontSize: 11,
    fontFamily: Fonts.label,
    color: EcoColors.onSurface,
  },
});
