import UIEventBus from '../UI/EventBus';
import EventEmitter from './EventEmitter';

export default class Time extends EventEmitter {
    start: number;
    current: number;
    elapsed: number;
    delta: number;

    constructor() {
        super();

        // Setup
        this.start = performance.now();
        this.current = this.start;
        this.elapsed = 0;
        this.delta = 16;

        window.requestAnimationFrame(() => {
            this.tick();
        });

        // keepClock: the idle camera was already moving under the loading screen
        UIEventBus.on('loadingScreenDone', (data?: { keepClock?: boolean }) => {
            if (data?.keepClock) return;
            this.start = performance.now();
            this.current = this.start;
            this.delta = 16;
        });

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                this.current = performance.now();
                this.delta = 16;
            }
        });
    }

    tick() {
        const currentTime = performance.now();
        this.delta = Math.min(50, Math.max(0, currentTime - this.current));
        this.current = currentTime;
        this.elapsed = this.current - this.start;

        // the next frame comes even if this one throws, or one error would
        // freeze the site for good
        try {
            this.trigger('tick');
        } finally {
            window.requestAnimationFrame(() => {
                this.tick();
            });
        }
    }
}
