// critically damped spring toward a target, frame rate independent. moves in
// place, so a camera full of them makes nothing for the collector
export class Spring {
    value = 0;
    velocity = 0;

    set(value: number) {
        this.value = value;
        this.velocity = 0;
    }

    step(target: number, omega: number, dt: number) {
        const x = omega * dt;
        const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        const change = this.value - target;
        const temp = (this.velocity + omega * change) * dt;
        this.velocity = (this.velocity - omega * temp) * decay;
        this.value = target + (change + temp) * decay;
        return this.value;
    }
}
