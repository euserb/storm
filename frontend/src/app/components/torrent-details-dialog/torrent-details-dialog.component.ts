import {Component, Injectable, OnDestroy, OnInit} from '@angular/core';
import {DialogService, DynamicDialogConfig, DynamicDialogRef} from 'primeng/dynamicdialog';
import {Observable, of, Subscription, timer} from 'rxjs';
import {catchError, exhaustMap, finalize} from 'rxjs/operators';
import {Message} from 'primeng/api';
import {ApiException, ApiService, Peer, Torrent} from '../../api.service';
import {TorrentLocationDialogService} from '../torrent-location-dialog/torrent-location-dialog.component';
import {TorrentOptionsDialogService} from '../torrent-options-dialog/torrent-options-dialog.component';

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

  messages: Message[] = [];
  connectionLost = false;
  reannouncing = false;

  private subscription: Subscription;

  constructor(private ref: DynamicDialogRef, config: DynamicDialogConfig, private api: ApiService,
              private locationDialog: TorrentLocationDialogService,
              private optionsDialog: TorrentOptionsDialogService) {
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
    this.messages = [];
    this.api.reannounce(this.id).pipe(
      finalize(() => this.reannouncing = false),
    ).subscribe(
      _ => this.messages = [{severity: 'success', summary: 'Reannounced', detail: 'Asked the trackers for new peers.'}],
      (err: ApiException) => this.messages = [err.message],
    );
  }

  onMove(): void {
    this.locationDialog.open(this.id, this.torrent.Name, this.torrent.DownloadLocation).subscribe();
  }

  onEditOptions(): void {
    this.optionsDialog.open(this.id, this.torrent.Name).subscribe(
      saved => {
        if (saved) {
          this.messages = [{severity: 'success', summary: 'Saved', detail: 'Torrent options updated.'}];
        }
      }
    );
  }

  onRemoved(): void {
    this.ref.close();
  }
}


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
      header: 'Torrent Details',
      showHeader: true,
      closable: true,
      closeOnEscape: true,
      dismissableMask: true,
      styleClass: 't-dialog-responsive t-dialog-fullscreen-mobile',
      data: {
        id,
        torrent,
        label,
      }
    });
  }
}
