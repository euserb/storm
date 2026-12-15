import {Injectable} from '@angular/core';
import {Torrent} from './api.service';
import {PreferencesService} from './preferences.service';
import {PlatformService} from './platform.service';

/** The app icon badge value: the number of downloading torrents. */
export function badgeCount(torrents: Pick<Torrent, 'State'>[]): number {
  return (torrents || []).filter(t => t.State === 'Downloading').length;
}

/**
 * Sets the home-screen app icon badge to the number of downloading torrents.
 * Does nothing when the Badging API is missing, notifications are not allowed, or the badge is turned off.
 */
@Injectable({
  providedIn: 'root',
})
export class BadgeService {
  constructor(private prefs: PreferencesService, private platform: PlatformService) {
  }

  private get allowed(): boolean {
    try {
      return this.platform.badgeSupported &&
        'Notification' in window && Notification.permission === 'granted';
    } catch {
      return false;
    }
  }

  update(torrents: Pick<Torrent, 'State'>[]): void {
    if (!this.prefs.value.badgeEnabled || !this.allowed) {
      return;
    }
    const n = badgeCount(torrents);
    const nav = navigator as any;
    try {
      const result = n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge();
      if (result && typeof result.catch === 'function') {
        result.catch(() => null);
      }
    } catch {
      // ignore: badge is best effort
    }
  }

  clear(): void {
    if (!this.platform.badgeSupported) {
      return;
    }
    try {
      const result = (navigator as any).clearAppBadge();
      if (result && typeof result.catch === 'function') {
        result.catch(() => null);
      }
    } catch {
      // ignore
    }
  }
}
