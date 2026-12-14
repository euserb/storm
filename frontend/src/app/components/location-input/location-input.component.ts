import {Component, EventEmitter, Input, Output} from '@angular/core';
import {lastSegment, LocationSuggestionsService, parentFolder} from '../../location-suggestions.service';

/**
 * A text input for a Deluge folder path that suggests known folders.
 * Any other path can still be typed.
 *
 * Usage: <t-location-input [(value)]="path"></t-location-input>
 */
@Component({
  selector: 't-location-input',
  templateUrl: './location-input.component.html',
  styleUrls: ['./location-input.component.scss']
})
export class LocationInputComponent {
  @Input() value: string;
  @Output() valueChange = new EventEmitter<string>();

  @Input() inputId: string;
  @Input() placeholder = '';
  @Input() disabled = false;
  @Input() autofocus = false;
  /** A folder not to suggest, for example the current location of the torrent being moved */
  @Input() exclude: string;

  suggestions: string[] = [];

  constructor(private locations: LocationSuggestionsService) {
  }

  onComplete($event: { query: string }): void {
    this.suggestions = this.locations.suggest($event.query, this.exclude);
  }

  onChange(value: string): void {
    this.value = value;
    this.valueChange.emit(value);
  }

  name(path: string): string {
    return lastSegment(path);
  }

  parent(path: string): string {
    return parentFolder(path);
  }
}
