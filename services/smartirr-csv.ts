import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  SMARTIRR_CSV_COLUMNS,
  SMARTIRR_IRRIGATION_RESULTS,
  SMARTIRR_RECORD_TYPES,
  SmartIrrCsvRange,
  SmartIrrRecord,
} from '@/constants/smartirr';

export interface TimedSmartIrrRecord {
  record: SmartIrrRecord;
  epoch: number | null;
  timeQuality: 'sincronizada' | 'reconstruida' | 'estimada' | 'sin_hora';
}

export function formatSmartIrrLocalDateTime(epoch: number | null, zonaMin: number): string {
  if (!epoch) return '';
  const d = new Date((epoch + zonaMin * 60) * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function formatSmartIrrLocalTime(epoch: number | null | undefined, zonaMin: number): string {
  if (!epoch) return '—';
  const d = new Date((epoch + zonaMin * 60) * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * Reconstructs timestamps identically to `conHora` in Bases/app_smartirr.html:
 * exact when hora_estado === 2, reconstructed from a synchronized anchor in the same boot,
 * or estimated from epoch.
 */
export function resolveRecordTimestamps(records: SmartIrrRecord[]): TimedSmartIrrRecord[] {
  const anchors: Record<number, number> = {};
  for (const r of records) {
    if (r.hora_estado === 2 && r.epoch && r.arranque != null && r.uptime_s != null) {
      anchors[r.arranque] = r.epoch - r.uptime_s;
    }
  }

  return records.map((record) => {
    let epoch: number | null = null;
    let timeQuality: TimedSmartIrrRecord['timeQuality'] = 'sin_hora';

    if (record.hora_estado === 2 && record.epoch) {
      epoch = record.epoch;
      timeQuality = 'sincronizada';
    } else if (
      record.arranque != null &&
      anchors[record.arranque] != null &&
      record.uptime_s != null
    ) {
      epoch = anchors[record.arranque] + record.uptime_s;
      timeQuality = 'reconstruida';
    } else if (record.epoch) {
      epoch = record.epoch;
      timeQuality = 'estimada';
    }

    return { record, epoch, timeQuality };
  });
}

export function filterRecordsByRange(
  timedRecords: TimedSmartIrrRecord[],
  range: SmartIrrCsvRange,
): TimedSmartIrrRecord[] {
  if (range === 'all') return timedRecords;
  const days = range === '7d' ? 7 : 30;
  const cutoffEpoch = Math.floor(Date.now() / 1000) - days * 86400;
  return timedRecords.filter((item) => item.epoch != null && item.epoch >= cutoffEpoch);
}

export function buildSmartIrrCsv(
  timedRecords: TimedSmartIrrRecord[],
  zonaMin: number,
): string {
  const header = [
    'fecha_local',
    'calidad_hora',
    'tipo_txt',
    'resultado_riego',
    ...SMARTIRR_CSV_COLUMNS,
  ].join(',');

  const lines = timedRecords.map(({ record, epoch, timeQuality }) => {
    const tipoTxt =
      record.tipo != null ? (SMARTIRR_RECORD_TYPES[record.tipo] ?? String(record.tipo)) : '';
    const resultTxt =
      record.tipo === 2 && record.codigo != null
        ? (SMARTIRR_IRRIGATION_RESULTS[record.codigo] ?? String(record.codigo))
        : '';

    const values = SMARTIRR_CSV_COLUMNS.map((col) => {
      const value = record[col];
      return value == null ? '' : String(value);
    });

    return [formatSmartIrrLocalDateTime(epoch, zonaMin), timeQuality, tipoTxt, resultTxt, ...values].join(
      ',',
    );
  });

  return `${header}\n${lines.join('\n')}\n`;
}

export async function exportSmartIrrCsvFile(
  csvContent: string,
  dialogTitle: string,
): Promise<{ fileName: string; uri: string }> {
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('SHARING_UNAVAILABLE');
  }

  const fileName = `app_dtessa_registros_${new Date().toISOString().slice(0, 10)}.csv`;
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  await file.write(csvContent);

  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    dialogTitle,
    UTI: 'public.comma-separated-values-text',
  });

  return { fileName, uri: file.uri };
}
