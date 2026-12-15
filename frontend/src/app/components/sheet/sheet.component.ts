import {Component, EventEmitter, Input, Output} from '@angular/core';

/**
 * Full-height dialog layout: a top bar with a close button, a title and actions,
 * a fixed area under it, a scrolling body, and a footer that is always visible.
 *
 * Slots: [sheetActions] (top bar, right), [sheetTop] (fixed, under the top bar),
 * default content (scrolls), [sheetFooter] (pinned to the bottom).
 *
 * Use it in dialogs opened with the style class `t-sheet-dialog`.
 */
@Component({
  selector: 't-sheet',
  templateUrl: './sheet.component.html',
  styleUrls: ['./sheet.component.scss']
})
export class SheetComponent {
  @Input() title = '';
  /** Text of the close button, for example "Cancel" or "Close" */
  @Input() closeLabel = 'Close';
  /** Show a back chevron before the close label */
  @Input() back = false;
  @Output() closed = new EventEmitter<void>();
}
