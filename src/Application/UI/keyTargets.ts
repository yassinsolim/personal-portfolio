// inputs that aren't typed into: a slider or a color keeps the focus after a
// click, but only the arrows and the like do anything to it
const NOT_TYPED = new Set(['range', 'color', 'checkbox', 'radio', 'button']);

// whether the focused control does something with a key itself, so a shortcut
// on that key should leave it alone
export const usesKey = (element: Element | null, code: string) => {
    if (!element) return false;
    if (element.tagName === 'INPUT')
        return !NOT_TYPED.has((element as HTMLInputElement).type) || !code.startsWith('Key');
    return element.tagName === 'SELECT' || element.tagName === 'TEXTAREA';
};
