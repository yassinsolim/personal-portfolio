import type { Store } from '../ThorOs';

const KEY = 'thor:notes';
const FIRST_NOTE =
    'Hey, this is my Thor.\nType something, it stays in this browser.\n';
export const MAX_NOTE = 600;

export default class Notes {
    text: string;

    constructor(private store: Store) {
        this.text = store.get(KEY) ?? FIRST_NOTE;
    }

    type(text: string) {
        this.text = (this.text + text).slice(0, MAX_NOTE);
        this.store.set(KEY, this.text);
    }

    backspace() {
        // by character, not by utf-16 half
        this.text = [...this.text].slice(0, -1).join('');
        this.store.set(KEY, this.text);
    }
}
