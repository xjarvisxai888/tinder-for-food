// Foreground-only location. Handles the full permission matrix:
// undetermined -> request; denied -> manual-city fallback (Passport mode also
// reuses `override`); reduced accuracy (iOS "approximate") is fine for a
// 5-mile restaurant radius.

import * as Location from 'expo-location';
import { create } from 'zustand';

export interface Coords {
  latitude: number;
  longitude: number;
}

interface LocationState {
  coords: Coords | null;
  override: Coords | null; // Passport / travel mode destination
  permission: 'unknown' | 'granted' | 'denied';
  loading: boolean;
  error: string | null;
  effectiveCoords: () => Coords | null;
  requestAndFetch: () => Promise<Coords | null>;
  setOverride: (coords: Coords | null) => void;
}

export const useLocationStore = create<LocationState>((set, get) => ({
  coords: null,
  override: null,
  permission: 'unknown',
  loading: false,
  error: null,

  effectiveCoords: () => get().override ?? get().coords,

  requestAndFetch: async () => {
    set({ loading: true, error: null });
    try {
      let { status, canAskAgain } = await Location.getForegroundPermissionsAsync();

      if (status !== Location.PermissionStatus.GRANTED && canAskAgain) {
        const req = await Location.requestForegroundPermissionsAsync();
        status = req.status;
      }

      if (status !== Location.PermissionStatus.GRANTED) {
        set({ permission: 'denied', loading: false });
        return null;
      }

      // Record the grant before fetching: if the position lookup below throws
      // (location services off), the UI must not stay stuck on "unknown".
      set({ permission: 'granted' });

      // Balanced accuracy: fast fix, plenty for restaurant discovery, and
      // works under iOS reduced-accuracy mode without extra prompts.
      const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
      const position =
        last ??
        (await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }));

      const coords: Coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      set({ coords, permission: 'granted', loading: false });
      return coords;
    } catch (e) {
      set({
        loading: false,
        error: e instanceof Error ? e.message : 'Could not get location',
      });
      return null;
    }
  },

  setOverride: (coords) => set({ override: coords }),
}));
