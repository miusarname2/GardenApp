import { MaterialIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

const NativeWebView = WebView as unknown as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebView> }
>;

import { ThemedText } from '@/components/themed-text';
import { EcoColors, Fonts } from '@/constants/theme';
import type { GpsPoint } from '@/contexts/farm-context';

type MapLayerId = 'osm' | 'topo' | 'sat';

interface InteractiveFarmMapProps {
  centerLat: number | null;
  centerLng: number | null;
  polygon?: GpsPoint[];
  mode?: 'pin' | 'polygon';
  height?: number;
  onLocationChange?: (point: GpsPoint) => void;
  onPolygonChange?: (points: GpsPoint[]) => void;
}

const DEFAULT_CENTER: GpsPoint = { lat: 5.5989, lng: -75.8194 };

export function InteractiveFarmMap({
  centerLat,
  centerLng,
  polygon = [],
  mode = 'pin',
  height = 240,
  onLocationChange,
  onPolygonChange,
}: InteractiveFarmMapProps) {
  const webViewRef = useRef<WebView>(null);
  const [layer, setLayer] = useState<MapLayerId>('osm');
  const [locating, setLocating] = useState(false);

  const effectiveCenter: GpsPoint = useMemo(
    () =>
      centerLat !== null && centerLng !== null && Number.isFinite(centerLat) && Number.isFinite(centerLng)
        ? { lat: centerLat, lng: centerLng }
        : polygon[0] ?? DEFAULT_CENTER,
    [centerLat, centerLng, polygon],
  );

  const html = useMemo(() => {
    const initialData = JSON.stringify({
      center: effectiveCenter,
      polygon,
      mode,
      layer,
    });

    return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #eff6e7; }
    .leaflet-control-attribution { font-size: 9px !important; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const state = ${initialData};
    const layers = {
      osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OSM' }),
      topo: L.tileLayer('https://tile.opentopomap.org/{z}/{x}/{y}.png', { attribution: '© OpenTopoMap' }),
      sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: '© Esri' }),
    };

    const map = L.map('map', { zoomControl: true }).setView([state.center.lat, state.center.lng], 15);
    let currentLayer = layers[state.layer] || layers.osm;
    currentLayer.addTo(map);

    let marker = L.circleMarker([state.center.lat, state.center.lng], {
      radius: 8,
      color: '#ffffff',
      weight: 2,
      fillColor: '#206223',
      fillOpacity: 1,
    }).addTo(map);

    let polyPoints = Array.isArray(state.polygon) ? state.polygon : [];
    let polyLayer = null;
    let vertexMarkers = [];

    function renderPolygon() {
      if (polyLayer) { map.removeLayer(polyLayer); polyLayer = null; }
      vertexMarkers.forEach((m) => map.removeLayer(m));
      vertexMarkers = [];

      if (polyPoints.length >= 2) {
        const latlngs = polyPoints.map((p) => [p.lat, p.lng]);
        polyLayer = polyPoints.length >= 3
          ? L.polygon(latlngs, { color: '#206223', weight: 3, fillColor: '#3a7b3a', fillOpacity: 0.22 }).addTo(map)
          : L.polyline(latlngs, { color: '#206223', weight: 3, dashArray: '4 4' }).addTo(map);
      }
      polyPoints.forEach((p) => {
        const vm = L.circleMarker([p.lat, p.lng], {
          radius: 5,
          color: '#206223',
          weight: 2,
          fillColor: '#ffffff',
          fillOpacity: 1,
        }).addTo(map);
        vertexMarkers.push(vm);
      });
    }

    renderPolygon();

    map.on('click', function(e) {
      const point = { lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) };
      if (state.mode === 'polygon') {
        polyPoints.push(point);
        renderPolygon();
        window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'polygon', points: polyPoints }));
      } else {
        marker.setLatLng([point.lat, point.lng]);
        window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'pin', point: point }));
      }
    });

    window.setMapLayer = function(nextLayer) {
      if (!layers[nextLayer] || nextLayer === state.layer) return;
      map.removeLayer(currentLayer);
      currentLayer = layers[nextLayer];
      currentLayer.addTo(map);
      state.layer = nextLayer;
    };

    window.focusPoint = function(lat, lng) {
      marker.setLatLng([lat, lng]);
      map.setView([lat, lng], 16);
    };
  </script>
