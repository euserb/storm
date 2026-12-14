import {Component, Injectable, Input, OnDestroy, OnInit, Optional} from '@angular/core';
import {DialogService, DynamicDialogConfig} from 'primeng/dynamicdialog';
import {EMPTY, Observable, Subscription, timer} from 'rxjs';
import {catchError, exhaustMap, filter, finalize} from 'rxjs/operators';
import {Message} from 'primeng/api';
import {ApiException, ApiService, FilePriorityOption, TorrentFile, TorrentFiles} from '../../api.service';
import {FILE_PRIORITY_SKIP, filePriorityStyle, FilePriorityStyle} from '../../file-priority';

/** Same interval as the main torrent view refresh in AppComponent */
const REFRESH_INTERVAL_MS = 2000;

interface FileRow extends TorrentFile {
  name: string;
  folder: string;
}

@Component({
  selector: 't-torrent-files-dialog',
  templateUrl: './torrent-files-dialog.component.html',
  styleUrls: ['./torrent-files-dialog.component.scss']
})
export class TorrentFilesDialogComponent implements OnInit, OnDestroy {
  /** Set when embedded, for example in the torrent details view. In a dialog these come from the dialog data. */
  @Input() id: string;
  @Input() name: string;
  @Input() showName = true;

  files: FileRow[] = [];
  priorities: FilePriorityOption[] = [];

  loading = true;
  loaded = false;
  loadError: Message[] = [];
  actionError: Message[] = [];

  /** Selected file indexes */
  selected = new Set<number>();
  /** File indexes with a priority change in flight */
  pending = new Set<number>();
  /** File indexes whose full name is shown */
  expanded = new Set<number>();

  bulkPriority: number = null;
  bulkProcessing = false;

  private subscription: Subscription;
  /** Incremented whenever a priority change finishes */
  private changeGeneration = 0;

  constructor(@Optional() config: DynamicDialogConfig, private api: ApiService) {
    if (config && config.data) {
      this.id = config.data.id;
      this.name = config.data.name || '';
    }
  }

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /**
   * Starts (or restarts) polling the file list.
   * Polling stops on the first error until the user retries.
   */
  load(): void {
    this.subscription?.unsubscribe();
    this.loading = !this.loaded;
    this.loadError = [];

    this.subscription = timer(0, REFRESH_INTERVAL_MS).pipe(
      exhaustMap(() => {
        const generation = this.changeGeneration;
        return this.api.torrentFiles(this.id).pipe(
          // Discard responses requested before a priority change finished, they may hold old priorities
          filter(() => generation === this.changeGeneration),
        );
      }),
    ).subscribe(
      response => this.apply(response),
      (err: ApiException) => {
        this.loading = false;
        this.loadError = [err.message];
      },
    );
  }

  private apply(response: TorrentFiles): void {
    const previous = new Map<number, FileRow>();
    for (const file of this.files) {
      previous.set(file.Index, file);
    }

    // The options never change, keep the same array so open dropdowns are not disturbed by a refresh
    if (!this.priorities.length) {
      this.priorities = response.Priorities || [];
    }
    this.files = (response.Files || [])
      .map(file => {
        const row = this.toRow(file);
        // Keep the optimistic value while a change for this file is in flight
        if (this.pending.has(file.Index) && previous.has(file.Index)) {
          row.Priority = previous.get(file.Index).Priority;
        }
        return row;
      })
      .sort((a, b) => a.Path.localeCompare(b.Path));

    // Drop selections of files that no longer exist
    const indexes = new Set(this.files.map(f => f.Index));
    this.selected.forEach(i => {
      if (!indexes.has(i)) {
        this.selected.delete(i);
      }
    });

    this.loading = false;
    this.loaded = true;
  }

  private toRow(file: TorrentFile): FileRow {
    const slash = file.Path.lastIndexOf('/');
    return {
      ...file,
      name: slash >= 0 ? file.Path.substring(slash + 1) : file.Path,
      folder: slash >= 0 ? file.Path.substring(0, slash) : '',
    };
  }

  trackByIndex(_: number, file: FileRow): number {
    return file.Index;
  }

  style(priority: number): FilePriorityStyle {
    return filePriorityStyle(priority);
  }

  isSkipped(file: FileRow): boolean {
    return file.Priority === FILE_PRIORITY_SKIP;
  }

  // Selection

  get allSelected(): boolean {
    return this.files.length > 0 && this.selected.size === this.files.length;
  }

  toggle(file: FileRow): void {
    if (this.selected.has(file.Index)) {
      this.selected.delete(file.Index);
    } else {
      this.selected.add(file.Index);
    }
  }

  toggleAll(): void {
    if (this.allSelected) {
      this.selected.clear();
      return;
    }
    for (const file of this.files) {
      this.selected.add(file.Index);
    }
  }

  clearSelection(): void {
    this.selected.clear();
  }

  toggleExpanded(file: FileRow): void {
    if (this.expanded.has(file.Index)) {
      this.expanded.delete(file.Index);
    } else {
      this.expanded.add(file.Index);
    }
  }

  // Priority changes

  onSetPriority(file: FileRow, priority: number): void {
    if (priority === null || priority === undefined || priority === file.Priority) {
      return;
    }

    this.change([file], priority).subscribe();
  }

  onSetBulkPriority(priority: number): void {
    if (priority === null || priority === undefined) {
      return;
    }

    const targets = this.files.filter(f => this.selected.has(f.Index));
    if (!targets.length) {
      return;
    }

    this.bulkProcessing = true;
    this.change(targets, priority).pipe(
      finalize(() => {
        this.bulkProcessing = false;
        // Reset so the same priority can be chosen again
        setTimeout(() => this.bulkPriority = null);
      })
    ).subscribe(
      _ => this.selected.clear(),
    );
  }

  /**
   * Optimistically applies a priority to files and sends one request.
   * On failure every file gets its previous priority back and the error is shown.
   */
  private change(targets: FileRow[], priority: number): Observable<void> {
    const indexes = targets.map(f => f.Index);
    const previous = new Map<number, number>();
    for (const file of targets) {
      previous.set(file.Index, file.Priority);
      this.pending.add(file.Index);
    }
    this.setPriorities(indexes, () => priority);
    this.actionError = [];

    return this.api.setFilePriorities(this.id, {Files: indexes, Priority: priority}).pipe(
      catchError((err: ApiException) => {
        this.setPriorities(indexes, i => previous.get(i));
        this.actionError = [err.message];
        // Complete without emitting so callers only react to success
        return EMPTY;
      }),
      finalize(() => {
        indexes.forEach(i => this.pending.delete(i));
        this.changeGeneration++;
      }),
    );
  }

  /** Sets the priority of the current rows (rows may have been replaced by a refresh) */
  private setPriorities(indexes: number[], value: (index: number) => number): void {
    const wanted = new Set(indexes);
    for (const row of this.files) {
      if (wanted.has(row.Index)) {
        row.Priority = value(row.Index);
      }
    }
  }
}

@Injectable({
  providedIn: 'root',
})
export class TorrentFilesDialogService {
  constructor(private dialogService: DialogService) {
  }

  public open(id: string, name: string): void {
    this.dialogService.open(TorrentFilesDialogComponent, {
      header: 'Files',
      showHeader: true,
      closable: true,
      closeOnEscape: true,
      dismissableMask: true,
      styleClass: 't-dialog-responsive t-files-dialog',
      data: {
        id,
        name,
      }
    });
  }
}
