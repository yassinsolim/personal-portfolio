// the on-screen keyboard notes and the terminal type with

export const KEYBOARD: string[][] = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '-'],
    ['shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '/', 'backspace'],
    ['.', ',', 'space', '!', '?', 'enter'],
];

// how many letter widths a key takes
export const KEY_WIDTH: Record<string, number> = { space: 4, enter: 2 };

// what a key types. shift, backspace and enter are for the app
export const typed = (key: string, shift: boolean) => {
    if (key === 'space') return ' ';
    if (key.length > 1) return null;
    return shift ? key.toUpperCase() : key;
};
