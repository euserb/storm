import {Component, Input} from '@angular/core';
import {TorrentOptions} from '../../../api.service';

/**
 * The options most often changed when adding a torrent: download folder and Add Paused.
 * The other options stay under "More options".
 */
@Component({
  selector: 't-add-torrent-basics',
  template: `
    <div class="p-field">
      <label for="a-location">Download Location</label>
      <t-location-input inputId="a-location" [(value)]="config.DownloadLocation"
                        placeholder="Deluge default"></t-location-input>
    </div>
    <div class="t-row">
      <label for="a-paused">Add Paused</label>
      <p-inputSwitch inputId="a-paused" [(ngModel)]="config.AddPaused" [ngModelOptions]="{standalone: true}"></p-inputSwitch>
    </div>
  `,
  styles: [`
    .t-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      min-height: 44px;
      margin-bottom: .6rem;
    }
  `]
})
export class AddTorrentBasicsComponent {
  @Input() config: TorrentOptions;
}
