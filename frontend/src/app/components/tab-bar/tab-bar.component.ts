import {Component, EventEmitter, Input, Output} from '@angular/core';

/**
 * iOS-style bar at the bottom of the screen, shown only in the home-screen app.
 * Emits the click event so the parent can anchor its menus to the tapped button.
 */
@Component({
  selector: 't-tab-bar',
  templateUrl: './tab-bar.component.html',
  styleUrls: ['./tab-bar.component.scss']
})
export class TabBarComponent {
  @Input() empty = false;
  @Input() allPaused = false;
  @Input() filterActive = false;

  @Output() add = new EventEmitter<MouseEvent>();
  @Output() toggleState = new EventEmitter<MouseEvent>();
  @Output() remove = new EventEmitter<MouseEvent>();
  @Output() sort = new EventEmitter<MouseEvent>();
  @Output() settings = new EventEmitter<MouseEvent>();
}
