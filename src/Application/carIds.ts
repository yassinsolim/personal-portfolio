import { carOptionsById } from './carOptions';

// ids from storage, links and other players. a plain lookup also finds what
// every object has ('constructor', '__proto__'), which isn't a car
export const isCarId = (value: unknown): value is string =>
    typeof value === 'string' && Object.prototype.hasOwnProperty.call(carOptionsById, value);
