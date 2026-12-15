import {AddTorrent, AddTorrentRequest, ApiException, ApiService, TorrentOptions} from '../../api.service';
import {DynamicDialogConfig, DynamicDialogRef} from 'primeng/dynamicdialog';
import {Injector} from '@angular/core';
import {catchError, finalize} from 'rxjs/operators';
import {throwError} from 'rxjs';
import {Message} from 'primeng/api';
import {LocationSuggestionsService} from '../../location-suggestions.service';
import {PreferencesService} from '../../preferences.service';

export class AddTorrentDialogComponentDirective<T> {
  public static DefaultIcon = 'far fa-plus-square';

  public config: TorrentOptions;
  public submitIcon = AddTorrentDialogComponentDirective.DefaultIcon;
  public submitIsDisabled = false;
  public errorMessages: Message[] = [];

  api: ApiService;
  locations: LocationSuggestionsService;
  ref: DynamicDialogRef;
  data: Partial<T>;

  constructor(injector: Injector) {
    this.api = injector.get(ApiService) as ApiService;
    this.locations = injector.get(LocationSuggestionsService) as LocationSuggestionsService;
    this.ref = injector.get(DynamicDialogRef) as DynamicDialogRef;
    this.data = (injector.get(DynamicDialogConfig) as DynamicDialogConfig).data || {};
    // Start from the defaults chosen in Settings; changes here only apply to this torrent
    const defaults = (injector.get(PreferencesService) as PreferencesService).value.addDefaults;
    this.config = {
      MaxDownloadSpeed: -1,
      MaxUploadSpeed: -1,
      AddPaused: defaults.addPaused,
    };
    if (defaults.downloadLocation) {
      this.config.DownloadLocation = defaults.downloadLocation;
    }
  }

  public close(): void {
    this.ref.close(false);
  }

  public submit(opt: AddTorrent): void {
    const options: TorrentOptions = {...this.config};
    // An empty folder means "use Deluge's default", so don't send it
    for (const field of ['DownloadLocation', 'MoveCompletedPath'] as const) {
      const value = (options[field] || '').trim();
      if (value) {
        options[field] = value;
      } else {
        delete options[field];
      }
    }

    const req: AddTorrentRequest = Object.assign({Options: options}, opt);

    this.submitIcon = 'fa-spin fas fa-spinner';
    this.submitIsDisabled = true;
    this.errorMessages.splice(0);

    this.api.add(req).pipe(
      catchError((err: ApiException) => {
        // Catch Api exceptions and push them to the messages stack
        this.errorMessages = [err.message];
        return throwError(err);

      }),
      finalize(() => {
        this.submitIcon = AddTorrentDialogComponentDirective.DefaultIcon;
        this.submitIsDisabled = false;
      })
    ).subscribe(
      response => {
        this.locations.remember(this.config.DownloadLocation);
        if (this.config.MoveCompleted) {
          this.locations.remember(this.config.MoveCompletedPath);
        }
        this.ref.close(response.ID);
      }
    );
  }
}
