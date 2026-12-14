import {Component, Input, OnInit} from '@angular/core';
import {Observable, of} from 'rxjs';
import {finalize, switchMap} from 'rxjs/operators';
import {Message} from 'primeng/api';
import {ApiException, ApiService, TorrentOptionValues} from '../../api.service';
import {LocationSuggestionsService, normaliseLocation} from '../../location-suggestions.service';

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

/**
 * Editor for the options of an existing torrent, shown as a tab of the torrent details view.
 * Offers the same options as adding a torrent; changing the download location moves the data.
 */
@Component({
  selector: 't-torrent-options-dialog',
  templateUrl: './torrent-options-dialog.component.html',
  styleUrls: ['./torrent-options-dialog.component.scss']
})
export class TorrentOptionsDialogComponent implements OnInit {
  public static DefaultIcon = 'fas fa-check';

  @Input() id: string;
  /** Where the data is stored now. Only read when the editor loads or is reset. */
  @Input() currentLocation: string;

  /** Values as loaded from Deluge */
  initial: TorrentOptionValues;
  /** Values being edited */
  options: TorrentOptionValues;

  initialLocation = '';
  location = '';

  loading = true;
  loadError: Message[] = [];
  messages: Message[] = [];
  saving = false;
  submitIcon = TorrentOptionsDialogComponent.DefaultIcon;

  constructor(private api: ApiService, private locations: LocationSuggestionsService) {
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
      options => this.reset(options, this.currentLocation),
      (err: ApiException) => this.loadError = [err.message],
    );
  }

  private reset(options: TorrentOptionValues, location: string): void {
    this.initial = {...options};
    this.options = {...options};
    this.initialLocation = normaliseLocation(location);
    this.location = this.initialLocation;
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

  /** The new download location, or null when unchanged */
  get newLocation(): string | null {
    const location = normaliseLocation(this.location);
    return location && location !== this.initialLocation ? location : null;
  }

  get hasChanges(): boolean {
    return Object.keys(this.changes).length > 0 || this.newLocation !== null;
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

  /**
   * Saves changed options first, then moves the data if the download location changed.
   */
  onSave(): void {
    if (!this.canSave) {
      return;
    }

    const changes = this.changes;
    const newLocation = this.newLocation;
    const saveOptions$: Observable<unknown> = Object.keys(changes).length
      ? this.api.updateTorrentOptions(this.id, changes)
      : of(null);

    this.saving = true;
    this.submitIcon = 'fa-spin fas fa-spinner';
    this.messages = [];

    saveOptions$.pipe(
      switchMap(() => newLocation ? this.api.moveStorage(this.id, {Path: newLocation}) : of(null)),
      finalize(() => {
        this.saving = false;
        this.submitIcon = TorrentOptionsDialogComponent.DefaultIcon;
      }),
    ).subscribe(
      _ => {
        if (changes.MoveCompletedPath) {
          this.locations.remember(changes.MoveCompletedPath);
        }
        if (newLocation) {
          this.locations.remember(newLocation);
        }
        this.reset({...this.initial, ...changes}, newLocation || this.initialLocation);
        this.messages = [{
          severity: 'success',
          summary: 'Saved',
          detail: newLocation ? 'Options saved. Deluge is moving the data.' : 'Options saved.',
        }];
      },
      (err: ApiException) => this.messages = [err.message],
    );
  }

  /** Discards unsaved edits */
  onUndo(): void {
    this.messages = [];
    this.reset(this.initial, this.initialLocation);
  }
}