</body>
</html>`;
  }, [effectiveCenter, layer, mode, polygon]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data) as
        | { type: 'pin'; point: GpsPoint }
        | { type: 'polygon'; points: GpsPoint[] };

      if (data.type === 'pin' && onLocationChange) {
        onLocationChange(data.point);
      } else if (data.type === 'polygon' && onPolygonChange) {
        onPolygonChange(data.points);
      }
    } catch {
      // Ignore malformed messages
    }
  };

  const handleCaptureGps = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permiso de ubicación',
          'Necesitamos acceso al GPS para capturar las coordenadas actuales de tu finca o predio.',
        );
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const point: GpsPoint = {
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
      };
      onLocationChange?.(point);
      webViewRef.current?.injectJavaScript(`window.focusPoint(${point.lat}, ${point.lng}); true;`);
    } catch {
      Alert.alert('GPS no disponible', 'No se pudo obtener la ubicación actual. Inténtalo de nuevo o marca el punto en el mapa.');
    } finally {
      setLocating(false);
    }
  };

  const handleSwitchLayer = (next: MapLayerId) => {
    setLayer(next);
    webViewRef.current?.injectJavaScript(`window.setMapLayer("${next}"); true;`);
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.toolbar}>
        <TouchableOpacity
          style={styles.gpsBtn}
          onPress={() => void handleCaptureGps()}
          disabled={locating}
        >
          {locating ? (
            <ActivityIndicator size="small" color={EcoColors.onPrimary} />
          ) : (
            <MaterialIcons name="my-location" size={16} color={EcoColors.onPrimary} />
          )}
          <ThemedText style={styles.gpsBtnText}>
            {locating ? 'Obteniendo GPS…' : 'Capturar GPS'}
          </ThemedText>
        </TouchableOpacity>

        <View style={styles.layerGroup}>
          {(
            [
              { id: 'osm', label: 'Mapa' },
              { id: 'topo', label: 'Topo' },
              { id: 'sat', label: 'Satélite' },
            ] as const
          ).map((item) => {
            const active = layer === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                style={[styles.layerChip, active && styles.layerChipActive]}
                onPress={() => handleSwitchLayer(item.id)}
              >
                <ThemedText style={[styles.layerChipText, active && styles.layerChipTextActive]}>
                  {item.label}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={[styles.mapContainer, { height }]}>
        {Platform.OS === 'web' ? (
          <View style={styles.webFallback}>
            <MaterialIcons name="map" size={28} color={EcoColors.primary} />
            <ThemedText style={styles.webFallbackText}>
              Coordenadas: {effectiveCenter.lat.toFixed(5)}, {effectiveCenter.lng.toFixed(5)}
            </ThemedText>
          </View>
        ) : (
          <NativeWebView
            ref={webViewRef}
            source={{ html }}
            style={styles.webview}
            onMessage={handleMessage}
            javaScriptEnabled
            domStorageEnabled
            originWhitelist={['*']}
          />
        )}
      </View>

      <View style={styles.footerRow}>
        <ThemedText style={styles.coordsText}>
          {mode === 'polygon'
            ? `Toca el mapa para trazar vértices (${polygon.length} puntos)`
            : `Lat: ${effectiveCenter.lat.toFixed(5)} · Lng: ${effectiveCenter.lng.toFixed(5)}`}
        </ThemedText>

        <View style={styles.footerActions}>
          {mode === 'polygon' && polygon.length > 0 && onPolygonChange && (
            <TouchableOpacity
              style={styles.smallActionBtn}
              onPress={() => onPolygonChange(polygon.slice(0, -1))}
            >
              <MaterialIcons name="undo" size={14} color={EcoColors.primary} />
              <ThemedText style={styles.smallActionText}>Deshacer</ThemedText>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.smallActionBtn}
            onPress={() =>
              void Linking.openURL(
                `https://www.google.com/maps/search/?api=1&query=${effectiveCenter.lat},${effectiveCenter.lng}`,
              )
            }
          >
            <MaterialIcons name="open-in-new" size={14} color={EcoColors.primary} />
            <ThemedText style={styles.smallActionText}>Google Maps</ThemedText>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 10,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: EcoColors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  gpsBtnText: {
    color: EcoColors.onPrimary,
    fontSize: 12,
    fontFamily: Fonts.headline,
  },
  layerGroup: {
    flexDirection: 'row',
    backgroundColor: EcoColors.surfaceContainer,
    borderRadius: 12,
    padding: 3,
    gap: 2,
  },
  layerChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  layerChipActive: {
    backgroundColor: EcoColors.surfaceContainerLowest,
  },
  layerChipText: {
    fontSize: 11,
    fontFamily: Fonts.label,
    color: EcoColors.onSurfaceVariant,
  },
  layerChipTextActive: {
    color: EcoColors.primary,
  },
  mapContainer: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
    backgroundColor: EcoColors.surfaceContainerLow,
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  webFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
  },
  webFallbackText: {
    fontSize: 12,
    color: EcoColors.onSurfaceVariant,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  coordsText: {
    fontSize: 11,
    color: EcoColors.onSurfaceVariant,
    fontFamily: Fonts.body,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  smallActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: EcoColors.surfaceContainerLow,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: EcoColors.outlineVariant,
  },
  smallActionText: {
    fontSize: 11,
    fontFamily: Fonts.label,
    color: EcoColors.primary,
  },
});
