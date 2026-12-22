import EventEmitter from './EventEmitter';
import Application from '../Application';
export default class Mouse extends EventEmitter {
    x: number;
    y: number;
    inComputer: boolean;
    application: Application;

    constructor() {
        super();

        // Setup
        this.x = 0;
        this.y = 0;
        this.inComputer = false;
        // this.application = new Application();
        // this.audio = this.application.world.audio;

        this.on('mousemove', (event: MouseEvent & { inComputer?: boolean }) => {
            // one 0 is the left or top edge. both stay skipped: the desk camera
            // reads 0,0 as no mouse yet and would swing back to the middle
            if (event.clientX || event.clientY) {
                this.x = event.clientX;
                this.y = event.clientY;
            }
            this.inComputer = event.inComputer ? true : false;
        });
    }
}
