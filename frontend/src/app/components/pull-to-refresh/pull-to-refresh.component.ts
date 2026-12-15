import {Component, EventEmitter, Input, NgZone, OnDestroy, OnInit, Output} from '@angular/core';
import {PlatformService} from '../../platform.service';

/** Distance in CSS pixels the list must be pulled down to refresh */
export const PULL_THRESHOLD = 64;

/**
 * Pull down on the list to refresh, in the home-screen app only (browsers have their own reload).
 * Shows a progress indicator while pulling and a spinner until `refreshing` turns false.
 */
@Component({
  selector: 't-pull-to-refresh',
  templateUrl: './pull-to-refresh.component.html',
  styleUrls: ['./pull-to-refresh.component.scss']
})
export class PullToRefreshComponent implements OnInit, OnDestroy {
  @Input() refreshing = false;
  @Output() refresh = new EventEmitter<void>();

  distance = 0;
  private startY: number | null = null;
  private readonly listeners: [string, EventListener][] = [];

  constructor(private platform: PlatformService, private zone: NgZone) {
  }

  get enabled(): boolean {
    return this.platform.standalone;
  }

  get progress(): number {
    return Math.min(this.distance / PULL_THRESHOLD, 1);
  }

  get visible(): boolean {
    return this.refreshing || this.distance > 0;
  }

  private static blocked(): boolean {
    // Ignore the gesture while a dialog, menu or overlay is open
    return !!document.querySelector('.p-dialog-mask, .p-overlaypanel, .p-menu-overlay');
  }

  ngOnInit(): void {
    if (!this.enabled) {
      return;
    }
    this.listen('touchstart', (e: TouchEvent) => {
      if (this.refreshing || window.scrollY > 0 || e.touches.length !== 1 || PullToRefreshComponent.blocked()) {
        this.startY = null;
        return;
      }
      this.startY = e.touches[0].clientY;
    });
    this.listen('touchmove', (e: TouchEvent) => {
      if (this.startY === null) {
        return;
      }
      const dy = e.touches[0].clientY - this.startY;
      const next = dy > 0 && window.scrollY <= 0 ? Math.min(dy * 0.6, PULL_THRESHOLD * 1.5) : 0;
      if (next !== this.distance) {
        this.zone.run(() => this.distance = next);
      }
    });
    const end = () => {
      if (this.startY === null) {
        return;
      }
      const trigger = this.distance >= PULL_THRESHOLD;
      this.startY = null;
      this.zone.run(() => {
        this.distance = 0;
        if (trigger) {
          this.refresh.emit();
        }
      });
    };
    this.listen('touchend', end);
    this.listen('touchcancel', () => {
      this.startY = null;
      this.zone.run(() => this.distance = 0);
    });
  }

  private listen(type: string, handler: (e: any) => void): void {
    this.zone.runOutsideAngular(() => window.addEventListener(type, handler, {passive: true}));
    this.listeners.push([type, handler]);
  }

  ngOnDestroy(): void {
    for (const [type, handler] of this.listeners) {
      window.removeEventListener(type, handler);
    }
  }
}
