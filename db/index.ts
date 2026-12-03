import * as SQLite from 'expo-sqlite';

let isDbInitialized = false;

export function setupDatabase() {
  if (isDbInitialized) return;
  
  try {
    const db = SQLite.openDatabaseSync('garden.db');
    
    // Create tables atomically
    db.execSync(`CREATE TABLE IF NOT EXISTS sensors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      mac_address TEXT UNIQUE,
      last_humidity INTEGER,
      last_temperature INTEGER,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);
    
    db.execSync(`CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sensor_id INTEGER,
      action TEXT,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sensor_id INTEGER,
      hydration INTEGER,
      exposure REAL,
      growth_index REAL,
      temperature REAL,
      humidity INTEGER,
      battery_panel INTEGER,
      battery_system INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS smartirr_records (
      seq INTEGER PRIMARY KEY,
      epoch INTEGER,
      hora_estado INTEGER,
      arranque INTEGER,
      uptime_s INTEGER,
      tipo INTEGER,
      modo INTEGER,
      v_banco REAL,
      v_min REAL,
      i_media REAL,
      i_max REAL,
      wh_carga REAL,
      wh_descarga REAL,
      t_ext REAL,
      t_caja REAL,
      t_suelo REAL,
      hum REAL,
      ce REAL,
      ph REAL,
      n REAL,
      p REAL,
      k REAL,
      ce_tope REAL,
      riego_s REAL,
      codigo INTEGER,
      i_bomba REAL,
      riego_auto INTEGER,
      led INTEGER
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS smartirr_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS fincas (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      municipio TEXT,
      departamento TEXT,
      area_ha REAL,
      altitud_msnm INTEGER,
      lat REAL,
      lng REAL,
      descripcion TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS predios (
      id TEXT PRIMARY KEY,
      finca_id TEXT NOT NULL,
      codigo TEXT,
      nombre TEXT NOT NULL,
      area_ha REAL,
      prioridad TEXT DEFAULT 'media',
      altitud_msnm INTEGER,
      pendiente_grados REAL,
      lat REAL,
      lng REAL,
      polygon_json TEXT,
      sensor_mac TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS diagnosticos (
      id TEXT PRIMARY KEY,
      predio_id TEXT NOT NULL,
      objetivo_prioritario TEXT,
      ph REAL,
      textura TEXT,
      materia_organica_pct REAL,
      humedad_retencion_pct REAL,
      perdida_cobertura_pct REAL,
      precipitacion_anual_mm REAL,
      precipitacion_mensual_json TEXT,
      regimen_precipitacion TEXT,
      franja_riparia_legal_m INTEGER,
      riesgo_acarreo TEXT,
      conectividad_fauna TEXT,
      ventana_siembra TEXT,
      observaciones TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS especies (
      id TEXT PRIMARY KEY,
      nombre_comun TEXT NOT NULL,
      nombre_cientifico TEXT,
      estrato TEXT,
      grupo_funcional TEXT,
      servicios_json TEXT,
      altitud_min_msnm INTEGER,
      altitud_max_msnm INTEGER,
      ph_min REAL,
      ph_max REAL,
      precipitacion_min_mm REAL,
      precipitacion_max_mm REAL,
      imagen_url TEXT,
      descripcion TEXT,
      origen TEXT DEFAULT 'seed',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS proyectos (
      id TEXT PRIMARY KEY,
      predio_id TEXT NOT NULL,
      diagnostico_id TEXT,
      nombre TEXT NOT NULL,
      patron TEXT DEFAULT 'tresbolillo',
      espaciado_m REAL DEFAULT 3.0,
      area_restaurada_m2 REAL,
      hoyo_lado_cm INTEGER DEFAULT 40,
      hoyo_profundidad_cm INTEGER DEFAULT 40,
      fase TEXT DEFAULT 'borrador',
      fecha_inicio TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS proyecto_especies (
      id TEXT PRIMARY KEY,
      proyecto_id TEXT NOT NULL,
      especie_id TEXT NOT NULL,
      zona_plantacion TEXT,
      cantidad INTEGER DEFAULT 100
    );`);

    db.execSync(`CREATE TABLE IF NOT EXISTS proyecto_insumos (
      id TEXT PRIMARY KEY,
      proyecto_id TEXT NOT NULL,
      nombre TEXT NOT NULL,
      unidad TEXT DEFAULT 'und',
      cantidad REAL DEFAULT 0,
      estado TEXT DEFAULT 'pendiente',
      ubicacion TEXT
    );`);
    
    // Migrations: Add new columns if they don't exist
    const columns = [
      { name: 'exposure', type: 'REAL' },
      { name: 'growth_index', type: 'REAL' },
      { name: 'temperature', type: 'REAL' },
      { name: 'humidity', type: 'INTEGER' },
      { name: 'battery_panel', type: 'INTEGER' },
      { name: 'battery_system', type: 'INTEGER' }
    ];

    columns.forEach(col => {
      try {
        db.execSync(`ALTER TABLE metrics ADD COLUMN ${col.name} ${col.type};`);
        console.log(`Migrated column: ${col.name}`);
      } catch (e) {
        // Ignored if column exists
      }
    });
    
    // Check if seeded
    try {
      const historyCount = db.getFirstSync<{ count: number }>('SELECT COUNT(*) as count FROM history');
      const metricsCount = db.getFirstSync<{ count: number }>('SELECT COUNT(*) as count FROM metrics');

      if (historyCount?.count === 0 && metricsCount?.count === 0) {
         console.log('Seeding SQLite mock data...');
         seedDatabase(db);
      }

      const fincaCount = db.getFirstSync<{ count: number }>('SELECT COUNT(*) as count FROM fincas');
      const speciesCount = db.getFirstSync<{ count: number }>('SELECT COUNT(*) as count FROM especies');
      if (fincaCount?.count === 0) {
        seedDefaultFarm(db);
      }
      if (speciesCount?.count === 0) {
        seedDefaultSpecies(db);
      }
    } catch (e) {
      console.warn('Error checking seed status:', e);
    }
    
    isDbInitialized = true;
    console.log('Local SQLite Database initialized successfully');
  } catch (error) {
    console.warn('Critical error initializing database:', error);
  }
}

function seedDatabase(db: SQLite.SQLiteDatabase) {
  try {
    const now = new Date();
    const msInDay = 24 * 60 * 60 * 1000;
    
    // Seed Metrics for last 14 days
    const insertMetric = db.prepareSync('INSERT INTO metrics (hydration, exposure, growth_index, temperature, humidity, battery_panel, battery_system, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < 14; i++) {
        // Data logic
        const date = new Date(now.getTime() - i * msInDay).toISOString();
        const hydration = 65 + Math.random() * 25; // 65-90
        const exposure = 4 + Math.random() * 4; // 4-8 hrs
        const growth = (14 - i) * 0.8 + Math.random() * 2; // ascending growth
        const temp = 22 + Math.random() * 6; // 22-28
        const humidity = 45 + Math.random() * 15; // 45-60
        const batPanel = 80 + Math.random() * 20; // 80-100
        const batSys = 70 + Math.random() * 25; // 70-95

        insertMetric.executeSync([
          Math.round(hydration), 
          Number(exposure.toFixed(1)), 
          Number(growth.toFixed(1)),
          Number(temp.toFixed(1)),
          Math.round(humidity),
          Math.round(batPanel),
          Math.round(batSys),
          date
        ]);
    }
    insertMetric.finalizeSync();

    // Seed History Events
    const insertHistory = db.prepareSync('INSERT INTO history (action, details, created_at) VALUES (?, ?, ?)');
    
    const events = [
       { action: 'New Leaf Unfurled', details: 'System detected a 15% increase in total surface area. Node health optimal.', daysAgo: 0 },
       { action: 'Watering Cycle', details: 'Automated 150ml hydration triggered. Soil moisture stabilized.', daysAgo: 1 },
       { action: 'Fertilization Cycle', details: 'Organic nitrogen-rich supplement added to irrigation system.', daysAgo: 2 },
       { action: 'Temperature Alert', details: 'Ambient temperature reached 28°C. Active cooling fan engaged briefly.', daysAgo: 4 },
       { action: 'Repotting Event', details: 'Transferred to 12" terracotta vessel. Root aeration increased.', daysAgo: 8 },
       { action: 'Pruning Session', details: 'Removed dead leaves to promote healthy growth.', daysAgo: 12 },
    ];

    events.forEach(evt => {
        const date = new Date(now.getTime() - evt.daysAgo * msInDay).toISOString();
        insertHistory.executeSync([evt.action, evt.details, date]);
    });
    insertHistory.finalizeSync();

    console.log('Seed ejecutado con éxito');
  } catch (err) {
    console.warn('Error seeding DB:', err);
  }
}

function seedDefaultFarm(db: SQLite.SQLiteDatabase) {
  try {
    const fincaId = 'finca-demo-1';
    const predioId = 'predio-demo-1';
    const diagId = 'diag-demo-1';

    db.runSync(
      `INSERT INTO fincas (id, nombre, municipio, departamento, area_ha, altitud_msnm, lat, lng, descripcion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [fincaId, 'Finca El Paraíso', 'Jardín', 'Antioquia', 18.5, 1750, 5.5989, -75.8194, 'Finca agroecológica de montaña con nacimiento hídrico.'],
    );

    const defaultPolygon = JSON.stringify([
      { lat: 5.5994, lng: -75.8199 },
      { lat: 5.5994, lng: -75.8189 },
      { lat: 5.5984, lng: -75.8189 },
      { lat: 5.5984, lng: -75.8199 },
    ]);

    db.runSync(
      `INSERT INTO predios (id, finca_id, codigo, nombre, area_ha, prioridad, altitud_msnm, pendiente_grados, lat, lng, polygon_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [predioId, fincaId, 'LOTE-01', 'Lote Naciente Alto', 4.2, 'alta', 1780, 18.5, 5.5989, -75.8194, defaultPolygon],
    );

    db.runSync(
      `INSERT INTO diagnosticos (
        id, predio_id, objetivo_prioritario, ph, textura, materia_organica_pct,
        humedad_retencion_pct, perdida_cobertura_pct, precipitacion_anual_mm,
        precipitacion_mensual_json, regimen_precipitacion, franja_riparia_legal_m,
        riesgo_acarreo, conectividad_fauna, ventana_siembra, observaciones
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        diagId,
        predioId,
        'hidrica',
        5.8,
        'Franco arcilloso',
        4.6,
        62,
        32,
        2150,
        JSON.stringify([130, 110, 170, 220, 250, 140, 110, 120, 200, 260, 240, 200]),
        'bimodal',
        30,
        'medio_alto',
        'parcial',
        'Abril - Mayo / Octubre - Noviembre',
        'Zona prioritaria de protección riparia con buena retención de humedad.',
      ],
    );
  } catch (err) {
    console.warn('Error seeding default farm:', err);
  }
}

function seedDefaultSpecies(db: SQLite.SQLiteDatabase) {
  try {
    const insert = db.prepareSync(
      `INSERT INTO especies (
        id, nombre_comun, nombre_cientifico, estrato, grupo_funcional, servicios_json,
        altitud_min_msnm, altitud_max_msnm, ph_min, ph_max, precipitacion_min_mm,
        precipitacion_max_mm, imagen_url, descripcion, origen
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const defaults = [
      [
        '048e6b49-10f8-4aa5-b9b7-8f02317576d3',
        'Guayacán Rosado',
        'Handroanthus chrysanthus',
        'Dosel',
        'Especie de dosel',
        JSON.stringify(['Raíz profunda', 'Captura de carbono', 'Atractivo polinizadores']),
        800, 2200, 5.2, 7.2, 1200, 2800,
        'https://images.unsplash.com/photo-1521193089946-b338e5bc014c?w=600&h=400&fit=crop',
        'Árbol nativo de madera densa y floración llamativa ideal para dosel y captura de carbono.',
        'seed',
      ],
      [
        'a1b20000-0000-4000-8000-000000000002',
        'Aliso Andino',
        'Alnus acuminata',
        'Dosel Medio',
        'Fijadora N2',
        JSON.stringify(['Crecimiento rápido', 'Control de erosión', 'Fijación de nitrógeno']),
        1400, 3000, 4.8, 6.8, 1000, 3200,
        'https://images.unsplash.com/photo-1425913397330-cf8af2ff40a1?w=600&h=400&fit=crop',
        'Pionera andina clave para recuperación de suelos degradados y franjas riparias.',
        'seed',
      ],
      [
        'a1b20000-0000-4000-8000-000000000003',
        'Roble de Montaña',
        'Quercus humboldtii',
        'Clímax',
        'Especie clímax',
        JSON.stringify(['Longevidad', 'Retención hídrica', 'Hábitat de fauna']),
        1500, 2800, 4.5, 6.5, 1400, 3000,
        'https://images.unsplash.com/photo-1513836279014-a89f7a76ae86?w=600&h=400&fit=crop',
        'Especie emblemática de bosques altoandinos, fundamental para regulación hídrica.',
        'seed',
      ],
      [
        'a1b20000-0000-4000-8000-000000000004',
        'Arrayán / Murta',
        'Myrcianthes leucoxyla',
        'Sotobosque',
        'Frutal nativo',
        JSON.stringify(['Alimento para fauna', 'Restauración de borde', 'Protección hídrica']),
        1600, 2900, 5.0, 6.8, 900, 2500,
        'https://images.unsplash.com/photo-1629196914216-53d9e87568bd?w=600&h=400&fit=crop',
        'Arbusto/árbol de sotobosque que atrae avifauna dispersora de semillas.',
        'seed',
      ],
      [
        'a1b20000-0000-4000-8000-000000000005',
        'Cedro de Montaña',
        'Cedrela montana',
        'Dosel Alto',
        'Especie de dosel',
        JSON.stringify(['Especie de dosel', 'Crecimiento medio', 'Captura de carbono']),
        1400, 2600, 5.2, 7.0, 1200, 2800,
        'https://images.unsplash.com/photo-1502082553048-f009c37129b9?w=600&h=400&fit=crop',
        'Árbol maderable nativo de porte alto para enriquecimiento de bosques secundarios.',
        'seed',
      ],
      [
        'a1b20000-0000-4000-8000-000000000006',
        'Nogal Silvestre',
        'Juglans neotropica',
        'Dosel Clímax',
        'Especie clímax',
        JSON.stringify(['Alimento para fauna', 'Longevidad', 'Control de erosión']),
        1200, 2500, 5.5, 7.2, 1100, 2600,
        'https://images.unsplash.com/photo-1524661135-423995f22d0b?w=600&h=400&fit=crop',
        'Especie de alto valor ecológico para conectividad biológica y estabilidad de laderas.',
        'seed',
      ],
    ];

    for (const row of defaults) {
      insert.executeSync(row);
    }
    insert.finalizeSync();
  } catch (err) {
    console.warn('Error seeding default species:', err);
  }
}

export function getDb() {
  return SQLite.openDatabaseSync('garden.db');
}
