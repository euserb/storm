import {Component, Injectable, OnInit} from '@angular/core';
import {DialogService, DynamicDialogConfig, DynamicDialogRef} from 'primeng/dynamicdialog';
import {Observable} from 'rxjs';
import {finalize, map} from 'rxjs/operators';
import {Message} from 'primeng/api';
import {ApiException, ApiService, TorrentOptionValues} from '../../api.service';
import {LocationSuggestionsService} from '../../location-suggestions.service';

type OptionKey = keyof TorrentOptionValues;

const OPTION_KEYS: OptionKey[] = [
  'MaxDownloadSpeed',
  'MaxUploadSpeed',
  'MaxConnections',
  'MaxUploadSlots',
  'PrioritizeFirstLastPieces',
  'StopAtRatio',
  'StopRatio',
  'RemoveAtRatio',
  'MoveCompleted',
  'MoveCompletedPath',
];

@Component({
  selector: 't-torrent-options-dialog',
  templateUrl: './torrent-options-dialog.component.html',
  styleUrls: ['./torrent-options-dialog.component.scss']
})
export class TorrentOptionsDialogComponent implements OnInit {
  public static DefaultIcon = 'fas fa-check';

  id: string;
  name: string;

  /** Values as loaded from Deluge */
  initial: TorrentOptionValues;
  /** Values being edited */
  options: TorrentOptionValues;

  loading = true;
  loadError: Message[] = [];
  errorMessages: Message[] = [];
  saving = false;
  submitIcon = TorrentOptionsDialogComponent.DefaultIcon;

  constructor(private ref: DynamicDialogRef, config: DynamicDialogConfig, private api: ApiService,
              private locations: LocationSuggestionsService) {
    this.id = config.data.id;
    this.name = config.data.name || '';
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.loadError = [];
    this.api.torrentOptions(this.id).pipe(
      finalize(() => this.loading = false),
    ).subscribe(
      options => {
        this.initial = {...options};
        this.options = {...options};
      },
      (err: ApiException) => this.loadError = [err.message],
    );
  }

  /** Only the options that differ from what Deluge has */
  get changes(): TorrentOptionValues {
    const changes: TorrentOptionValues = {};
    if (!this.options) {
      return changes;
    }

    for (const key of OPTION_KEYS) {
      let value = this.options[key];
      if (key === 'MoveCompletedPath') {
        value = ((value as string) || '').trim();
        if (!value || !this.options.MoveCompleted) {
          continue;
        }
      }
      if (value === null || value === undefined) {
        continue;
      }
      if (value !== this.initial[key]) {
        (changes as any)[key] = value;
      }
    }
    return changes;
  }

  get hasChanges(): boolean {
    return Object.keys(this.changes).length > 0;
  }

  get pathMissing(): boolean {
    return !!this.options?.MoveCompleted && !(this.options.MoveCompletedPath || '').trim();
  }

  get canSave(): boolean {
    return !this.saving && this.hasChanges && !this.pathMissing;
  }

  onStopAtRatioChange(on: boolean): void {
    if (!on) {
      this.options.RemoveAtRatio = false;
    }
  }

  onSave(): void {
    if (!this.canSave) {
      return;
    }

    const changes = this.changes;
    this.saving = true;
    this.submitIcon = 'fa-spin fas fa-spinner';
    this.errorMessages = [];

    this.api.updateTorrentOptions(this.id, changes).pipe(
      finalize(() => {
        this.saving = false;
        this.submitIcon = TorrentOptionsDialogComponent.DefaultIcon;
      }),
    ).subscribe(
      _ => {
        if (changes.MoveCompletedPath) {
          this.locations.remember(changes.MoveCompletedPath);
        }
        this.ref.close(true);
      },
      (err: ApiException) => this.errorMessages = [err.message],
    );
  }

  onCancel(): void {
    this.ref.close(false);
  }
}

@Injectable({
  providedIn: 'root',
})
export class TorrentOptionsDialogService {
  constructor(private dialogService: DialogService) {
  }

  /**
   * Opens the options editor of a torrent. Emits true when options were saved.
   */
  public open(id: string, name: string): Observable<boolean> {
    const ref = this.dialogService.open(TorrentOptionsDialogComponent, {
      header: 'Torrent Options',
      showHeader: true,
      closable: true,
      closeOnEscape: true,
      dismissableMask: true,
      styleClass: 't-dialog-responsive',
      data: {
        id,
        name,
      }
    });

    return ref.onClose.pipe(map(saved => saved === true));
  }
}
