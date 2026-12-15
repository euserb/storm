import {Component, Injectable, OnDestroy, OnInit} from '@angular/core';
import {DialogService, DynamicDialogConfig, DynamicDialogRef} from 'primeng/dynamicdialog';
import {Observable, of, Subscription, timer} from 'rxjs';
import {catchError, exhaustMap, finalize} from 'rxjs/operators';
import {MenuItem, Message} from 'primeng/api';
import {ApiException, ApiService, Peer, Torrent} from '../../api.service';

/** Same interval as the main torrent view refresh in AppComponent */
const REFRESH_INTERVAL_MS = 2000;

@Component({
  selector: 't-torrent-details-dialog',
  templateUrl: './torrent-details-dialog.component.html',
  styleUrls: ['./torrent-details-dialog.component.scss']
})
export class TorrentDetailsDialogComponent implements OnInit, OnDestroy {
  id: string;
  label: string;
  torrent: Torrent;

  readonly tabs: { id: DetailsTab; label: string; icon: string }[] = [
    {id: 'overview', label: 'Overview', icon: 'fas fa-info-circle'},
    {id: 'options', label: 'Options', icon: 'fas fa-sliders-h'},
    {id: 'files', label: 'Files', icon: 'fas fa-list-ul'},
    {id: 'tracker', label: 'Tracker', icon: 'fas fa-server'},
    {id: 'peers', label: 'Peers', icon: 'fas fa-users'},
  ];
  tab: DetailsTab = 'overview';
  /** Tabs opened at least once; they stay alive so unsaved option edits survive switching tabs */
  loaded = new Set<DetailsTab>(['overview']);

  /** Items of the ⋯ menu; room for more actions later */
  readonly actions: MenuItem[] = [
    {label: 'Remove', icon: 'far fa-trash-alt', command: () => this.onRemove(false)},
    {label: 'Remove with data', icon: 'fas fa-trash-alt', styleClass: 't-menu-danger', command: () => this.onRemove(true)},
  ];

  messages: Message[] = [];
  /** Result of Reannounce, shown in the Tracker tab */
  trackerMessages: Message[] = [];
  connectionLost = false;
  reannouncing = false;

  private subscription: Subscription;

  constructor(private ref: DynamicDialogRef, config: DynamicDialogConfig, private api: ApiService) {
    this.id = config.data.id;
    this.label = config.data.label;
    this.torrent = config.data.torrent;
  }

  ngOnInit(): void {
    this.subscription = timer(0, REFRESH_INTERVAL_MS).pipe(
      exhaustMap(() => this.api.torrent(this.id).pipe(
        catchError(() => {
          this.connectionLost = true;
          return of(null);
        }),
      )),
    ).subscribe(torrent => {
      if (torrent) {
        this.torrent = torrent;
        this.connectionLost = false;
      }
    });
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }

  get paused(): boolean {
    return this.torrent?.State === 'Paused';
  }

  /** Peers, fastest first */
  get peers(): Peer[] {
    return [...(this.torrent?.Peers || [])].sort((a, b) => (b.DownSpeed + b.UpSpeed) - (a.DownSpeed + a.UpSpeed));
  }

  trackByIp(_: number, peer: Peer): string {
    return peer.IP;
  }

  /** Turns a two letter country code into its flag emoji */
  flag(country: string): string {
    const code = (country || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) {
      return '';
    }
    return String.fromCodePoint(...Array.from(code).map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
  }

  onChangeState(): void {
    const action: Observable<void> = this.paused ? this.api.resume(this.id) : this.api.pause(this.id);
    action.subscribe(
      _ => null,
      (err: ApiException) => this.messages = [err.message],
    );
  }

  onReannounce(): void {
    this.reannouncing = true;
    this.trackerMessages = [];
    this.api.reannounce(this.id).pipe(
      finalize(() => this.reannouncing = false),
    ).subscribe(
      _ => this.trackerMessages = [{severity: 'success', summary: 'Reannounced', detail: 'Asked the trackers for new peers.'}],
      (err: ApiException) => this.trackerMessages = [err.message],
    );
  }

  select(tab: DetailsTab): void {
    this.loaded.add(tab);
    this.tab = tab;
  }

  onRemove(withData: boolean): void {
    this.messages = [];
    this.api.removeTorrent(withData, this.id).subscribe(
      () => this.ref.close(),
      (err: ApiException) => this.messages = [err.message],
    );
  }

  onRemoved(): void {
    this.ref.close();
  }
}

export type DetailsTab = 'overview' | 'options' | 'files' | 'tracker' | 'peers';


@Injectable({
  providedIn: 'root',
})
export class TorrentDetailsDialogService {
  constructor(private dialogService: DialogService) {
  }

  /**
   * Opens the details view of a torrent. Full screen on phones.
   */
  public open(id: string, torrent: Torrent, label: string): void {
    this.dialogService.open(TorrentDetailsDialogComponent, {
      showHeader: false,
      closable: false,
      closeOnEscape: true,
      dismissableMask: true,
      styleClass: 't-dialog-responsive t-sheet-dialog',
      data: {
        id,
        torrent,
        label,
      }
    });
  }
}
