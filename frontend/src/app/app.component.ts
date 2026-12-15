import {AfterViewInit, Component} from '@angular/core';
import {BehaviorSubject, combineLatest, EMPTY, merge, Observable, of, Subject, timer} from 'rxjs';
import {catchError, distinctUntilChanged, filter, finalize, map, mergeMap, switchMap} from 'rxjs/operators';
import {ApiService, DiskSpace, Hash, SessionStatus, Torrent, ViewTorrent} from './api.service';
import {SelectItem} from 'primeng/api';
import {PreferencesService} from './preferences.service';
import {PlatformService} from './platform.service';
import {BadgeService} from './badge.service';
import {PushService} from './push.service';
import {SettingsDialogService} from './components/settings-dialog/settings-dialog.component';
import {OptionalState, SORT_OPTIONS, STATE_FILTER_OPTIONS} from './view-options';
import {FocusService} from './focus.service';
import {DialogService} from 'primeng/dynamicdialog';
import {PluginEnableComponent} from './components/plugin-enable/plugin-enable.component';
import {LocationSuggestionsService} from './location-suggestions.service';
import {AddTorrentMagnetInputComponent} from './components/add-torrent-menu/add-torrent-magnet-input/add-torrent-magnet-input.component';

/**
 * Reads a magnet link from a `?magnet=` page address, as opened by the iOS "Add to Storm" shortcut.
 * Everything after `magnet=` is used, so the link works whether or not it was URL encoded.
 * Returns null when the address has no magnet link.
 */
