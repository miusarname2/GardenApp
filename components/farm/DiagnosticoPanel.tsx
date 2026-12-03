import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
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
import {
  ConectividadFauna,
  ObjetivoPrioritario,
  RegimenPrecipitacion,
  RiesgoAcarreo,
  useFarm,
} from '@/contexts/farm-context';

interface DiagnosticoPanelProps {
  visible: boolean;
  onClose: () => void;
}

const OBJECTIVES: Array<{
  id: ObjetivoPrioritario;
  label: string;
  icon: keyof typeof MaterialIcons.glyphMap;
}> = [
  { id: 'hidrica', label: 'Protección hídrica', icon: 'water-drop' },
  { id: 'corredor', label: 'Corredores biológicos', icon: 'park' },
  { id: 'erosion', label: 'Control de erosión', icon: 'terrain' },
];

export function DiagnosticoPanel({ visible, onClose }: DiagnosticoPanelProps) {
  const { activeFinca, activePredio, diagnostico, especies, updatePredio, saveDiagnostico } =
    useFarm();

  const [objetivo, setObjetivo] = useState<ObjetivoPrioritario>('hidrica');
  const [ph, setPh] = useState('5.8');
  const [textura, setTextura] = useState('Franco arcilloso');
  const [materiaOrg, setMateriaOrg] = useState('4.5');
  const [retencionHum, setRetencionHum] = useState('60');
  const [perdidaCob, setPerdidaCob] = useState('30');
  const [precipAnual, setPrecipAnual] = useState('2100');
  const [regimen, setRegimen] = useState<RegimenPrecipitacion>('bimodal');
  const [franjaRiparia, setFranjaRiparia] = useState('30');
  const [riesgo, setRiesgo] = useState<RiesgoAcarreo>('medio');
  const [conectividad, setConectividad] = useState<ConectividadFauna>('parcial');
  const [ventanaSiembra, setVentanaSiembra] = useState('Abril - Mayo / Octubre - Noviembre');
  const [observaciones, setObservaciones] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (diagnostico) {
      setObjetivo(diagnostico.objetivo_prioritario || 'hidrica');
      setPh(diagnostico.ph !== null ? String(diagnostico.ph) : '');
      setTextura(diagnostico.textura || 'Franco arcilloso');
      setMateriaOrg(
        diagnostico.materia_organica_pct !== null ? String(diagnostico.materia_organica_pct) : '',
      );
      setRetencionHum(
        diagnostico.humedad_retencion_pct !== null ? String(diagnostico.humedad_retencion_pct) : '',
      );
      setPerdidaCob(
        diagnostico.perdida_cobertura_pct !== null ? String(diagnostico.perdida_cobertura_pct) : '',
      );
      setPrecipAnual(
        diagnostico.precipitacion_anual_mm !== null ? String(diagnostico.precipitacion_anual_mm) : '',
      );
      setRegimen(diagnostico.regimen_precipitacion || 'bimodal');
      setFranjaRiparia(
        diagnostico.franja_riparia_legal_m !== null ? String(diagnostico.franja_riparia_legal_m) : '30',
      );
      setRiesgo(diagnostico.riesgo_acarreo || 'medio');
      setConectividad(diagnostico.conectividad_fauna || 'parcial');
      setVentanaSiembra(diagnostico.ventana_siembra || '');
      setObservaciones(diagnostico.observaciones || '');
    }
  }, [diagnostico, visible]);

  const avgCompatibility = especies.length
    ? Math.round(especies.reduce((sum, e) => sum + e.compatibilidad_pct, 0) / especies.length)
    : 0;

  const handleSave = async () => {
    if (!activePredio) {
      Alert.alert('Predio requerido', 'Selecciona o crea un predio en Fincas y Predios.');
      return;
    }
    setSaving(true);
    try {
      const numOrNull = (v: string) => {
        const parsed = Number(v.replace(',', '.'));
        return v.trim() && Number.isFinite(parsed) ? parsed : null;
      };
      await saveDiagnostico({
        objetivo_prioritario: objetivo,
        ph: numOrNull(ph),
        textura: textura.trim() || 'Franco',
        materia_organica_pct: numOrNull(materiaOrg),
        humedad_retencion_pct: numOrNull(retencionHum),
        perdida_cobertura_pct: numOrNull(perdidaCob),
        precipitacion_anual_mm: numOrNull(precipAnual),
        precipitacion_mensual: diagnostico?.precipitacion_mensual ?? [],
        regimen_precipitacion: regimen,
        franja_riparia_legal_m: numOrNull(franjaRiparia),
        riesgo_acarreo: riesgo,
        conectividad_fauna: conectividad,
        ventana_siembra: ventanaSiembra.trim(),
        observaciones: observaciones.trim(),
      });
      Alert.alert('Diagnóstico guardado', 'Los parámetros del predio y la compatibilidad de especies se actualizaron.');
    } finally {
      setSaving(false);
    }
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
              <ThemedText style={styles.headerEyebrow}>MÓDULO 01 · BIO-DIAGNÓSTICO</ThemedText>
              <ThemedText style={styles.headerTitle}>Parámetros del Predio</ThemedText>
            </View>
          </View>
          <TouchableOpacity style={styles.iconBtn} onPress={onClose}>
            <MaterialIcons name="close" size={22} color={EcoColors.outline} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {/* Predio activo + compatibilidad */}
          <View style={styles.summaryCard}>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.summaryEyebrow}>PREDIO ACTIVO</ThemedText>
              <ThemedText style={styles.summaryTitle}>
                {activeFinca?.nombre ?? 'Sin finca'} · {activePredio?.nombre ?? 'Sin predio'}
              </ThemedText>
              <ThemedText style={styles.summarySub}>
                {activeFinca?.municipio ?? '—'}, {activeFinca?.departamento ?? '—'} ·{' '}
                {activePredio?.area_ha ?? 0} ha · {activePredio?.altitud_msnm ?? activeFinca?.altitud_msnm ?? '—'} msnm
              </ThemedText>
            </View>
            <View style={styles.compatPill}>
              <ThemedText style={styles.compatValue}>{avgCompatibility}%</ThemedText>
              <ThemedText style={styles.compatLabel}>Compat. media</ThemedText>
            </View>
          </View>

          {/* Mapa y GPS */}
          {activePredio && (
            <View style={styles.card}>
              <ThemedText style={styles.cardTitle}>Ubicación y Perímetro</ThemedText>
              <InteractiveFarmMap
                centerLat={activePredio.lat}
                centerLng={activePredio.lng}
                polygon={activePredio.polygon}
                mode="pin"
                height={200}
                onLocationChange={(pt) =>
                  void updatePredio(activePredio.id, { lat: pt.lat, lng: pt.lng })
                }
              />
            </View>
          )}

          {/* Objetivo prioritario */}
          <View style={styles.card}>
            <ThemedText style={styles.cardTitle}>Objetivo de Reforestación Prioritario</ThemedText>
            <View style={styles.chipRow}>
              {OBJECTIVES.map((obj) => {
                const active = objetivo === obj.id;
                return (
                  <TouchableOpacity
                    key={obj.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setObjetivo(active ? '' : obj.id)}
                  >
                    <MaterialIcons
                      name={obj.icon}
                      size={15}
                      color={active ? EcoColors.onPrimary : EcoColors.primary}
                    />
                    <ThemedText style={[styles.chipText, active && styles.chipTextActive]}>
                      {obj.label}
                    </ThemedText>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Matriz Edáfica y Bioclimática */}
          <View style={styles.card}>
            <ThemedText style={styles.cardTitle}>Matriz Edáfica & Bioclimática</ThemedText>

            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>pH del suelo</ThemedText>
                <TextInput
                  style={styles.input}
                  value={ph}
                  onChangeText={setPh}
                  keyboardType="decimal-pad"
                  placeholder="5.8"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
              <View style={{ flex: 1.5 }}>
                <ThemedText style={styles.label}>Textura</ThemedText>
                <TextInput
                  style={styles.input}
                  value={textura}
                  onChangeText={setTextura}
                  placeholder="Franco arcilloso"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
            </View>

            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Materia org. (%)</ThemedText>
                <TextInput
                  style={styles.input}
                  value={materiaOrg}
                  onChangeText={setMateriaOrg}
                  keyboardType="decimal-pad"
                  placeholder="4.5"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Retención hum. (%)</ThemedText>
                <TextInput
                  style={styles.input}
                  value={retencionHum}
                  onChangeText={setRetencionHum}
                  keyboardType="decimal-pad"
                  placeholder="60"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
            </View>

            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Pérdida cobertura (%)</ThemedText>
                <TextInput
                  style={styles.input}
                  value={perdidaCob}
                  onChangeText={setPerdidaCob}
                  keyboardType="decimal-pad"
                  placeholder="30"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Precipitación (mm/año)</ThemedText>
                <TextInput
                  style={styles.input}
                  value={precipAnual}
                  onChangeText={setPrecipAnual}
                  keyboardType="numeric"
                  placeholder="2100"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
            </View>

            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <ThemedText style={styles.label}>Franja riparia (m)</ThemedText>
                <TextInput
                  style={styles.input}
                  value={franjaRiparia}
                  onChangeText={setFranjaRiparia}
                  keyboardType="numeric"
                  placeholder="30"
                  placeholderTextColor={EcoColors.outline}
                />
              </View>
              <View style={{ flex: 1.5 }}>
                <ThemedText style={styles.label}>Régimen de lluvias</ThemedText>
                <View style={styles.chipRow}>
                  {(['bimodal', 'monomodal'] as const).map((r) => (
                    <TouchableOpacity
                      key={r}
                      style={[styles.chip, regimen === r && styles.chipActive]}
                      onPress={() => setRegimen(r)}
                    >
                      <ThemedText style={[styles.chipText, regimen === r && styles.chipTextActive]}>
                        {r}
                      </ThemedText>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>

            <ThemedText style={styles.label}>Riesgo de acarreo / erosión</ThemedText>
            <View style={styles.chipRow}>
              {(['bajo', 'medio', 'medio_alto', 'alto'] as const).map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.chip, riesgo === r && styles.chipActive]}
                  onPress={() => setRiesgo(r)}
                >
                  <ThemedText style={[styles.chipText, riesgo === r && styles.chipTextActive]}>
                    {r.replace('_', ' ')}
                  </ThemedText>
                </TouchableOpacity>
              ))}
            </View>

            <ThemedText style={styles.label}>Conectividad de fauna</ThemedText>
            <View style={styles.chipRow}>
              {(['continuo', 'parcial', 'interrumpido'] as const).map((c) => (
                <TouchableOpacity
                  key={c}
                  style={[styles.chip, conectividad === c && styles.chipActive]}
                  onPress={() => setConectividad(c)}
                >
                  <ThemedText style={[styles.chipText, conectividad === c && styles.chipTextActive]}>
                    {c}
                  </ThemedText>
                </TouchableOpacity>
              ))}
            </View>

            <ThemedText style={styles.label}>Ventana de siembra recomendada</ThemedText>
            <TextInput
              style={styles.input}
              value={ventanaSiembra}
              onChangeText={setVentanaSiembra}
              placeholder="Ej. Abril - Mayo / Octubre - Noviembre"
              placeholderTextColor={EcoColors.outline}
            />

            <ThemedText style={styles.label}>Observaciones de campo</ThemedText>
            <TextInput
              style={[styles.input, { minHeight: 72 }]}
              value={observaciones}
              onChangeText={setObservaciones}
              multiline
              placeholder="Notas sobre pendiente, drenaje o vegetación existente..."
              placeholderTextColor={EcoColors.outline}
            />
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, saving && { opacity: 0.6 }]}
            disabled={saving}
            onPress={() => void handleSave()}
          >
            <ThemedText style={styles.primaryBtnText}>
              {saving ? 'Guardando diagnóstico…' : 'Guardar Diagnóstico del Predio'}
            </ThemedText>
          </TouchableOpacity>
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
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: EcoColors.surfaceContainerLowest,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: EcoColors.surfaceContainerHigh,
  },
  summaryEyebrow: {
    fontSize: 10,
    fontFamily: Fonts.label,
    color: EcoColors.tertiary,
  },
  summaryTitle: {
    fontSize: 16,
    fontFamily: Fonts.headline,
    color: EcoColors.primary,
    marginTop: 2,
  },
  summarySub: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
    marginTop: 2,
  },
  compatPill: {
    backgroundColor: EcoColors.secondaryContainer,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    alignItems: 'center',
  },
  compatValue: {
    fontSize: 18,
    fontFamily: Fonts.headline,
    color: EcoColors.onSecondaryContainer,
  },
  compatLabel: {
    fontSize: 10,
    color: EcoColors.onSecondaryContainer,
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
  row2: {
    flexDirection: 'row',
    gap: 10,
  },
  label: {
    fontSize: 12,
    fontFamily: Fonts.label,
    color: EcoColors.onSurfaceVariant,
    marginTop: 4,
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
    fontFamily: Fonts.body,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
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
  },
  chipTextActive: {
    color: EcoColors.onPrimary,
  },
  primaryBtn: {
    backgroundColor: EcoColors.primary,
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 15,
    fontFamily: Fonts.headline,
  },
});
