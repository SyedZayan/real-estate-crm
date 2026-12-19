import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { useEffect, useRef, useState } from 'react';
import { token } from './data';
export const streets = 'mapbox://styles/mapbox/streets-v12';
export const satellite = 'mapbox://styles/mapbox/satellite-streets-v12';
export function useMap() {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<mapboxgl.Map>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const el = container.current;
    if (!el || !token?.startsWith('pk.')) return;
    let instance: mapboxgl.Map;
    try {
      instance = new mapboxgl.Map({
        container: el,
        accessToken: token,
        style: streets,
        zoom: 1,
        projection: 'mercator',
        attributionControl: true,
      });
    } catch {
      queueMicrotask(() => setError('Map unavailable. Check WebGL support.'));
      return;
    }
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(el);
    instance.addControl(new mapboxgl.NavigationControl({ showCompass: false }));
    instance.addControl(new mapboxgl.FullscreenControl({ container: el.parentElement! }));
    const timeout = setTimeout(() => setError('Map is taking too long to load.'), 25000);
    instance.on('load', () => {
      clearTimeout(timeout);
      setError('');
      setMap(instance);
    });
    // The style is temporarily incomplete during swaps. A cancelled tile
    // request must not leave a successfully loaded replacement hidden.
    instance.on('style.load', () => setError(''));
    instance.on('error', (e) => {
      if ([401, 403].includes(Reflect.get(e.error, 'status')) || !instance.getStyle())
        setError('Map unavailable. Check Mapbox access and your connection.');
    });
    return () => {
      clearTimeout(timeout);
      observer.disconnect();
      instance.remove();
    };
  }, [attempt]);
  const problem = !token?.startsWith('pk.')
    ? 'Set NEXT_PUBLIC_MAPBOX_TOKEN to a restricted public Mapbox token to enable the map.'
    : error;
  return {
    map,
    container,
    problem,
    reload: () => {
      setError('');
      setMap(undefined);
      retry((x) => x + 1);
    },
  };
}
