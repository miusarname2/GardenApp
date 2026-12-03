import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { getDb, setupDatabase } from '@/db';
import { getAiProxyBaseUrl, getAiProxyToken } from '@/services/agent/ai-proxy-client';

export interface GpsPoint {
  lat: number;
  lng: number;
}

export interface Finca {
  id: string;
  nombre: string;
  municipio: string;
  departamento: string;
  area_ha: number;
  altitud_msnm: number | null;
  lat: number | null;
  lng: number | null;
  descripcion: string;
}

export interface Predio {
  id: string;
  finca_id: string;
  codigo: string;
  nombre: string;
  area_ha: number;
  prioridad: 'alta' | 'media' | 'baja';
  altitud_msnm: number | null;
  pendiente_grados: number | null;
  lat: number | null;
  lng: number | null;
  polygon: GpsPoint[];
  sensor_mac: string | null;
}

export type ObjetivoPrioritario = 'hidrica' | 'corredor' | 'erosion' | '';
export type RegimenPrecipitacion = 'bimodal' | 'monomodal';
export type RiesgoAcarreo = 'bajo' | 'medio' | 'medio_alto' | 'alto';
export type ConectividadFauna = 'continuo' | 'parcial' | 'interrumpido';

export interface Diagnostico {
  id: string;
  predio_id: string;
  objetivo_prioritario: ObjetivoPrioritario;
  ph: number | null;
  textura: string;
  materia_organica_pct: number | null;
  humedad_retencion_pct: number | null;
  perdida_cobertura_pct: number | null;
  precipitacion_anual_mm: number | null;
  precipitacion_mensual: number[];
  regimen_precipitacion: RegimenPrecipitacion;
  franja_riparia_legal_m: number | null;
  riesgo_acarreo: RiesgoAcarreo;
  conectividad_fauna: ConectividadFauna;
  ventana_siembra: string;
  observaciones: string;
}

export interface Especie {
  id: string;
  nombre_comun: string;
  nombre_cientifico: string;
  estrato: string;
  grupo_funcional: string;
  servicios: string[];
  altitud_min_msnm: number | null;
  altitud_max_msnm: number | null;
  ph_min: number | null;
  ph_max: number | null;
  precipitacion_min_mm: number | null;
  precipitacion_max_mm: number | null;
  imagen_url: string;
  descripcion: string;
  origen: 'seed' | 'local' | 'api';
  compatibilidad_pct: number;
}

export type PatronSiembra = 'tresbolillo' | 'cuadrado' | 'rectangular';

export interface Proyecto {
  id: string;
  predio_id: string;
  diagnostico_id: string | null;
  nombre: string;
  patron: PatronSiembra;
  espaciado_m: number;
  area_restaurada_m2: number;
  hoyo_lado_cm: number;
  hoyo_profundidad_cm: number;
  fase: string;
  fecha_inicio: string;
}

export interface ProyectoEspecie {
  id: string;
  proyecto_id: string;
  especie_id: string;
  zona_plantacion: 'dosel_alto' | 'ripario' | 'borde';
  cantidad: number;
}

export interface ProyectoInsumo {
  id: string;
  proyecto_id: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  estado: 'pendiente' | 'en_transito' | 'en_bodega';
  ubicacion: string;
}

export interface ProjectCalculation {
  plantulas_totales: number;
  compost_kg: number;
  agua_inicial_l: number;
  area_ha: number;
  densidad_por_ha: number;
}

const ACTIVE_SELECTION_KEY = 'garden-active-farm-selection-v1';

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function computeSpeciesCompatibility(
  especie: Omit<Especie, 'compatibilidad_pct'>,
  predio: Predio | null,
  finca: Finca | null,
  diagnostico: Diagnostico | null,
): number {
  let score = 100;
  let checks = 0;

  const altitud = predio?.altitud_msnm ?? finca?.altitud_msnm ?? null;
  if (altitud !== null && especie.altitud_min_msnm !== null && especie.altitud_max_msnm !== null) {
    checks += 1;
    if (altitud < especie.altitud_min_msnm) {
      const diff = especie.altitud_min_msnm - altitud;
      score -= Math.min(35, Math.round(diff / 30));
    } else if (altitud > especie.altitud_max_msnm) {
      const diff = altitud - especie.altitud_max_msnm;
      score -= Math.min(35, Math.round(diff / 30));
    }
  }

  const ph = diagnostico?.ph ?? null;
  if (ph !== null && especie.ph_min !== null && especie.ph_max !== null) {
    checks += 1;
    if (ph < especie.ph_min) {
      score -= Math.min(30, Math.round((especie.ph_min - ph) * 18));
    } else if (ph > especie.ph_max) {
      score -= Math.min(30, Math.round((ph - especie.ph_max) * 18));
    }
  }

  const precip = diagnostico?.precipitacion_anual_mm ?? null;
  if (precip !== null && especie.precipitacion_min_mm !== null && especie.precipitacion_max_mm !== null) {
    checks += 1;
    if (precip < especie.precipitacion_min_mm) {
      score -= Math.min(25, Math.round((especie.precipitacion_min_mm - precip) / 40));
    } else if (precip > especie.precipitacion_max_mm) {
      score -= Math.min(25, Math.round((precip - especie.precipitacion_max_mm) / 40));
    }
  }

  if (checks === 0) return 85;
  return Math.max(25, Math.min(99, score));
}

