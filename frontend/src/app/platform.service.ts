import {Injectable} from '@angular/core';

/**
 * Builds the address the Add to Storm shortcut opens with `?magnet=`:
 * the origin followed by the base path, without a trailing slash.
 */
export function composeStormAddress(origin: string, basePath: string): string {
  let path = basePath || '/';
  if (!path.startsWith('/')) {
    path = '/' + path;
  }
  path = path.replace(/\/+$/, '');
  return origin.replace(/\/+$/, '') + path;
}

/**
 * Facts about the device and how Storm was opened. Evaluated once at startup;
 * switching display mode during a session is not supported.
 */
@Injectable({
  providedIn: 'root',
})
export class PlatformService {
  /** Running as an installed home-screen app */
  readonly standalone: boolean;
  /** Served over HTTPS (or localhost), as needed by service workers and push */
  readonly secure: boolean;
  /** iPhone or iPad, including iPads that report themselves as a Mac */
  readonly appleMobile: boolean;
  readonly pushSupported: boolean;
  readonly badgeSupported: boolean;
  /** Base path of Storm, always ending with "/" */
  readonly basePath: string;

  constructor() {
    const nav = navigator as any;

    let standalone = nav.standalone === true;
    try {
      standalone = standalone || window.matchMedia('(display-mode: standalone)').matches;
    } catch {
      // matchMedia missing: not standalone
    }
    this.standalone = standalone;

    this.secure = window.isSecureContext === true;

    const ua = navigator.userAgent || '';
    this.appleMobile = /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);

    this.pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    this.badgeSupported = 'setAppBadge' in navigator;

    let basePath = '/';
    try {
      basePath = new URL(document.baseURI).pathname || '/';
    } catch {
      // keep "/"
    }
    this.basePath = basePath.endsWith('/') ? basePath : basePath + '/';
  }

  /** Marks the document so styles can target the home-screen app */
  applyRootClass(): void {
    if (this.standalone) {
      document.documentElement.classList.add('standalone');
    }
  }

  stormAddress(): string {
    return composeStormAddress(window.location.origin, this.basePath);
  }
}
