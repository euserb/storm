import {Directive, ElementRef, EventEmitter, NgZone, OnDestroy, OnInit, Output} from '@angular/core';
import {PlatformService} from './platform.service';

/** A swipe must start this close to the left edge of the screen */
export const EDGE_WIDTH = 24;
/** A swipe must travel this far to the right to close */
export const SWIPE_CLOSE_DISTANCE = 80;

/**
 * Swipe from the left edge of the screen to close the dialog the host element is in,
 * like navigating back in a native app. Only active in the home-screen app.
 */
@Directive({
  selector: '[tEdgeSwipe]'
})
export class EdgeSwipeDirective implements OnInit, OnDestroy {
  @Output() swipeClose = new EventEmitter<void>();

  private start: { x: number; y: number } | null = null;
  private horizontal: boolean | null = null;
  private dx = 0;
  private readonly listeners: [string, EventListener][] = [];

  constructor(private el: ElementRef<HTMLElement>, private platform: PlatformService, private zone: NgZone) {
  }

  private get dialog(): HTMLElement | null {
    return this.el.nativeElement.closest('.p-dialog') as HTMLElement | null;
  }

  ngOnInit(): void {
    if (!this.platform.standalone) {
      return;
    }

    this.listen('touchstart', (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.clientX > EDGE_WIDTH) {
        this.start = null;
        return;
      }
      this.start = {x: t.clientX, y: t.clientY};
      this.horizontal = null;
      this.dx = 0;
    });

    this.listen('touchmove', (e: TouchEvent) => {
      if (!this.start) {
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - this.start.x;
      const dy = t.clientY - this.start.y;

      if (this.horizontal === null && Math.abs(dx) + Math.abs(dy) > 10) {
        this.horizontal = Math.abs(dx) > Math.abs(dy);
        if (!this.horizontal) {
          // Mostly vertical: let the page scroll
          this.start = null;
          return;
        }
      }
      if (this.horizontal) {
        this.dx = Math.max(dx, 0);
        const dialog = this.dialog;
        if (dialog) {
          dialog.style.transition = 'none';
          dialog.style.transform = `translateX(${this.dx}px)`;
        }
      }
    });

    const end = () => {
      if (!this.start) {
        return;
      }
      const close = this.horizontal === true && this.dx >= SWIPE_CLOSE_DISTANCE;
      const dialog = this.dialog;
      this.start = null;
      this.horizontal = null;

      if (dialog) {
        dialog.style.transition = 'transform 150ms ease-out';
        dialog.style.transform = close ? 'translateX(100%)' : '';
      }
      if (close) {
        this.zone.run(() => this.swipeClose.emit());
      }
    };
    this.listen('touchend', end);
    this.listen('touchcancel', end);
  }

  private listen(type: string, handler: (e: any) => void): void {
    this.zone.runOutsideAngular(() => document.addEventListener(type, handler, {passive: true}));
    this.listeners.push([type, handler]);
  }

  ngOnDestroy(): void {
    for (const [type, handler] of this.listeners) {
      document.removeEventListener(type, handler);
    }
  }
}
