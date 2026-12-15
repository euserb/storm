import {Component, Inject, Injectable, OnInit} from '@angular/core';
import {DialogService, DynamicDialogRef} from 'primeng/dynamicdialog';
import {Message} from 'primeng/api';
import {ApiException, ApiService} from '../../api.service';
import {Environment, ENVIRONMENT} from '../../environment';
import {PlatformService} from '../../platform.service';
import {PreferencesService, Settings} from '../../preferences.service';
import {LocationSuggestionsService} from '../../location-suggestions.service';
import {BadgeService} from '../../badge.service';
import {PushPermissionDenied, PushService, PushUnavailableReason} from '../../push.service';
import {REFRESH_INTERVAL_OPTIONS} from '../../view-options';

function errorText(err: any): string {
  if (err instanceof ApiException) {
    return err.error || `Request failed (HTTP ${err.status})`;
  }
  return String(err && err.message || err);
}

@Component({
  selector: 't-settings-dialog',
  templateUrl: './settings-dialog.component.html',
  styleUrls: ['./settings-dialog.component.scss']
})
export class SettingsDialogComponent implements OnInit {
  refreshOptions = REFRESH_INTERVAL_OPTIONS;
  settings: Settings;

  // Notifications
  pushLoading = true;
  pushReason: PushUnavailableReason = null;
  permission: string = 'default';
  subscribed = false;
  notifyOnStart = false;
  pushBusy = false;
  pushMessages: Message[] = [];

  // Shortcut
  shortcutLink: string;
  stormAddress: string;
  copied = false;
  copyFailed = false;

  // Maintenance
  confirming: 'folders' | 'key' | null = null;
  maintenanceMessages: Message[] = [];

  constructor(public ref: DynamicDialogRef,
              public platform: PlatformService,
              private prefs: PreferencesService,
              private locations: LocationSuggestionsService,
              private badge: BadgeService,
              public push: PushService,
              private api: ApiService,
              @Inject(ENVIRONMENT) public environment: Environment) {
    this.settings = prefs.value;
    this.stormAddress = platform.stormAddress();
    const link = environment.shortcutLink || '';
    this.shortcutLink = link.startsWith('https://') ? link : '';
  }

  ngOnInit(): void {
    this.loadPushState();
  }

  get version(): string {
    const v = this.environment.version || '';
    return v && !v.startsWith('{{') ? v : 'dev';
  }

  get showShortcut(): boolean {
    return this.platform.appleMobile && !!this.shortcutLink;
  }

  get badgeAvailable(): boolean {
    return this.platform.badgeSupported;
  }

  // Display

  onRefreshInterval(value: number): void {
    this.prefs.update({refreshInterval: value});
    this.settings = this.prefs.value;
  }

  onBadgeToggle(on: boolean): void {
    this.prefs.update({badgeEnabled: on});
    this.settings = this.prefs.value;
    if (!on) {
      this.badge.clear();
    }
  }

  // Add torrent

  onDefaultFolder(value: string): void {
    this.prefs.update({addDefaults: {...this.prefs.value.addDefaults, downloadLocation: value || ''}});
    this.settings = this.prefs.value;
  }

  onDefaultPaused(on: boolean): void {
    this.prefs.update({addDefaults: {...this.prefs.value.addDefaults, addPaused: on}});
    this.settings = this.prefs.value;
  }

  // Notifications

  private async loadPushState(): Promise<void> {
    this.pushLoading = true;
    try {
      const state = await this.push.state();
      this.pushReason = state.reason;
      this.permission = state.permission;
      this.subscribed = state.subscribed;
      this.notifyOnStart = state.notifyOnStart;
    } catch (err) {
      this.pushMessages = [{severity: 'error', summary: 'Error', detail: errorText(err)}];
    } finally {
      this.pushLoading = false;
    }
  }

  /** Called from the switch's tap, so iOS shows the permission prompt */
  onNotificationsToggle(on: boolean): void {
    this.pushMessages = [];
    this.pushBusy = true;

    const action = on ? this.push.enable(this.notifyOnStart) : this.push.disable();
    action.then(
      () => {
        this.subscribed = on;
        if (on) {
          this.permission = 'granted';
        } else {
          this.notifyOnStart = false;
        }
      },
      err => {
        if (err instanceof PushPermissionDenied) {
          this.permission = 'denied';
          this.subscribed = false;
          this.pushMessages = [{
            severity: 'warn',
            summary: 'Notifications are not allowed',
            detail: 'Allow them in the iOS Settings app under Notifications → Storm, then try again.',
          }];
          return;
        }
        this.pushMessages = [{severity: 'error', summary: 'Error', detail: errorText(err)}];
        // Show the real state of this device again
        this.push.state().then(state => {
          this.subscribed = state.subscribed;
          this.notifyOnStart = state.notifyOnStart;
          this.permission = state.permission;
        }, () => this.subscribed = false);
      },
    ).finally(() => this.pushBusy = false);
  }

  onNotifyOnStartToggle(on: boolean): void {
    const previous = !on;
    this.pushMessages = [];
    this.pushBusy = true;
    this.push.setNotifyOnStart(on).then(
      () => this.notifyOnStart = on,
      err => {
        this.notifyOnStart = previous;
        this.pushMessages = [{severity: 'error', summary: 'Error', detail: errorText(err)}];
      },
    ).finally(() => this.pushBusy = false);
  }

  onTest(): void {
    this.pushMessages = [];
    this.pushBusy = true;
    this.push.test().then(
      () => this.pushMessages = [{severity: 'success', summary: 'Sent', detail: 'A test notification is on its way.'}],
      err => this.pushMessages = [{severity: 'error', summary: 'Error', detail: errorText(err)}],
    ).finally(() => this.pushBusy = false);
  }

  // Shortcut

  onInstallShortcut(): void {
    window.location.href = this.shortcutLink;
  }

  onCopyAddress(input: HTMLInputElement): void {
    this.copied = false;
    const fallback = () => {
      this.copyFailed = true;
      input.focus();
      input.select();
    };
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        fallback();
        return;
      }
      navigator.clipboard.writeText(this.stormAddress).then(
        () => {
          this.copied = true;
          this.copyFailed = false;
        },
        fallback,
      );
    } catch {
      fallback();
    }
  }

  // Maintenance

  onClearFolders(): void {
    if (this.confirming !== 'folders') {
      this.confirming = 'folders';
      return;
    }
    this.confirming = null;
    this.locations.clearRecent();
    this.maintenanceMessages = [{severity: 'success', summary: 'Done', detail: 'Recent folders cleared.'}];
  }

  onForgetKey(): void {
    if (this.confirming !== 'key') {
      this.confirming = 'key';
      return;
    }
    this.confirming = null;
    this.api.logout().subscribe(
      () => window.location.reload(),
      err => this.maintenanceMessages = [{severity: 'error', summary: 'Error', detail: errorText(err)}],
    );
  }

  onReload(): void {
    this.push.clearCaches().catch(() => null).finally(() => window.location.reload());
  }
}

@Injectable({
  providedIn: 'root',
})
export class SettingsDialogService {
  constructor(private dialogService: DialogService) {
  }

  public open(): void {
    this.dialogService.open(SettingsDialogComponent, {
      header: 'Settings',
      showHeader: true,
      closable: true,
      closeOnEscape: true,
      dismissableMask: true,
      styleClass: 't-dialog-responsive t-dialog-fullscreen-mobile',
    });
  }
}
