import {Component, EventEmitter, Input, OnInit, Output} from '@angular/core';
import {ApiService, Torrent} from '../../api.service';
import {Observable, of} from 'rxjs';
import {switchMap, take} from 'rxjs/operators';
import {TorrentLocationDialogService} from '../torrent-location-dialog/torrent-location-dialog.component';
import {TorrentFilesDialogService} from '../torrent-files-dialog/torrent-files-dialog.component';

@Component({
  selector: 't-torrent',
  templateUrl: './torrent.component.html',
  styleUrls: ['./torrent.component.scss']
})
export class TorrentComponent implements OnInit {
  @Input('hash') hash: string;
  @Input('torrent') torrent: Torrent;
  @Input('label') label: string;
  @Output('removed') removed = new EventEmitter<boolean>();

  constructor(private api: ApiService,
              private locationDialog: TorrentLocationDialogService,
              private filesDialog: TorrentFilesDialogService) {
  }

  ngOnInit(): void {
  }

  private refreshAfter(action: Observable<any>): void {
    action.pipe(
      switchMap(_ => this.api.torrent(this.hash)),
      take(1),
    ).subscribe(
      torrent => this.torrent = torrent
    );
  }

  public onPause(): void {
    this.refreshAfter(this.api.pause(this.hash));
  }

  public onResume(): void {
    this.refreshAfter(this.api.resume(this.hash));
  }

  public onChangeState(): void {
    if (this.torrent.State === 'Paused') {
      this.onResume();
      return;
    }

    this.onPause();
  }

  public onMove(): void {
    this.locationDialog.open(this.hash, this.torrent.Name, this.torrent.DownloadLocation).subscribe(
      newLocation => {
        if (newLocation) {
          // Show the Moving state straight away instead of waiting for the next view refresh
          this.refreshAfter(of(null));
        }
      }
    );
  }

  public onFiles(): void {
    this.filesDialog.open(this.hash, this.torrent.Name);
  }
}
