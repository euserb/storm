import {Component, Injectable} from '@angular/core';
import {DialogService, DynamicDialogConfig, DynamicDialogRef} from 'primeng/dynamicdialog';
import {Observable} from 'rxjs';
import {finalize} from 'rxjs/operators';
import {Message} from 'primeng/api';
import {ApiException, ApiService} from '../../api.service';
import {LocationSuggestionsService} from '../../location-suggestions.service';

@Component({
  selector: 't-torrent-location-dialog',
  templateUrl: './torrent-location-dialog.component.html',
  styleUrls: ['./torrent-location-dialog.component.scss']
})
export class TorrentLocationDialogComponent {
  public static DefaultIcon = 'fas fa-truck-moving';

  id: string;
  name: string;
  currentLocation: string;
  location: string;

  processing = false;
  submitIcon = TorrentLocationDialogComponent.DefaultIcon;
  errorMessages: Message[] = [];

  constructor(private ref: DynamicDialogRef, config: DynamicDialogConfig, private api: ApiService,
              private locations: LocationSuggestionsService) {
    this.id = config.data.id;
    this.name = config.data.name || '';
    this.currentLocation = config.data.currentLocation || '';
    this.location = this.currentLocation;
  }

  get canSubmit(): boolean {
    const path = (this.location || '').trim();
    return !this.processing && path !== '' && path !== this.currentLocation.trim();
  }

  onSubmit(): void {
    if (!this.canSubmit) {
      return;
    }

    const path = this.location.trim();

    this.processing = true;
    this.submitIcon = 'fa-spin fas fa-spinner';
    this.errorMessages = [];

    this.api.moveStorage(this.id, {Path: path}).pipe(
      finalize(() => {
        this.processing = false;
        this.submitIcon = TorrentLocationDialogComponent.DefaultIcon;
      })
    ).subscribe(
      _ => {
        this.locations.remember(path);
        this.ref.close(path);
      },
      (err: ApiException) => this.errorMessages = [err.message],
    );
  }

  onCancel(): void {
    this.ref.close();
  }
}

@Injectable({
  providedIn: 'root',
})
export class TorrentLocationDialogService {
  constructor(private dialogService: DialogService) {
  }

  /**
   * Opens the move dialog for a torrent.
   * Emits the new location once Deluge has accepted the move, or undefined if cancelled.
   */
  public open(id: string, name: string, currentLocation: string): Observable<string | undefined> {
    const ref = this.dialogService.open(TorrentLocationDialogComponent, {
      header: 'Move Download Location',
      showHeader: true,
      closable: true,
      closeOnEscape: true,
      dismissableMask: true,
      styleClass: 't-dialog-responsive',
      data: {
        id,
        name,
        currentLocation,
      }
    });

    return ref.onClose;
  }
}
