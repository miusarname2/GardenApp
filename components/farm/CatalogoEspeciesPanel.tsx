import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { useFarm } from '@/contexts/farm-context';

interface CatalogoEspeciesPanelProps {
  visible: boolean;
  onClose: () => void;
}

export function CatalogoEspeciesPanel({ visible, onClose }: CatalogoEspeciesPanelProps) {
  const {
    especies,
    selectedSpeciesIds,
    toggleSpeciesSelection,
    addEspecie,
    refreshSpeciesFromApi,
    isRefreshingSpecies,
    lastSpeciesRefreshMessage,
    activePredio,
  } = useFarm();

  const [search, setSearch] = useState('');
  const [selectedEstrato, setSelectedEstrato] = useState('Todas');
  const [minCompat, setMinCompat] = useState(50);
  const [showAddForm, setShowAddForm] = useState(false);

  // New species form
  const [nombreComun, setNombreComun] = useState('');
  const [nombreCientifico, setNombreCientifico] = useState('');
  const [estrato, setEstrato] = useState('Dosel');
  const [grupoFuncional, setGrupoFuncional] = useState('Nativa');
  const [serviciosText, setServiciosText] = useState('Captura de carbono, Retención hídrica');
  const [altMin, setAltMin] = useState('1200');
  const [altMax, setAltMax] = useState('2600');
  const [phMin, setPhMin] = useState('5.0');
  const [phMax, setPhMax] = useState('7.0');
  const [descripcion, setDescripcion] = useState('');

  const estratos = useMemo(() => {
    const unique = Array.from(new Set(especies.map((e) => e.estrato).filter(Boolean)));
    return ['Todas', ...unique];
  }, [especies]);

  const filteredSpecies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return especies.filter((item) => {
      if (item.compatibilidad_pct < minCompat) return false;
      if (selectedEstrato !== 'Todas' && item.estrato !== selectedEstrato) return false;
      if (
        q &&
        !item.nombre_comun.toLowerCase().includes(q) &&
        !item.nombre_cientifico.toLowerCase().includes(q) &&
        !item.servicios.some((s) => s.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [especies, minCompat, search, selectedEstrato]);

  const handleRefresh = async () => {
    const res = await refreshSpeciesFromApi();
    Alert.alert('Catálogo actualizado', res.message);
  };

  const handleAddSpecies = async () => {
    if (!nombreComun.trim()) {
      Alert.alert('Campo requerido', 'Ingresa el nombre común de la especie.');
      return;
    }
    await addEspecie({
      nombre_comun: nombreComun.trim(),
      nombre_cientifico: nombreCientifico.trim(),
      estrato: estrato.trim() || 'Dosel',
      grupo_funcional: grupoFuncional.trim() || 'Nativa',
      servicios: serviciosText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      altitud_min_msnm: altMin.trim() ? Number(altMin) : null,
      altitud_max_msnm: altMax.trim() ? Number(altMax) : null,
      ph_min: phMin.trim() ? Number(phMin.replace(',', '.')) : null,
      ph_max: phMax.trim() ? Number(phMax.replace(',', '.')) : null,
      precipitacion_min_mm: null,
      precipitacion_max_mm: null,
      imagen_url: '',
      descripcion: descripcion.trim(),
    });
    setNombreComun('');
    setNombreCientifico('');
    setDescripcion('');
    setShowAddForm(false);
    Alert.alert('Especie agregada', 'La nueva especie quedó guardada en el catálogo local.');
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
              <ThemedText style={styles.headerEyebrow}>MÓDULO 02 · ESPECIES NATIVAS</ThemedText>
              <ThemedText style={styles.headerTitle}>Catálogo de Especies</ThemedText>
            </View>
          </View>
          <TouchableOpacity style={styles.iconBtn} onPress={onClose}>
            <MaterialIcons name="close" size={22} color={EcoColors.outline} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {/* Top Actions: Recargar plantas + Agregar */}
          <View style={styles.actionBar}>
            <TouchableOpacity
              style={[styles.reloadBtn, isRefreshingSpecies && { opacity: 0.7 }]}
              onPress={() => void handleRefresh()}
              disabled={isRefreshingSpecies}
            >
              {isRefreshingSpecies ? (
                <ActivityIndicator size="small" color={EcoColors.onPrimary} />
              ) : (
                <MaterialIcons name="refresh" size={18} color={EcoColors.onPrimary} />
              )}
              <ThemedText style={styles.reloadBtnText}>
                {isRefreshingSpecies ? 'Cargando…' : 'Recargar plantas'}
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.addBtn}
              onPress={() => setShowAddForm((prev) => !prev)}
            >
              <MaterialIcons
                name={showAddForm ? 'close' : 'add'}
                size={18}
                color={EcoColors.primary}
              />
              <ThemedText style={styles.addBtnText}>
                {showAddForm ? 'Cancelar' : 'Agregar'}
              </ThemedText>
            </TouchableOpacity>
          </View>

          {lastSpeciesRefreshMessage && (
            <View style={styles.noticeBanner}>
              <MaterialIcons name="info-outline" size={16} color={EcoColors.onSecondaryContainer} />
              <ThemedText style={styles.noticeText}>{lastSpeciesRefreshMessage}</ThemedText>
            </View>
          )}

          {showAddForm && (
            <View style={styles.formCard}>
              <ThemedText style={styles.cardTitle}>Registrar nueva especie</ThemedText>
              <TextInput
                style={styles.input}
                value={nombreComun}
                onChangeText={setNombreComun}
                placeholder="Nombre común * (ej. Drago)"
                placeholderTextColor={EcoColors.outline}
              />
              <TextInput
                style={styles.input}
                value={nombreCientifico}
                onChangeText={setNombreCientifico}
                placeholder="Nombre científico (ej. Croton magdalenensis)"
                placeholderTextColor={EcoColors.outline}
              />
              <View style={styles.row2}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={estrato}
                  onChangeText={setEstrato}
                  placeholder="Estrato (Dosel)"
                  placeholderTextColor={EcoColors.outline}
                />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={grupoFuncional}
                  onChangeText={setGrupoFuncional}
                  placeholder="Grupo funcional"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
              <TextInput
                style={styles.input}
                value={serviciosText}
                onChangeText={setServiciosText}
                placeholder="Servicios (separados por coma)"
                placeholderTextColor={EcoColors.outline}
              />
              <View style={styles.row2}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={altMin}
                  onChangeText={setAltMin}
                  keyboardType="numeric"
                  placeholder="Alt. mín"
                  placeholderTextColor={EcoColors.outline}
                />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={altMax}
                  onChangeText={setAltMax}
                  keyboardType="numeric"
                  placeholder="Alt. máx"
                  placeholderTextColor={EcoColors.outline}
                />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={phMin}
                  onChangeText={setPhMin}
                  keyboardType="decimal-pad"
                  placeholder="pH mín"
                  placeholderTextColor={EcoColors.outline}
                />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={phMax}
                  onChangeText={setPhMax}
                  keyboardType="decimal-pad"
                  placeholder="pH máx"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
              <TextInput
                style={[styles.input, { minHeight: 56 }]}
                value={descripcion}
                onChangeText={setDescripcion}
                multiline
                placeholder="Descripción breve..."
                placeholderTextColor={EcoColors.outline}
              />
              <TouchableOpacity style={styles.saveSpeciesBtn} onPress={() => void handleAddSpecies()}>
                <ThemedText style={styles.saveSpeciesBtnText}>Guardar en Catálogo</ThemedText>
              </TouchableOpacity>
            </View>
          )}

          {/* Search and filters */}
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Buscar por nombre, científico o servicio..."
            placeholderTextColor={EcoColors.outline}
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {estratos.map((item) => {
              const active = selectedEstrato === item;
              return (
                <TouchableOpacity
                  key={item}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setSelectedEstrato(item)}
                >
                  <ThemedText style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {item}
                  </ThemedText>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.compatFilterRow}>
            <ThemedText style={styles.compatFilterLabel}>
              Compatibilidad mínima ({activePredio?.nombre ?? 'Predio'}):
            </ThemedText>
            <View style={styles.compatChips}>
              {[50, 70, 85].map((pct) => (
                <TouchableOpacity
                  key={pct}
                  style={[styles.miniChip, minCompat === pct && styles.miniChipActive]}
                  onPress={() => setMinCompat(pct)}
                >
                  <ThemedText
                    style={[styles.miniChipText, minCompat === pct && styles.miniChipTextActive]}
                  >
                    ≥{pct}%
                  </ThemedText>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <ThemedText style={styles.countSummary}>
            Mostrando {filteredSpecies.length} de {especies.length} especies · {selectedSpeciesIds.length} seleccionadas para proyecto
          </ThemedText>

          {/* Species cards */}
          <View style={styles.listGap}>
            {filteredSpecies.map((esp) => {
              const selected = selectedSpeciesIds.includes(esp.id);
              return (
                <TouchableOpacity
                  key={esp.id}
                  style={[styles.speciesCard, selected && styles.speciesCardSelected]}
                  onPress={() => toggleSpeciesSelection(esp.id)}
                  activeOpacity={0.85}
                >
                  <View style={styles.speciesTop}>
                    <View style={{ flex: 1 }}>
                      <ThemedText style={styles.speciesName}>{esp.nombre_comun}</ThemedText>
                      {!!esp.nombre_cientifico && (
                        <ThemedText style={styles.speciesSci}>{esp.nombre_cientifico}</ThemedText>
                      )}
                    </View>
                    <View style={styles.compatBadge}>
                      <ThemedText style={styles.compatBadgeText}>{esp.compatibilidad_pct}%</ThemedText>
                    </View>
                    <MaterialIcons
                      name={selected ? 'check-circle' : 'radio-button-unchecked'}
                      size={22}
                      color={selected ? EcoColors.primary : EcoColors.outline}
                    />
                  </View>

                  <View style={styles.tagRow}>
                    <View style={styles.estratoPill}>
                      <ThemedText style={styles.estratoText}>{esp.estrato}</ThemedText>
                    </View>
                    {esp.servicios.slice(0, 3).map((srv) => (
                      <View key={srv} style={styles.servicePill}>
                        <ThemedText style={styles.serviceText}>{srv}</ThemedText>
                      </View>
                    ))}
                  </View>

                  {!!esp.descripcion && (
                    <ThemedText style={styles.speciesDesc}>{esp.descripcion}</ThemedText>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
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
    gap: 12,
  },
  actionBar: {
    flexDirection: 'row',
    gap: 10,
  },
  reloadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: EcoColors.primary,
    paddingVertical: 12,
    borderRadius: 14,
  },
  reloadBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 14,
    fontFamily: Fonts.headline,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderWidth: 1.5,
    borderColor: EcoColors.primary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
  },
  addBtnText: {
    color: EcoColors.primary,
    fontSize: 14,
    fontFamily: Fonts.headline,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: EcoColors.secondaryContainer,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    color: EcoColors.onSecondaryContainer,
  },
  formCard: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
    gap: 10,
  },
  cardTitle: {
    fontSize: 15,
    fontFamily: Fonts.headline,
    color: EcoColors.primary,
  },
  input: {
    backgroundColor: EcoColors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: EcoColors.onSurface,
  },
  row2: {
    flexDirection: 'row',
    gap: 8,
  },
  saveSpeciesBtn: {
    backgroundColor: EcoColors.primary,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  saveSpeciesBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 13,
    fontFamily: Fonts.headline,
  },
  searchInput: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: EcoColors.onSurface,
  },
  filterRow: {
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: EcoColors.surfaceContainer,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
  },
  filterChipActive: {
    backgroundColor: EcoColors.primary,
    borderColor: EcoColors.primary,
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: Fonts.label,
    color: EcoColors.onSurface,
  },
  filterChipTextActive: {
    color: EcoColors.onPrimary,
  },
  compatFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  compatFilterLabel: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
    flex: 1,
  },
  compatChips: {
    flexDirection: 'row',
    gap: 6,
  },
  miniChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: EcoColors.surfaceContainer,
  },
  miniChipActive: {
    backgroundColor: EcoColors.primary,
  },
  miniChipText: {
    fontSize: 11,
    fontFamily: Fonts.label,
    color: EcoColors.onSurface,
  },
  miniChipTextActive: {
    color: EcoColors.onPrimary,
  },
  countSummary: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
  },
  listGap: {
    gap: 10,
  },
  speciesCard: {
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    borderColor: EcoColors.surfaceContainerHigh,
    gap: 8,
  },
  speciesCardSelected: {
    borderColor: EcoColors.primary,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  speciesTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  speciesName: {
    fontSize: 15,
    fontFamily: Fonts.headline,
    color: EcoColors.onSurface,
  },
  speciesSci: {
    fontSize: 12,
    fontStyle: 'italic',
    color: EcoColors.onSurfaceVariant,
  },
  compatBadge: {
    backgroundColor: EcoColors.secondaryContainer,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  compatBadgeText: {
    fontSize: 12,
    fontFamily: Fonts.headline,
    color: EcoColors.onSecondaryContainer,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  estratoPill: {
    backgroundColor: EcoColors.tertiaryFixed,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  estratoText: {
    fontSize: 11,
    fontFamily: Fonts.label,
    color: EcoColors.onTertiaryFixed,
  },
  servicePill: {
    backgroundColor: EcoColors.surfaceContainer,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  serviceText: {
    fontSize: 11,
    color: EcoColors.onSurfaceVariant,
  },
  speciesDesc: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
    lineHeight: 17,
  },
});
