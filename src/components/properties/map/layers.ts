import type { Map as GLMap, GeoJSONSource } from 'mapbox-gl';
import { money, type Listing, type Point } from './data';

function badge(map: GLMap, name: string, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 68;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.strokeStyle = 'white';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(3, 3, 234, 62, 31);
  ctx.fill();
  ctx.stroke();
  map.addImage(name, ctx.getImageData(0, 0, 240, 68), {
    pixelRatio: 2,
    stretchX: [[35, 205]],
    content: [24, 12, 216, 56],
  });
}
export function label(rows: Listing[]) {
  return rows.length > 1 ? rows.length + ' units' : money(rows[0], true);
}
export function setup(map: GLMap) {
  if (map.getSource('inventory')) return;
  badge(map, 'price', '#005163');
  map.addSource('inventory', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    cluster: true,
    maxzoom: 21,
    clusterRadius: 62,
    clusterMaxZoom: 19,
    clusterProperties: { total: ['+', ['get', 'size']] },
  });
  map.addLayer({
    id: 'clusters',
    type: 'circle',
    source: 'inventory',
    filter: ['has', 'point_count'],
    paint: {
      'circle-radius': 21,
      'circle-color': '#091a2b',
      'circle-stroke-width': 3,
      'circle-stroke-color': '#ffffff',
    },
  });
  map.addLayer({
    id: 'counts',
    type: 'symbol',
    source: 'inventory',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['to-string', ['get', 'total']],
      'text-size': 13,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': '#fff' },
  });
  map.addLayer({
    id: 'prices',
    type: 'symbol',
    source: 'inventory',
    filter: ['!', ['has', 'point_count']],
    layout: {
      'icon-image': 'price',
      'icon-text-fit': 'both',
      'text-field': ['get', 'label'],
      'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
      'text-size': 12,
      'text-max-width': 30,
      'text-allow-overlap': true,
      'icon-allow-overlap': true,
    },
    paint: { 'text-color': 'white' },
  });
  map.addSource('selection', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'region',
    source: 'selection',
    type: 'fill',
    filter: ['==', '$type', 'Polygon'],
    paint: { 'fill-color': '#005163', 'fill-opacity': 0.13 },
  });
  map.addLayer({
    id: 'edge',
    source: 'selection',
    type: 'line',
    paint: { 'line-width': 3, 'line-color': '#3b4876' },
  });
  map.addLayer({
    id: 'vertices',
    source: 'selection',
    type: 'circle',
    filter: ['==', '$type', 'Point'],
    paint: {
      'circle-color': '#005163',
      'circle-radius': 5,
      'circle-stroke-color': 'white',
      'circle-stroke-width': 2,
    },
  });
}
export function plot(map: GLMap, groups: Map<string, Listing[]>) {
  map.getSource<GeoJSONSource>('inventory')?.setData({
    type: 'FeatureCollection',
    features: Array.from(groups, ([key, rows]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [rows[0].lng, rows[0].lat] },
      properties: { key, label: label(rows), size: rows.length },
    })),
  });
}
export function draw(map: GLMap, points: Point[]) {
  const line = points.length > 2 ? [...points, points[0]] : points;
  map.getSource<GeoJSONSource>('selection')?.setData({
    type: 'FeatureCollection',
    features: [
      ...points.map((coordinates) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates },
        properties: {},
      })),
      ...(points.length > 1
        ? [
            {
              type: 'Feature' as const,
              geometry:
                points.length > 2
                  ? { type: 'Polygon' as const, coordinates: [line] }
                  : { type: 'LineString' as const, coordinates: line },
              properties: {},
            },
          ]
        : []),
    ],
  });
}