export function magnetFromLocation(search: string): string | null {
  const prefix = '?magnet=';
  if (!search || !search.startsWith(prefix)) {
    return null;
  }

  let value = search.substring(prefix.length).trim();
  // A plain magnet link starts with "magnet:?". Anything else was URL encoded, either fully (magnet%3A%3F...)
  // or partly: the iOS Shortcuts "URL Encode" action keeps the colon, giving magnet:%3Fxt%3D...
  if (!value.startsWith('magnet:?')) {
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  return value.startsWith('magnet:') ? value : null;
}

@Component({
  selector: 't-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
})
export class AppComponent implements AfterViewInit {
  sortByField: keyof Torrent = null;
  sortReverse = false;

  sortOptions: SelectItem<keyof Torrent>[] = SORT_OPTIONS;
  filterStatesOptions: SelectItem<OptionalState>[] = STATE_FILTER_OPTIONS;

  searchText: string;

  // All torrent hashes within the current view
  hashesInView: string[];
  // Current view is empty
  empty = false;
  stateInView: OptionalState;
  sessionStatus: SessionStatus = {
    HasIncomingConnections: false,
    UploadRate: 0,
    DownloadRate: 0,
    PayloadUploadRate: 0,
    PayloadDownloadRate: 0,
    TotalDownload: 0,
    TotalUpload: 0,
    NumPeers: 0,
    DhtNodes: 0,
  };
  diskSpace: DiskSpace;

  torrents: ViewTorrent[];

  connected = true;
  lastEtag: string;

  get$: BehaviorSubject<OptionalState>;

  /** Emits to refresh the list now, for example after pull-to-refresh */
  private refreshNow$ = new Subject<void>();
  /** True while a pull-to-refresh request is running */
  pullRefreshing = false;

  constructor(private api: ApiService, private focus: FocusService, private dialogService: DialogService,
              private locations: LocationSuggestionsService,
              private prefs: PreferencesService,
              public platform: PlatformService,
              private badge: BadgeService,
              private push: PushService,
              private settingsDialog: SettingsDialogService) {
    platform.applyRootClass();
    push.register();

    // Saved view preferences apply before the first list is loaded
    const saved = prefs.value;
    this.sortByField = saved.sortField;
    this.sortReverse = saved.sortReverse;
    this.get$ = new BehaviorSubject<OptionalState>(saved.stateFilter);

    this.refreshInterval();
  }

  get stateFilter(): OptionalState {
    return this.get$.value;
  }

  onSortField(field: keyof Torrent): void {
    this.sortByField = field;
    this.prefs.update({sortField: field});
  }

  onSortReverse(): void {
    this.sortReverse = !this.sortReverse;
    this.prefs.update({sortReverse: this.sortReverse});
  }

  onStateFilter(state: OptionalState): void {
    this.prefs.update({stateFilter: state});
    this.get$.next(state);
  }

  onOpenSettings(): void {
    this.settingsDialog.open();
  }

  onPullRefresh(): void {
    this.pullRefreshing = true;
    this.refreshNow$.next();
  }


  /**
   * Opens the PluginEnable dialog component
   * @private
   */
  private enableLabelPlugin(): Observable<void> {
    const ref = this.dialogService.open(PluginEnableComponent, {
      header: 'Enable Plugin',
      showHeader: false,
      closable: false,
      closeOnEscape: false,
      dismissableMask: false,
      styleClass: 't-dialog-responsive',
      data: {
        name: 'Label'
      }
    });

    return ref.onClose;
  }

  /**
   * Updates the list of torrents at the interval chosen in Settings,
   * when the selected $get state is updated, and on refreshNow$.
   */
  private refreshInterval(): void {
    const timer$ = this.prefs.settings$.pipe(
      map(s => s.refreshInterval),
      distinctUntilChanged(),
      switchMap(ms => merge(timer(0, ms), this.refreshNow$)),
    );

    // Ensure the label plugin is enabled
    const labelPluginEnabled$ = this.api.plugins().pipe(
      switchMap(plugins => {
        const ok = plugins.findIndex(name => name === 'Label') > -1;
        if (ok) {
          return of(true);
        }

        return this.enableLabelPlugin();
      })
    );

    const interval$ = combineLatest([timer$, this.focus.observe, this.get$, labelPluginEnabled$]);

    interval$.pipe(
      // Continue only when in focus
      filter(([_, focus]) => focus),

      // Switch to API response of torrents
      mergeMap(([_, focus, state]) => this.api.viewUpdate(this.lastEtag, state).pipe(
        catchError(err => {
          console.error('Connection error', err);
          this.connected = false;
          this.lastEtag = null;
          return EMPTY;
        }),
        // An unchanged list (304) also ends the pull-to-refresh spinner
        finalize(() => this.pullRefreshing = false),
      )),
    ).subscribe(
      response => {
        this.connected = true;
        this.sessionStatus = response.Session;
        this.diskSpace = {FreeBytes: response.DiskFree};
        this.torrents = response.Torrents;
        this.locations.updateFromTorrents(response.Torrents);

        // The badge counts all downloads, so only update it from lists that include every downloading torrent
        if (this.get$.value === null || this.get$.value === 'Downloading') {
          this.badge.update(response.Torrents);
        }

        this.empty = this.torrents.length === 0;
        this.hashesInView = this.torrents.map(t => t.Hash);
        this.lastEtag = response.ETag;

        const statesInView = new Set(this.torrents.map(t => t.State));
        const [onlyStateInView] = statesInView.size === 1 ? statesInView : [];
        this.stateInView = onlyStateInView || null;
      }
    );
  }

  /**
   * Opens the Add Magnet dialog when Storm is opened with `?magnet=<magnet link>`.
   */
  ngAfterViewInit(): void {
    const magnet = magnetFromLocation(window.location.search);
    if (magnet === null) {
      return;
    }

    // Remove the magnet from the address so reloading the page does not open the dialog again
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);

    // Open after the first render has been checked
    setTimeout(() => this.dialogService.open(AddTorrentMagnetInputComponent, {
      showHeader: false,
      closable: true,
      closeOnEscape: true,
      dismissableMask: true,
      styleClass: 't-dialog-responsive t-sheet-dialog t-sheet-auto',
      data: {url: magnet},
    }));
  }

  public trackBy(index: number, torrent: Hash): string {
    return torrent.Hash;
  }


  onToggleInView(targetState: 'pause' | 'resume', torrents: ViewTorrent[]): void {
    if (!torrents || torrents.length === 0) {
      return;
    }

    let res: Observable<void>;
    switch (targetState) {
      case 'pause':
        res = this.api.pause(...torrents.filter(t => t.State !== 'Paused').map(t => t.Hash));
        break;
      case 'resume':
        res = this.api.resume(...torrents.filter(t => t.State === 'Paused').map(t => t.Hash));
        break;
    }

    res.subscribe(
      _ => console.log(`torrents in view reached target state ${targetState}`)
    );
  }
}
