import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet.heat';
import { SeverityLabel } from '@civicpulse/types';

export interface MapMarkerItem {
  id: string;
  ticketNo?: string;
  title: string;
  lat: number;
  lng: number;
  severityLabel?: SeverityLabel | string;
  reportCount?: number;
  isSuspectedLeak?: boolean;
}

interface MapViewProps {
  center?: [number, number];
  zoom?: number;
  height?: string;
  markers?: MapMarkerItem[];
  showHeatmap?: boolean;
  onToggleHeatmap?: () => void;
  draggablePin?: [number, number];
  onPinChange?: (lat: number, lng: number) => void;
  onMarkerClick?: (id: string) => void;
}

const DEFAULT_CENTER: [number, number] = [
  Number(import.meta.env.VITE_DEFAULT_LAT || 19.082),
  Number(import.meta.env.VITE_DEFAULT_LNG || 72.858),
];

function severityColor(label?: string): string {
  switch (label) {
    case 'CRITICAL':
      return '#DC2626';
    case 'HIGH':
      return '#EA580C';
    case 'MEDIUM':
      return '#CA8A04';
    case 'LOW':
      return '#2563EB';
    default:
      return '#1D4ED8';
  }
}

export const MapView: React.FC<MapViewProps> = ({
  center = DEFAULT_CENTER,
  zoom = 13,
  height = '340px',
  markers = [],
  showHeatmap = false,
  onToggleHeatmap,
  draggablePin,
  onPinChange,
  onMarkerClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const heatRef = useRef<L.Layer | null>(null);
  const pinRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { center, zoom, scrollWheelZoom: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      heatRef.current = null;
      pinRef.current = null;
    };
  }, []);

  // Sync markers & heatmap
  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (heatRef.current) {
      map.removeLayer(heatRef.current);
      heatRef.current = null;
    }

    markers.forEach((m) => {
      const color = severityColor(m.severityLabel);
      const count = m.reportCount ?? 1;
      const radius = Math.min(20, 8 + Math.log2(Math.max(1, count)) * 4);
      const circle = L.circleMarker([m.lat, m.lng], {
        radius,
        color: '#FFFFFF',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.88,
      });
      circle.bindTooltip(
        `<div style="font-size:12px"><strong>${m.ticketNo || ''}</strong> ${m.title}<br/>Reports: ${count}${m.isSuspectedLeak ? ' · Suspected Leak' : ''}</div>`,
      );
      if (onMarkerClick) {
        circle.on('click', () => onMarkerClick(m.id));
      }
      circle.addTo(group);
    });

    if (showHeatmap && markers.length > 0 && typeof (L as unknown as { heatLayer?: unknown }).heatLayer === 'function') {
      const points = markers.map((m) => [
        m.lat,
        m.lng,
        m.severityLabel === 'CRITICAL' ? 1.0 : m.severityLabel === 'HIGH' ? 0.75 : 0.45,
      ]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      heatRef.current = (L as any).heatLayer(points, { radius: 28, blur: 18, maxZoom: 17 }).addTo(map);
    }
  }, [markers, showHeatmap, onMarkerClick]);

  // Sync draggable pin for citizen reporting
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !draggablePin) return;

    if (!pinRef.current) {
      const icon = L.divIcon({
        className: 'civicpulse-pin',
        html: '<div style="width:24px;height:24px;border-radius:50%;background:#1D4ED8;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);"></div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      const marker = L.marker(draggablePin, { draggable: true, icon }).addTo(map);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onPinChange?.(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      });
      map.on('click', (e: L.LeafletMouseEvent) => {
        marker.setLatLng(e.latlng);
        onPinChange?.(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
      });
      pinRef.current = marker;
    } else {
      pinRef.current.setLatLng(draggablePin);
    }
    map.setView(draggablePin, Math.max(map.getZoom(), 14));
  }, [draggablePin, onPinChange]);

  return (
    <div className="relative overflow-hidden rounded-card border border-slate-200 dark:border-slate-700 bg-slate-100">
      <div ref={containerRef} style={{ height, minHeight: '320px', width: '100%' }} />
      {onToggleHeatmap && (
        <button
          type="button"
          onClick={onToggleHeatmap}
          className={`absolute right-3 top-3 z-[400] rounded-lg px-3 py-1.5 text-xs font-semibold shadow ${
            showHeatmap ? 'bg-primary text-white' : 'bg-white text-slate-800 border border-slate-300'
          }`}
        >
          {showHeatmap ? 'Heatmap ON' : 'Heatmap OFF'}
        </button>
      )}
    </div>
  );
};
