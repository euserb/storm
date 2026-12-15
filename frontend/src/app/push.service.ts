import {Injectable} from '@angular/core';
import {ApiException, ApiService, PushStatus} from './api.service';
import {PlatformService} from './platform.service';

/** Why notifications cannot be used on this device, or null when they can. */
export type PushUnavailableReason = 'https' | 'install' | 'unsupported' | 'server' | null;

export interface DevicePushState {
  reason: PushUnavailableReason;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  notifyOnStart: boolean;
}

export class PushPermissionDenied extends Error {
  constructor() {
    super('Notifications are not allowed for Storm');
  }
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - base64.length % 4) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

function toPromise<T>(o: { toPromise(): Promise<T> }): Promise<T> {
  return o.toPromise();
}

/**
 * Registers the service worker and manages this device's push subscription.
 */
@Injectable({
  providedIn: 'root',
})
export class PushService {
  /** Error message when registering the service worker failed */
  registrationError: string | null = null;
  registered = false;

  constructor(private api: ApiService, private platform: PlatformService) {
  }

  /** Registers the service worker in secure contexts. Never throws. */
  register(): void {
    if (!this.platform.secure || !('serviceWorker' in navigator)) {
      return;
    }
    try {
      // Relative to the base href, so the worker's scope is the Storm base path
      navigator.serviceWorker.register('sw.js').then(
        () => this.registered = true,
        err => this.registrationError = String(err && err.message || err),
      );
    } catch (err) {
      this.registrationError = String(err);
    }
  }

  private async registration(): Promise<ServiceWorkerRegistration> {
    return navigator.serviceWorker.ready;
  }

  private async currentSubscription(): Promise<PushSubscription | null> {
    const reg = await this.registration();
    return reg.pushManager.getSubscription();
  }

  /** Reason push cannot be used, based on the device alone */
  get deviceReason(): PushUnavailableReason {
    if (!this.platform.secure) {
      return 'https';
    }
    if (this.platform.appleMobile && !this.platform.standalone) {
      return 'install';
    }
    if (!this.platform.pushSupported) {
      return 'unsupported';
    }
    return null;
  }

  async state(): Promise<DevicePushState> {
    const state: DevicePushState = {
      reason: this.deviceReason,
      permission: 'Notification' in window ? Notification.permission : 'unsupported',
      subscribed: false,
      notifyOnStart: false,
    };
    if (state.reason) {
      return state;
    }

    let sub: PushSubscription | null = null;
    try {
      sub = await this.currentSubscription();
    } catch {
      sub = null;
    }

    const status: PushStatus = await toPromise(this.api.pushStatus(sub ? sub.endpoint : undefined));
    if (!status.Available) {
      state.reason = 'server';
      return state;
    }
    state.subscribed = !!sub && status.Subscribed && state.permission === 'granted';
    state.notifyOnStart = state.subscribed && status.NotifyOnStart;
    return state;
  }

  /**
   * Asks for permission and subscribes this device. Must be called directly from a user tap,
   * because iOS only shows the permission prompt in response to one.
   */
  async enable(notifyOnStart: boolean): Promise<void> {
    // Request permission before any other await, so it still counts as part of the tap
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new PushPermissionDenied();
    }

    const status = await toPromise(this.api.pushStatus());
    if (!status.Available) {
      throw new ApiException(501, 'Push notifications are not configured on this server.');
    }

    const reg = await this.registration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(status.PublicKey),
      });
    }

    const json = sub.toJSON();
    try {
      await toPromise(this.api.pushSubscribe({
        Endpoint: json.endpoint || sub.endpoint,
        Keys: {P256dh: json.keys?.p256dh || '', Auth: json.keys?.auth || ''},
        NotifyOnStart: notifyOnStart,
      }));
    } catch (err) {
      await sub.unsubscribe().catch(() => null);
      throw err;
    }
  }

  async disable(): Promise<void> {
    const sub = await this.currentSubscription();
    if (!sub) {
      return;
    }
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => null);
    await toPromise(this.api.pushUnsubscribe(endpoint));
  }

  async setNotifyOnStart(on: boolean): Promise<void> {
    const sub = await this.currentSubscription();
    if (!sub) {
      throw new ApiException(400, 'This device has no push subscription.');
    }
    await toPromise(this.api.pushSetNotifyOnStart(sub.endpoint, on));
  }

  async test(): Promise<void> {
    const sub = await this.currentSubscription();
    if (!sub) {
      throw new ApiException(400, 'This device has no push subscription.');
    }
    await toPromise(this.api.pushTest(sub.endpoint));
  }

  /** Deletes cached app files so the next load fetches everything from the server. */
  async clearCaches(): Promise<void> {
    if (!('caches' in window)) {
      return;
    }
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('storm-shell')).map(k => caches.delete(k)));
  }
}
