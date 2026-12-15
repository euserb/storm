import {Injectable} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {Torrent} from './api.service';
import {OptionalState, REFRESH_INTERVAL_OPTIONS, SORT_OPTIONS, STATE_FILTER_OPTIONS} from './view-options';
import {PlatformService} from './platform.service';

export interface AddDefaults {
  /** Empty means Deluge's default folder */
  downloadLocation: string;
  addPaused: boolean;
}

export interface Settings {
  stateFilter: OptionalState;
  sortField: keyof Torrent | null;
  sortReverse: boolean;
  addDefaults: AddDefaults;
  /** Milliseconds between list refreshes */
  refreshInterval: number;
  badgeEnabled: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  stateFilter: null,
  sortField: null,
  sortReverse: false,
  addDefaults: {downloadLocation: '', addPaused: false},
  refreshInterval: 2000,
  badgeEnabled: true,
};

const STORAGE_PREFIX = 'storm-settings:v1:';

function oneOf<T>(value: unknown, allowed: T[], fallback: T): T {
  return allowed.indexOf(value as T) >= 0 ? value as T : fallback;
}

/**
 * Turns any input into valid settings. Every field that is missing or not one of the
 * offered values gets its default, so corrupted storage never breaks the app.
 */
export function normaliseSettings(input: any): Settings {
  const s = input && typeof input === 'object' ? input : {};
  const add = s.addDefaults && typeof s.addDefaults === 'object' ? s.addDefaults : {};
  return {
    stateFilter: oneOf<OptionalState>(s.stateFilter, STATE_FILTER_OPTIONS.map(o => o.value), DEFAULT_SETTINGS.stateFilter),
    sortField: oneOf<keyof Torrent | null>(s.sortField, [null, ...SORT_OPTIONS.map(o => o.value)], DEFAULT_SETTINGS.sortField),
    sortReverse: typeof s.sortReverse === 'boolean' ? s.sortReverse : DEFAULT_SETTINGS.sortReverse,
    addDefaults: {
      downloadLocation: typeof add.downloadLocation === 'string' ? add.downloadLocation.trim() : '',
      addPaused: typeof add.addPaused === 'boolean' ? add.addPaused : false,
    },
    refreshInterval: oneOf<number>(s.refreshInterval, REFRESH_INTERVAL_OPTIONS.map(o => o.value), DEFAULT_SETTINGS.refreshInterval),
    badgeEnabled: typeof s.badgeEnabled === 'boolean' ? s.badgeEnabled : DEFAULT_SETTINGS.badgeEnabled,
  };
}

export function parseSettings(raw: string | null): Settings {
  if (!raw) {
    return normaliseSettings(null);
  }
  try {
    return normaliseSettings(JSON.parse(raw));
  } catch {
    return normaliseSettings(null);
  }
}

/** Serialises with a fixed key order, so writing the same settings twice stores the same text. */
export function serializeSettings(s: Settings): string {
  const n = normaliseSettings(s);
  return JSON.stringify({
    stateFilter: n.stateFilter,
    sortField: n.sortField,
    sortReverse: n.sortReverse,
    addDefaults: {downloadLocation: n.addDefaults.downloadLocation, addPaused: n.addDefaults.addPaused},
    refreshInterval: n.refreshInterval,
    badgeEnabled: n.badgeEnabled,
  });
}

/**
 * Settings saved on this device, separately for each Storm base path.
 * Falls back to memory when localStorage is unavailable.
 */
@Injectable({
  providedIn: 'root',
})
export class PreferencesService {
  readonly settings$: BehaviorSubject<Settings>;
  private readonly key: string;

  constructor(platform: PlatformService) {
    this.key = STORAGE_PREFIX + platform.basePath;

    let raw: string | null = null;
    try {
      raw = localStorage.getItem(this.key);
    } catch {
      // storage unavailable: defaults, kept in memory
    }
    this.settings$ = new BehaviorSubject<Settings>(parseSettings(raw));
    this.notifyServiceWorker(this.value);
  }

  get value(): Settings {
    return this.settings$.value;
  }

  update(patch: Partial<Settings>): void {
    const next = normaliseSettings({...this.value, ...patch});
    const badgeChanged = next.badgeEnabled !== this.value.badgeEnabled;

    try {
      localStorage.setItem(this.key, serializeSettings(next));
    } catch {
      // write failed: keep the value for this session
    }
    this.settings$.next(next);

    if (badgeChanged) {
      this.notifyServiceWorker(next);
    }
  }

  /** Service workers cannot read localStorage, so the badge setting is sent to the worker. */
  notifyServiceWorker(settings: Settings = this.value): void {
    try {
      if (!('serviceWorker' in navigator)) {
        return;
      }
      navigator.serviceWorker.ready
        .then(reg => reg.active && reg.active.postMessage({type: 'settings', badge: settings.badgeEnabled}))
        .catch(() => null);
    } catch {
      // no service worker support
    }
  }
}