export function calculateProjectMetrics(proyecto: Proyecto): ProjectCalculation {
  const spacing = Math.max(0.5, proyecto.espaciado_m || 3);
  const areaM2 = Math.max(100, proyecto.area_restaurada_m2 || 10000);
  const areaHa = areaM2 / 10000;

  // Tresbolillo yields ~15.47% higher planting density than cuadrado
  const factor =
    proyecto.patron === 'tresbolillo'
      ? 1 / (spacing * spacing * 0.866)
      : proyecto.patron === 'rectangular'
        ? 1 / (spacing * (spacing * 1.25))
        : 1 / (spacing * spacing);

  const plantulas = Math.max(1, Math.round(areaM2 * factor));
  const compostKg = Math.round(plantulas * 1.5);
  const aguaInicialL = Math.round(plantulas * 4);
  const densidadPorHa = Math.round(plantulas / Math.max(0.01, areaHa));

  return {
    plantulas_totales: plantulas,
    compost_kg: compostKg,
    agua_inicial_l: aguaInicialL,
    area_ha: Number(areaHa.toFixed(2)),
    densidad_por_ha: densidadPorHa,
  };
}

interface FarmContextValue {
  isLoaded: boolean;
  fincas: Finca[];
  activeFinca: Finca | null;
  predios: Predio[];
  activePredios: Predio[];
  activePredio: Predio | null;
  diagnostico: Diagnostico | null;
  especies: Especie[];
  selectedSpeciesIds: string[];
  proyectos: Proyecto[];
  activeProyecto: Proyecto | null;
  proyectoEspecies: ProyectoEspecie[];
  proyectoInsumos: ProyectoInsumo[];
  isRefreshingSpecies: boolean;
  lastSpeciesRefreshMessage: string | null;
  setActiveFincaId: (id: string) => Promise<void>;
  setActivePredioId: (id: string) => Promise<void>;
  setActiveProyectoId: (id: string) => void;
  toggleSpeciesSelection: (id: string) => void;
  setSelectedSpeciesIds: (ids: string[]) => void;
  createFinca: (data: Omit<Finca, 'id'>) => Promise<Finca>;
  updateFinca: (id: string, data: Partial<Omit<Finca, 'id'>>) => Promise<void>;
  deleteFinca: (id: string) => Promise<void>;
  createPredio: (data: Omit<Predio, 'id'>) => Promise<Predio>;
  updatePredio: (id: string, data: Partial<Omit<Predio, 'id'>>) => Promise<void>;
  deletePredio: (id: string) => Promise<void>;
  saveDiagnostico: (data: Omit<Diagnostico, 'id' | 'predio_id'>) => Promise<void>;
  addEspecie: (data: Omit<Especie, 'id' | 'compatibilidad_pct' | 'origen'>) => Promise<Especie>;
  refreshSpeciesFromApi: () => Promise<{ added: number; source: 'api' | 'fallback'; message: string }>;
  createProyecto: (data: {
    nombre: string;
    patron: PatronSiembra;
    espaciado_m: number;
    area_restaurada_m2: number;
    hoyo_lado_cm?: number;
    hoyo_profundidad_cm?: number;
  }) => Promise<Proyecto>;
  deleteProyecto: (id: string) => Promise<void>;
  updateInsumoEstado: (id: string, estado: ProyectoInsumo['estado']) => Promise<void>;
  reloadAll: () => void;
}

const FarmContext = createContext<FarmContextValue | null>(null);

