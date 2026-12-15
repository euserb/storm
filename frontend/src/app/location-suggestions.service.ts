import {Injectable} from '@angular/core';

const RECENT_STORAGE_KEY = 'storm-recent-locations';
const MAX_RECENT = 10;

/**
 * Removes surrounding whitespace and trailing slashes so `/downloads/Movies/` and `/downloads/Movies` are the same.
 */
export function normaliseLocation(path: string): string {
  let p = (path || '').trim();
  while (p.length > 1 && p.endsWith('/')) {
    p = p.substring(0, p.length - 1);
  }
  return p;
}

interface HasLocation {
  Hash: string;
  DownloadLocation: string;
}

/**
 * Suggests download folders based on where existing torrents are stored
 * and on folders the user entered recently on this device.
 */
@Injectable({
  providedIn: 'root',
})
export class LocationSuggestionsService {
  /** Torrent hash to its download folder. Merged across refreshes so a state filter doesn't hide folders. */
  private torrentLocations = new Map<string, string>();
  private recent: string[] = this.loadRecent();

  /**
   * Updates the known folders from a list of torrents.
   */
  public updateFromTorrents(torrents: HasLocation[]): void {
    for (const t of torrents || []) {
      const location = normaliseLocation(t.DownloadLocation);
      if (location) {
        this.torrentLocations.set(t.Hash, location);
      }
    }
  }

  /**
   * Remembers a folder the user entered, so it is suggested even before a torrent uses it.
   */
  public remember(path: string): void {
    const location = normaliseLocation(path);
    if (!location) {
      return;
    }

    this.recent = [location, ...this.recent.filter(p => p !== location)].slice(0, MAX_RECENT);
    try {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(this.recent));
    } catch {
      // Storage may be unavailable (private browsing); suggestions then last for this session only
    }
  }

  /**
   * Forgets the recently entered folders on this device. Folders used by torrents are still suggested.
   */
  public clearRecent(): void {
    this.recent = [];
    try {
      localStorage.removeItem(RECENT_STORAGE_KEY);
    } catch {
      // nothing stored
    }
  }

  /**
   * Returns the folders matching a query.
   * Folders used by the most torrents come first, then recently entered folders.
   * Folders whose last part starts with the query are listed before other matches.
   * @param query
   * Text typed so far, matched anywhere in the path ignoring case. Empty returns every folder.
   * @param exclude
   * A folder to leave out, for example the current location of the torrent being moved.
   */
  public suggest(query: string, exclude?: string): string[] {
    const counts = new Map<string, number>();
    this.torrentLocations.forEach(location => counts.set(location, (counts.get(location) || 0) + 1));

    const byUsage = Array.from(counts.keys()).sort((a, b) => (counts.get(b) - counts.get(a)) || a.localeCompare(b));
    const recentOnly = this.recent.filter(p => !counts.has(p));
    const excluded = normaliseLocation(exclude);

    const all = [...byUsage, ...recentOnly].filter(p => p !== excluded);

    const q = normaliseLocation(query).toLowerCase();
    if (!q) {
      return all;
    }

    const matches = all.filter(p => p.toLowerCase().includes(q));
    const nameStartsWith = (p: string) => lastSegment(p).toLowerCase().startsWith(q);

    return [
      ...matches.filter(nameStartsWith),
      ...matches.filter(p => !nameStartsWith(p)),
    ];
  }

  private loadRecent(): string[] {
    try {
      const parsed = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter(p => typeof p === 'string').map(normaliseLocation).filter(p => !!p) : [];
    } catch {
      return [];
    }
  }
}

/** The last folder name of a path, `Movies` for `/downloads/Movies` */
export function lastSegment(path: string): string {
  const p = normaliseLocation(path);
  const slash = p.lastIndexOf('/');
  return slash >= 0 && slash < p.length - 1 ? p.substring(slash + 1) : p;
}

/** The parent folder of a path, `/downloads` for `/downloads/Movies` */
export function parentFolder(path: string): string {
  const p = normaliseLocation(path);
  const slash = p.lastIndexOf('/');
  if (slash < 0) {
    return '';
  }
  return slash === 0 ? '/' : p.substring(0, slash);
}
