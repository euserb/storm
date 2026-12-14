import {Component, Input, OnInit} from \x27@angular/core\x27;
import {Observable, of} from \x27rxjs\x27;
import {finalize, switchMap} from \x27rxjs/operators\x27;
import {Message} from \x27primeng/api\x27;
import {ApiException, ApiService, TorrentOptionValues} from \x27../../api.service\x27;
import {LocationSuggestionsService, normaliseLocation} from \x27../../location-suggestions.service\x27;

type OptionKey = keyof TorrentOptionValues;

const OPTION_KEYS: OptionKey[] = [
  \x27MaxDownloadSpeed\x27,
  \x27MaxUploadSpeed\x27,
  \x27MaxConnections\x27,
  \x27MaxUploadSlots\x27,
  \x27PrioritizeFirstLastPieces\x27,
  \x27StopAtRatio\x27,
  \x27StopRatio\x27,
  \x27RemoveAtRatio\x27,
  \x27MoveCompleted\x27,
  \x27MoveCompletedPath\x27,
];

/**
 * Editor for the options of an existing torrent, shown as a tab of the torrent details view.
 * Offers the same options as adding a torrent; changing the download location moves the data.
 */
@Component({
  selector: \x27t-torrent-options-dialog\x27,
  templateUrl: \x27./torrent-options-dialog.component.html\x27,
  styleUrls: [\x27./torrent-options-dialog.component.scss\x27]
})
export class TorrentOptionsDialogComponent implements OnInit {
  public static DefaultIcon = \x27fas fa-check\x27;

  @Input() id: string;
  /** Where the data is stored now. Only read when the editor loads or is reset. */
  @Input() currentLocation: string;

  /** Values as loaded from Deluge */
  initial: TorrentOptionValues;
  /** Values being edited */
  options: TorrentOptionValues;

  initialLocation = \x27\x27;
  location = \x27\x27;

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
      if (key === \x27MoveCompletedPath\x27) {
        value = ((value as string) || \x27\x27).trim();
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
    return !!this.options?.MoveCompleted && !(this.options.MoveCompletedPath || \x27\x27).trim();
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
    this.submitIcon = \x27fa-spin fas fa-spinner\x27;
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
          severity: \x27success\x27,
          summary: \x27Saved\x27,
          detail: newLocation ? \x27Options saved. Deluge is moving the data.\x27 : \x27Options saved.\x27,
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
