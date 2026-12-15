import {SelectItem} from 'primeng/api';
import {State, Torrent} from './api.service';

export type OptionalState = State | null;

/** Sort fields offered in the list. Saved preferences must be one of these. */
export const SORT_OPTIONS: SelectItem<keyof Torrent>[] = [
  {label: 'State', value: 'State'},
  {label: 'Added', value: 'TimeAdded'},
  {label: 'Progress', value: 'Progress'},
  {label: 'ETA', value: 'ETA'},
  {label: 'Name', value: 'Name'},
  {label: 'Size', value: 'TotalSize'},
  {label: 'Ratio', value: 'Ratio'},
  {label: 'Seeding', value: 'SeedingTime'},
];

/** State filters offered in the list. Saved preferences must be one of these. */
export const STATE_FILTER_OPTIONS: SelectItem<OptionalState>[] = [
  {label: 'All', value: null},
  {label: 'Active', value: 'Active'},
  {label: 'Queued', value: 'Queued'},
  {label: 'Downloading', value: 'Downloading'},
  {label: 'Seeding', value: 'Seeding'},
  {label: 'Paused', value: 'Paused'},
  {label: 'Error', value: 'Error'},
];

export const REFRESH_INTERVAL_OPTIONS: SelectItem<number>[] = [
  {label: '1 second', value: 1000},
  {label: '2 seconds', value: 2000},
  {label: '5 seconds', value: 5000},
  {label: '10 seconds', value: 10000},
  {label: '30 seconds', value: 30000},
];
