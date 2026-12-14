/**
 * Display metadata for Deluge 2 file priorities.
 * Used by both the file rows and the bulk action control so they always look the same.
 */
export interface FilePriorityStyle {
  icon: string;
  cssClass: string;
}

export const FILE_PRIORITY_SKIP = 0;

const FILE_PRIORITY_STYLES: { [value: number]: FilePriorityStyle } = {
  0: {icon: 'fas fa-ban', cssClass: 't-priority-skip'},
  1: {icon: 'fas fa-arrow-down', cssClass: 't-priority-low'},
  4: {icon: 'fas fa-minus', cssClass: 't-priority-normal'},
  7: {icon: 'fas fa-arrow-up', cssClass: 't-priority-high'},
};

const UNKNOWN_PRIORITY_STYLE: FilePriorityStyle = {icon: 'fas fa-minus', cssClass: 't-priority-normal'};

export function filePriorityStyle(value: number): FilePriorityStyle {
  return FILE_PRIORITY_STYLES[value] || UNKNOWN_PRIORITY_STYLE;
}