export function FarmProvider({ children }: { children: React.ReactNode }) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [fincas, setFincas] = useState<Finca[]>([]);
  const [predios, setPredios] = useState<Predio[]>([]);
  const [activeFincaId, setActiveFincaIdState] = useState<string>('');
  const [activePredioId, setActivePredioIdState] = useState<string>('');
  const [diagnosticos, setDiagnosticos] = useState<Diagnostico[]>([]);
  const [rawEspecies, setRawEspecies] = useState<Omit<Especie, 'compatibilidad_pct'>[]>([]);
  const [selectedSpeciesIds, setSelectedSpeciesIds] = useState<string[]>([]);
  const [proyectos, setProyectos] = useState<Proyecto[]>([]);
  const [activeProyectoId, setActiveProyectoId] = useState<string>('');
  const [proyectoEspecies, setProyectoEspecies] = useState<ProyectoEspecie[]>([]);
  const [proyectoInsumos, setProyectoInsumos] = useState<ProyectoInsumo[]>([]);
  const [isRefreshingSpecies, setIsRefreshingSpecies] = useState(false);
  const [lastSpeciesRefreshMessage, setLastSpeciesRefreshMessage] = useState<string | null>(null);

  const loadFromSqlite = useCallback(() => {
    setupDatabase();
    const db = getDb();

    const fincaRows = db.getAllSync<Record<string, unknown>>(
      'SELECT * FROM fincas ORDER BY created_at ASC',
    );
    const loadedFincas: Finca[] = fincaRows.map((r) => ({
      id: String(r.id),
      nombre: String(r.nombre ?? 'Finca'),
      municipio: String(r.municipio ?? ''),
      departamento: String(r.departamento ?? ''),
      area_ha: Number(r.area_ha ?? 0),
      altitud_msnm: r.altitud_msnm !== null && r.altitud_msnm !== undefined ? Number(r.altitud_msnm) : null,
      lat: r.lat !== null && r.lat !== undefined ? Number(r.lat) : null,
      lng: r.lng !== null && r.lng !== undefined ? Number(r.lng) : null,
      descripcion: String(r.descripcion ?? ''),
    }));

    const predioRows = db.getAllSync<Record<string, unknown>>(
      'SELECT * FROM predios ORDER BY created_at ASC',
    );
    const loadedPredios: Predio[] = predioRows.map((r) => ({
      id: String(r.id),
      finca_id: String(r.finca_id),
      codigo: String(r.codigo ?? ''),
      nombre: String(r.nombre ?? 'Predio'),
      area_ha: Number(r.area_ha ?? 0),
      prioridad: (r.prioridad === 'alta' || r.prioridad === 'baja' ? r.prioridad : 'media'),
      altitud_msnm: r.altitud_msnm !== null && r.altitud_msnm !== undefined ? Number(r.altitud_msnm) : null,
      pendiente_grados: r.pendiente_grados !== null && r.pendiente_grados !== undefined ? Number(r.pendiente_grados) : null,
      lat: r.lat !== null && r.lat !== undefined ? Number(r.lat) : null,
      lng: r.lng !== null && r.lng !== undefined ? Number(r.lng) : null,
      polygon: safeParseJson<GpsPoint[]>(r.polygon_json as string | null, []),
      sensor_mac: r.sensor_mac ? String(r.sensor_mac) : null,
    }));

    const diagRows = db.getAllSync<Record<string, unknown>>(
      'SELECT * FROM diagnosticos ORDER BY created_at DESC',
    );
    const loadedDiags: Diagnostico[] = diagRows.map((r) => ({
      id: String(r.id),
      predio_id: String(r.predio_id),
      objetivo_prioritario: (r.objetivo_prioritario as ObjetivoPrioritario) || '',
      ph: r.ph !== null && r.ph !== undefined ? Number(r.ph) : null,
      textura: String(r.textura ?? ''),
      materia_organica_pct: r.materia_organica_pct !== null && r.materia_organica_pct !== undefined ? Number(r.materia_organica_pct) : null,
      humedad_retencion_pct: r.humedad_retencion_pct !== null && r.humedad_retencion_pct !== undefined ? Number(r.humedad_retencion_pct) : null,
      perdida_cobertura_pct: r.perdida_cobertura_pct !== null && r.perdida_cobertura_pct !== undefined ? Number(r.perdida_cobertura_pct) : null,
      precipitacion_anual_mm: r.precipitacion_anual_mm !== null && r.precipitacion_anual_mm !== undefined ? Number(r.precipitacion_anual_mm) : null,
      precipitacion_mensual: safeParseJson<number[]>(r.precipitacion_mensual_json as string | null, []),
      regimen_precipitacion: r.regimen_precipitacion === 'monomodal' ? 'monomodal' : 'bimodal',
      franja_riparia_legal_m: r.franja_riparia_legal_m !== null && r.franja_riparia_legal_m !== undefined ? Number(r.franja_riparia_legal_m) : null,
      riesgo_acarreo: (r.riesgo_acarreo as RiesgoAcarreo) || 'medio',
      conectividad_fauna: (r.conectividad_fauna as ConectividadFauna) || 'parcial',
      ventana_siembra: String(r.ventana_siembra ?? ''),
      observaciones: String(r.observaciones ?? ''),
    }));

    const speciesRows = db.getAllSync<Record<string, unknown>>(
      'SELECT * FROM especies ORDER BY created_at ASC',
    );
    const loadedSpecies: Omit<Especie, 'compatibilidad_pct'>[] = speciesRows.map((r) => ({
      id: String(r.id),
      nombre_comun: String(r.nombre_comun ?? 'Especie'),
      nombre_cientifico: String(r.nombre_cientifico ?? ''),
      estrato: String(r.estrato ?? 'Dosel'),
      grupo_funcional: String(r.grupo_funcional ?? ''),
      servicios: safeParseJson<string[]>(r.servicios_json as string | null, []),
      altitud_min_msnm: r.altitud_min_msnm !== null && r.altitud_min_msnm !== undefined ? Number(r.altitud_min_msnm) : null,
      altitud_max_msnm: r.altitud_max_msnm !== null && r.altitud_max_msnm !== undefined ? Number(r.altitud_max_msnm) : null,
      ph_min: r.ph_min !== null && r.ph_min !== undefined ? Number(r.ph_min) : null,
      ph_max: r.ph_max !== null && r.ph_max !== undefined ? Number(r.ph_max) : null,
      precipitacion_min_mm: r.precipitacion_min_mm !== null && r.precipitacion_min_mm !== undefined ? Number(r.precipitacion_min_mm) : null,
      precipitacion_max_mm: r.precipitacion_max_mm !== null && r.precipitacion_max_mm !== undefined ? Number(r.precipitacion_max_mm) : null,
      imagen_url: String(r.imagen_url ?? ''),
      descripcion: String(r.descripcion ?? ''),
      origen: r.origen === 'api' || r.origen === 'local' ? r.origen : 'seed',
    }));

    const projectRows = db.getAllSync<Record<string, unknown>>(
      'SELECT * FROM proyectos ORDER BY created_at DESC',
    );
    const loadedProjects: Proyecto[] = projectRows.map((r) => ({
      id: String(r.id),
      predio_id: String(r.predio_id),
      diagnostico_id: r.diagnostico_id ? String(r.diagnostico_id) : null,
      nombre: String(r.nombre ?? 'Proyecto'),
      patron: r.patron === 'cuadrado' || r.patron === 'rectangular' ? r.patron : 'tresbolillo',
      espaciado_m: Number(r.espaciado_m ?? 3),
      area_restaurada_m2: Number(r.area_restaurada_m2 ?? 10000),
      hoyo_lado_cm: Number(r.hoyo_lado_cm ?? 40),
      hoyo_profundidad_cm: Number(r.hoyo_profundidad_cm ?? 40),
      fase: String(r.fase ?? 'borrador'),
      fecha_inicio: String(r.fecha_inicio ?? ''),
    }));

    const projSpeciesRows = db.getAllSync<Record<string, unknown>>('SELECT * FROM proyecto_especies');
    const loadedProjSpecies: ProyectoEspecie[] = projSpeciesRows.map((r) => ({
      id: String(r.id),
      proyecto_id: String(r.proyecto_id),
      especie_id: String(r.especie_id),
      zona_plantacion: (r.zona_plantacion === 'ripario' || r.zona_plantacion === 'borde' ? r.zona_plantacion : 'dosel_alto'),
      cantidad: Number(r.cantidad ?? 100),
    }));

    const projInsumoRows = db.getAllSync<Record<string, unknown>>('SELECT * FROM proyecto_insumos');
    const loadedProjInsumos: ProyectoInsumo[] = projInsumoRows.map((r) => ({
      id: String(r.id),
      proyecto_id: String(r.proyecto_id),
      nombre: String(r.nombre ?? 'Insumo'),
      unidad: String(r.unidad ?? 'und'),
      cantidad: Number(r.cantidad ?? 0),
      estado: r.estado === 'en_transito' || r.estado === 'en_bodega' ? r.estado : 'pendiente',
      ubicacion: String(r.ubicacion ?? ''),
    }));

    setFincas(loadedFincas);
    setPredios(loadedPredios);
    setDiagnosticos(loadedDiags);
    setRawEspecies(loadedSpecies);
    setProyectos(loadedProjects);
    setProyectoEspecies(loadedProjSpecies);
    setProyectoInsumos(loadedProjInsumos);

    return { loadedFincas, loadedPredios, loadedProjects };
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const { loadedFincas, loadedPredios, loadedProjects } = loadFromSqlite();
      try {
        const saved = await AsyncStorage.getItem(ACTIVE_SELECTION_KEY);
        const parsed = saved ? (JSON.parse(saved) as { fincaId?: string; predioId?: string }) : {};
        if (!active) return;
        const fincaExists = loadedFincas.some((f) => f.id === parsed.fincaId);
        const initialFincaId = fincaExists ? (parsed.fincaId as string) : (loadedFincas[0]?.id ?? '');
        const matchingPredios = loadedPredios.filter((p) => p.finca_id === initialFincaId);
        const predioExists = matchingPredios.some((p) => p.id === parsed.predioId);
        const initialPredioId = predioExists ? (parsed.predioId as string) : (matchingPredios[0]?.id ?? '');

        setActiveFincaIdState(initialFincaId);
        setActivePredioIdState(initialPredioId);
        const firstProj = loadedProjects.find((p) => p.predio_id === initialPredioId);
        setActiveProyectoId(firstProj?.id ?? '');
      } catch {
        if (!active) return;
        const initialFincaId = loadedFincas[0]?.id ?? '';
        const initialPredioId = loadedPredios.find((p) => p.finca_id === initialFincaId)?.id ?? '';
        setActiveFincaIdState(initialFincaId);
        setActivePredioIdState(initialPredioId);
      } finally {
        if (active) setIsLoaded(true);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [loadFromSqlite]);

  const persistSelection = async (fincaId: string, predioId: string) => {
    try {
      await AsyncStorage.setItem(ACTIVE_SELECTION_KEY, JSON.stringify({ fincaId, predioId }));
    } catch (e) {
      console.warn('[FarmContext] Failed to save selection:', e);
    }
  };

  const activeFinca = useMemo(
    () => fincas.find((f) => f.id === activeFincaId) ?? fincas[0] ?? null,
    [activeFincaId, fincas],
  );

  const activePredios = useMemo(
    () => (activeFinca ? predios.filter((p) => p.finca_id === activeFinca.id) : []),
    [activeFinca, predios],
  );

  const activePredio = useMemo(
    () => activePredios.find((p) => p.id === activePredioId) ?? activePredios[0] ?? null,
    [activePredioId, activePredios],
  );

  const diagnostico = useMemo(
    () => (activePredio ? diagnosticos.find((d) => d.predio_id === activePredio.id) ?? null : null),
    [activePredio, diagnosticos],
  );

  const especies = useMemo<Especie[]>(() => {
    return rawEspecies
      .map((esp) => ({
        ...esp,
        compatibilidad_pct: computeSpeciesCompatibility(esp, activePredio, activeFinca, diagnostico),
      }))
      .sort((a, b) => b.compatibilidad_pct - a.compatibilidad_pct);
  }, [rawEspecies, activePredio, activeFinca, diagnostico]);

  const predioProyectos = useMemo(
    () => (activePredio ? proyectos.filter((p) => p.predio_id === activePredio.id) : []),
    [activePredio, proyectos],
  );

  const activeProyecto = useMemo(
    () => predioProyectos.find((p) => p.id === activeProyectoId) ?? predioProyectos[0] ?? null,
    [activeProyectoId, predioProyectos],
  );

  const setActiveFincaId = useCallback(async (id: string) => {
    setActiveFincaIdState(id);
    const firstPredio = predios.find((p) => p.finca_id === id);
    const nextPredioId = firstPredio?.id ?? '';
    setActivePredioIdState(nextPredioId);
    const firstProj = proyectos.find((p) => p.predio_id === nextPredioId);
    setActiveProyectoId(firstProj?.id ?? '');
    await persistSelection(id, nextPredioId);
  }, [predios, proyectos]);

  const setActivePredioId = useCallback(async (id: string) => {
    setActivePredioIdState(id);
    const firstProj = proyectos.find((p) => p.predio_id === id);
    setActiveProyectoId(firstProj?.id ?? '');
    await persistSelection(activeFinca?.id ?? '', id);
  }, [activeFinca, proyectos]);

  const toggleSpeciesSelection = useCallback((id: string) => {
    setSelectedSpeciesIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }, []);

  const createFinca = useCallback(async (data: Omit<Finca, 'id'>) => {
    const db = getDb();
    const id = createId('finca');
    db.runSync(
      `INSERT INTO fincas (id, nombre, municipio, departamento, area_ha, altitud_msnm, lat, lng, descripcion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, data.nombre, data.municipio, data.departamento, data.area_ha, data.altitud_msnm, data.lat, data.lng, data.descripcion],
    );
    const created: Finca = { id, ...data };
    loadFromSqlite();
    setActiveFincaIdState(id);
    setActivePredioIdState('');
    await persistSelection(id, '');
    return created;
  }, [loadFromSqlite]);

  const updateFinca = useCallback(async (id: string, data: Partial<Omit<Finca, 'id'>>) => {
    const db = getDb();
    const current = fincas.find((f) => f.id === id);
    if (!current) return;
    const merged = { ...current, ...data };
    db.runSync(
      `UPDATE fincas SET nombre = ?, municipio = ?, departamento = ?, area_ha = ?, altitud_msnm = ?, lat = ?, lng = ?, descripcion = ? WHERE id = ?`,
      [merged.nombre, merged.municipio, merged.departamento, merged.area_ha, merged.altitud_msnm, merged.lat, merged.lng, merged.descripcion, id],
    );
    loadFromSqlite();
  }, [fincas, loadFromSqlite]);

  const deleteFinca = useCallback(async (id: string) => {
    const db = getDb();
    db.runSync('DELETE FROM predios WHERE finca_id = ?', [id]);
    db.runSync('DELETE FROM fincas WHERE id = ?', [id]);
    const { loadedFincas, loadedPredios } = loadFromSqlite();
    if (activeFinca?.id === id) {
      const nextFincaId = loadedFincas[0]?.id ?? '';
      const nextPredioId = loadedPredios.find((p) => p.finca_id === nextFincaId)?.id ?? '';
      setActiveFincaIdState(nextFincaId);
      setActivePredioIdState(nextPredioId);
      await persistSelection(nextFincaId, nextPredioId);
    }
  }, [activeFinca, loadFromSqlite]);

  const createPredio = useCallback(async (data: Omit<Predio, 'id'>) => {
    const db = getDb();
    const id = createId('predio');
    db.runSync(
      `INSERT INTO predios (id, finca_id, codigo, nombre, area_ha, prioridad, altitud_msnm, pendiente_grados, lat, lng, polygon_json, sensor_mac)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.finca_id,
        data.codigo,
        data.nombre,
        data.area_ha,
        data.prioridad,
        data.altitud_msnm,
        data.pendiente_grados,
        data.lat,
        data.lng,
        JSON.stringify(data.polygon ?? []),
        data.sensor_mac,
      ],
    );
    const created: Predio = { id, ...data };
    loadFromSqlite();
    setActivePredioIdState(id);
    await persistSelection(data.finca_id, id);
    return created;
  }, [loadFromSqlite]);

  const updatePredio = useCallback(async (id: string, data: Partial<Omit<Predio, 'id'>>) => {
    const db = getDb();
    const current = predios.find((p) => p.id === id);
    if (!current) return;
    const merged = { ...current, ...data };
    db.runSync(
      `UPDATE predios SET codigo = ?, nombre = ?, area_ha = ?, prioridad = ?, altitud_msnm = ?, pendiente_grados = ?, lat = ?, lng = ?, polygon_json = ?, sensor_mac = ? WHERE id = ?`,
      [
        merged.codigo,
        merged.nombre,
        merged.area_ha,
        merged.prioridad,
        merged.altitud_msnm,
        merged.pendiente_grados,
        merged.lat,
        merged.lng,
        JSON.stringify(merged.polygon ?? []),
        merged.sensor_mac,
        id,
      ],
    );
    loadFromSqlite();
  }, [loadFromSqlite, predios]);

  const deletePredio = useCallback(async (id: string) => {
    const db = getDb();
    db.runSync('DELETE FROM diagnosticos WHERE predio_id = ?', [id]);
    db.runSync('DELETE FROM proyectos WHERE predio_id = ?', [id]);
    db.runSync('DELETE FROM predios WHERE id = ?', [id]);
    const { loadedPredios } = loadFromSqlite();
    if (activePredio?.id === id) {
      const nextPredio = loadedPredios.find((p) => p.finca_id === (activeFinca?.id ?? ''));
      const nextPredioId = nextPredio?.id ?? '';
      setActivePredioIdState(nextPredioId);
      await persistSelection(activeFinca?.id ?? '', nextPredioId);
    }
  }, [activeFinca, activePredio, loadFromSqlite]);

  const saveDiagnostico = useCallback(async (data: Omit<Diagnostico, 'id' | 'predio_id'>) => {
    if (!activePredio) return;
    const db = getDb();
    const existing = diagnosticos.find((d) => d.predio_id === activePredio.id);
    if (existing) {
      db.runSync(
        `UPDATE diagnosticos SET
          objetivo_prioritario = ?, ph = ?, textura = ?, materia_organica_pct = ?,
          humedad_retencion_pct = ?, perdida_cobertura_pct = ?, precipitacion_anual_mm = ?,
          precipitacion_mensual_json = ?, regimen_precipitacion = ?, franja_riparia_legal_m = ?,
          riesgo_acarreo = ?, conectividad_fauna = ?, ventana_siembra = ?, observaciones = ?
        WHERE id = ?`,
        [
          data.objetivo_prioritario,
          data.ph,
          data.textura,
          data.materia_organica_pct,
          data.humedad_retencion_pct,
          data.perdida_cobertura_pct,
          data.precipitacion_anual_mm,
          JSON.stringify(data.precipitacion_mensual),
          data.regimen_precipitacion,
          data.franja_riparia_legal_m,
          data.riesgo_acarreo,
          data.conectividad_fauna,
          data.ventana_siembra,
          data.observaciones,
          existing.id,
        ],
      );
    } else {
      const id = createId('diag');
      db.runSync(
        `INSERT INTO diagnosticos (
          id, predio_id, objetivo_prioritario, ph, textura, materia_organica_pct,
          humedad_retencion_pct, perdida_cobertura_pct, precipitacion_anual_mm,
          precipitacion_mensual_json, regimen_precipitacion, franja_riparia_legal_m,
          riesgo_acarreo, conectividad_fauna, ventana_siembra, observaciones
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          activePredio.id,
          data.objetivo_prioritario,
          data.ph,
          data.textura,
          data.materia_organica_pct,
          data.humedad_retencion_pct,
          data.perdida_cobertura_pct,
          data.precipitacion_anual_mm,
          JSON.stringify(data.precipitacion_mensual),
          data.regimen_precipitacion,
          data.franja_riparia_legal_m,
          data.riesgo_acarreo,
          data.conectividad_fauna,
          data.ventana_siembra,
          data.observaciones,
        ],
      );
    }
    loadFromSqlite();
  }, [activePredio, diagnosticos, loadFromSqlite]);

  const addEspecie = useCallback(async (data: Omit<Especie, 'id' | 'compatibilidad_pct' | 'origen'>) => {
    const db = getDb();
    const id = createId('esp');
    db.runSync(
      `INSERT INTO especies (
        id, nombre_comun, nombre_cientifico, estrato, grupo_funcional, servicios_json,
        altitud_min_msnm, altitud_max_msnm, ph_min, ph_max, precipitacion_min_mm,
        precipitacion_max_mm, imagen_url, descripcion, origen
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        data.nombre_comun,
        data.nombre_cientifico,
        data.estrato,
        data.grupo_funcional,
        JSON.stringify(data.servicios ?? []),
        data.altitud_min_msnm,
        data.altitud_max_msnm,
        data.ph_min,
        data.ph_max,
        data.precipitacion_min_mm,
        data.precipitacion_max_mm,
        data.imagen_url,
        data.descripcion,
        'local',
      ],
    );
    loadFromSqlite();
    return {
      ...data,
      id,
      origen: 'local' as const,
      compatibilidad_pct: computeSpeciesCompatibility(
        { ...data, id, origen: 'local' as const },
        activePredio,
        activeFinca,
        diagnostico,
      ),
    };
  }, [activeFinca, activePredio, diagnostico, loadFromSqlite]);

  const refreshSpeciesFromApi = useCallback(async (): Promise<{
    added: number;
    source: 'api' | 'fallback';
    message: string;
  }> => {
    setIsRefreshingSpecies(true);
    setLastSpeciesRefreshMessage(null);
    try {
      const baseUrl = getAiProxyBaseUrl();
      const token = getAiProxyToken();
      let remoteSpecies: Array<Partial<Especie> & { nombre_comun: string }> = [];
      let source: 'api' | 'fallback' = 'api';

      if (baseUrl) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);
        try {
          const response = await fetch(`${baseUrl}/v1/species/catalog`, {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              altitud_msnm: activePredio?.altitud_msnm ?? activeFinca?.altitud_msnm ?? 1750,
              ph: diagnostico?.ph ?? 5.8,
              precipitacion_mm: diagnostico?.precipitacion_anual_mm ?? 2000,
              existing_names: rawEspecies.map((e) => e.nombre_comun),
            }),
          });
          if (response.ok) {
            const payload = (await response.json()) as { species?: Array<Partial<Especie> & { nombre_comun: string }> };
            if (Array.isArray(payload.species)) {
              remoteSpecies = payload.species;
            }
          } else {
            source = 'fallback';
          }
        } catch {
          source = 'fallback';
        } finally {
          clearTimeout(timeoutId);
        }
      } else {
        source = 'fallback';
      }

      // If API is offline/unconfigured, provide extended regional native species bundle so button still works offline
      if (remoteSpecies.length === 0 && source === 'fallback') {
        remoteSpecies = [
          {
            id: 'api-esp-yarumo',
            nombre_comun: 'Yarumo Blanco',
            nombre_cientifico: 'Cecropia telealba',
            estrato: 'Dosel',
            grupo_funcional: 'Pionera',
            servicios: ['Fijación de carbono', 'Alimento para fauna', 'Sombra inicial'],
            altitud_min_msnm: 1200,
            altitud_max_msnm: 2600,
            ph_min: 4.8,
            ph_max: 6.8,
            precipitacion_min_mm: 1200,
            precipitacion_max_mm: 3000,
            descripcion: 'Especie pionera de rápido crecimiento para restauración temprana de claros.',
          },
          {
            id: 'api-esp-sietecueros',
            nombre_comun: 'Sietecueros',
            nombre_cientifico: 'Andesanthus lepidotus',
            estrato: 'Sotobosque',
            grupo_funcional: 'Polinizadora',
            servicios: ['Atractivo polinizadores', 'Restauración de borde', 'Ornamental nativo'],
            altitud_min_msnm: 1500,
            altitud_max_msnm: 2900,
            ph_min: 4.5,
            ph_max: 6.5,
            precipitacion_min_mm: 1000,
            precipitacion_max_mm: 2800,
            descripcion: 'Arbusto andino de floración púrpura muy resistente a suelos ácidos.',
          },
          {
            id: 'api-esp-sauce',
            nombre_comun: 'Sauce Criollo',
            nombre_cientifico: 'Salix humboldtiana',
            estrato: 'Dosel Medio',
            grupo_funcional: 'Riparia',
            servicios: ['Protección hídrica', 'Control de erosión', 'Estabilización de taludes'],
            altitud_min_msnm: 500,
            altitud_max_msnm: 2500,
            ph_min: 5.5,
            ph_max: 7.5,
            precipitacion_min_mm: 900,
            precipitacion_max_mm: 2800,
            descripcion: 'Árbol ideal para franjas riparias y protección de riberas.',
          },
        ];
      }

      const db = getDb();
      const existingNames = new Set(rawEspecies.map((e) => e.nombre_comun.trim().toLowerCase()));
      let added = 0;

      for (const item of remoteSpecies) {
        const cleanName = (item.nombre_comun ?? '').trim();
        if (!cleanName || existingNames.has(cleanName.toLowerCase())) continue;
        existingNames.add(cleanName.toLowerCase());
        db.runSync(
          `INSERT INTO especies (
            id, nombre_comun, nombre_cientifico, estrato, grupo_funcional, servicios_json,
            altitud_min_msnm, altitud_max_msnm, ph_min, ph_max, precipitacion_min_mm,
            precipitacion_max_mm, imagen_url, descripcion, origen
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id || createId('api-esp'),
            cleanName,
            item.nombre_cientifico ?? '',
            item.estrato ?? 'Dosel',
            item.grupo_funcional ?? 'Nativa',
            JSON.stringify(item.servicios ?? []),
            item.altitud_min_msnm ?? null,
            item.altitud_max_msnm ?? null,
            item.ph_min ?? null,
            item.ph_max ?? null,
            item.precipitacion_min_mm ?? null,
            item.precipitacion_max_mm ?? null,
            item.imagen_url ?? '',
            item.descripcion ?? '',
            'api',
          ],
        );
        added += 1;
      }

      loadFromSqlite();
      const message =
        added > 0
          ? source === 'api'
            ? `Se agregaron ${added} especies nuevas desde la API.`
            : `Modo local: se agregaron ${added} especies regionales al catálogo.`
          : 'El catálogo ya está actualizado con todas las especies disponibles.';
      setLastSpeciesRefreshMessage(message);
      return { added, source, message };
    } finally {
      setIsRefreshingSpecies(false);
    }
  }, [activeFinca, activePredio, diagnostico, loadFromSqlite, rawEspecies]);

  const createProyecto = useCallback(async (data: {
    nombre: string;
    patron: PatronSiembra;
    espaciado_m: number;
    area_restaurada_m2: number;
    hoyo_lado_cm?: number;
    hoyo_profundidad_cm?: number;
  }) => {
    if (!activePredio) {
      throw new Error('Selecciona o crea un predio primero.');
    }
    const db = getDb();
    const id = createId('proj');
    const nuevo: Proyecto = {
      id,
      predio_id: activePredio.id,
      diagnostico_id: diagnostico?.id ?? null,
      nombre: data.nombre,
      patron: data.patron,
      espaciado_m: data.espaciado_m,
      area_restaurada_m2: data.area_restaurada_m2,
      hoyo_lado_cm: data.hoyo_lado_cm ?? 40,
      hoyo_profundidad_cm: data.hoyo_profundidad_cm ?? 40,
      fase: 'planificado',
      fecha_inicio: new Date().toISOString().slice(0, 10),
    };

    db.runSync(
      `INSERT INTO proyectos (
        id, predio_id, diagnostico_id, nombre, patron, espaciado_m,
        area_restaurada_m2, hoyo_lado_cm, hoyo_profundidad_cm, fase, fecha_inicio
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        nuevo.id,
        nuevo.predio_id,
        nuevo.diagnostico_id,
        nuevo.nombre,
        nuevo.patron,
        nuevo.espaciado_m,
        nuevo.area_restaurada_m2,
        nuevo.hoyo_lado_cm,
        nuevo.hoyo_profundidad_cm,
        nuevo.fase,
        nuevo.fecha_inicio,
      ],
    );

    const calc = calculateProjectMetrics(nuevo);
    const chosenIds = selectedSpeciesIds.length > 0 ? selectedSpeciesIds : especies.slice(0, 3).map((e) => e.id);
    const zones: Array<'dosel_alto' | 'ripario' | 'borde'> = ['dosel_alto', 'ripario', 'borde'];
    const qtyPerSpecies = Math.max(1, Math.round(calc.plantulas_totales / Math.max(1, chosenIds.length)));

    chosenIds.forEach((espId, idx) => {
      db.runSync(
        `INSERT INTO proyecto_especies (id, proyecto_id, especie_id, zona_plantacion, cantidad) VALUES (?, ?, ?, ?, ?)`,
        [createId('pesp'), id, espId, zones[idx % zones.length], qtyPerSpecies],
      );
    });

    const defaultSupplies: Array<Omit<ProyectoInsumo, 'id' | 'proyecto_id'>> = [
      { nombre: 'Compost orgánico', unidad: 'kg', cantidad: calc.compost_kg, estado: 'pendiente', ubicacion: 'Bodega central' },
      { nombre: 'Hidrogel retenedor', unidad: 'kg', cantidad: Math.max(2, Math.round(calc.plantulas_totales * 0.02)), estado: 'pendiente', ubicacion: 'Por asignar' },
      { nombre: 'Tutores de guadua/madera', unidad: 'und', cantidad: calc.plantulas_totales, estado: 'en_transito', ubicacion: 'Vivero local' },
    ];
    for (const ins of defaultSupplies) {
      db.runSync(
        `INSERT INTO proyecto_insumos (id, proyecto_id, nombre, unidad, cantidad, estado, ubicacion) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [createId('pins'), id, ins.nombre, ins.unidad, ins.cantidad, ins.estado, ins.ubicacion],
      );
    }

    loadFromSqlite();
    setActiveProyectoId(id);
    return nuevo;
  }, [activePredio, diagnostico, especies, loadFromSqlite, selectedSpeciesIds]);

  const deleteProyecto = useCallback(async (id: string) => {
    const db = getDb();
    db.runSync('DELETE FROM proyecto_especies WHERE proyecto_id = ?', [id]);
    db.runSync('DELETE FROM proyecto_insumos WHERE proyecto_id = ?', [id]);
    db.runSync('DELETE FROM proyectos WHERE id = ?', [id]);
    loadFromSqlite();
  }, [loadFromSqlite]);

  const updateInsumoEstado = useCallback(async (id: string, estado: ProyectoInsumo['estado']) => {
    const db = getDb();
    db.runSync('UPDATE proyecto_insumos SET estado = ? WHERE id = ?', [estado, id]);
    loadFromSqlite();
  }, [loadFromSqlite]);

  const value = useMemo<FarmContextValue>(
    () => ({
      isLoaded,
      fincas,
      activeFinca,
      predios,
      activePredios,
      activePredio,
      diagnostico,
      especies,
      selectedSpeciesIds,
      proyectos: predioProyectos,
      activeProyecto,
      proyectoEspecies: activeProyecto
        ? proyectoEspecies.filter((pe) => pe.proyecto_id === activeProyecto.id)
        : [],
      proyectoInsumos: activeProyecto
        ? proyectoInsumos.filter((pi) => pi.proyecto_id === activeProyecto.id)
        : [],
      isRefreshingSpecies,
      lastSpeciesRefreshMessage,
      setActiveFincaId,
      setActivePredioId,
      setActiveProyectoId,
      toggleSpeciesSelection,
      setSelectedSpeciesIds,
      createFinca,
      updateFinca,
      deleteFinca,
      createPredio,
      updatePredio,
      deletePredio,
      saveDiagnostico,
      addEspecie,
      refreshSpeciesFromApi,
      createProyecto,
      deleteProyecto,
      updateInsumoEstado,
      reloadAll: loadFromSqlite,
    }),
    [
      isLoaded,
      fincas,
      activeFinca,
      predios,
      activePredios,
      activePredio,
      diagnostico,
      especies,
      selectedSpeciesIds,
      predioProyectos,
      activeProyecto,
      proyectoEspecies,
      proyectoInsumos,
      isRefreshingSpecies,
      lastSpeciesRefreshMessage,
      setActiveFincaId,
      setActivePredioId,
      toggleSpeciesSelection,
      createFinca,
      updateFinca,
      deleteFinca,
      createPredio,
      updatePredio,
      deletePredio,
      saveDiagnostico,
      addEspecie,
      refreshSpeciesFromApi,
      createProyecto,
      deleteProyecto,
      updateInsumoEstado,
      loadFromSqlite,
    ],
  );

  return <FarmContext.Provider value={value}>{children}</FarmContext.Provider>;
}

export function useFarm() {
  const ctx = useContext(FarmContext);
  if (!ctx) {
    throw new Error('useFarm must be used within a FarmProvider');
  }
  return ctx;
}
