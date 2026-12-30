// the calculator: a line of text and a parser for it, no eval

const OPERATORS: Record<string, [number, (a: number, b: number) => number]> = {
    '+': [1, (a, b) => a + b],
    '-': [1, (a, b) => a - b],
    '×': [2, (a, b) => a * b],
    '÷': [2, (a, b) => a / b],
};

// the value of a line like "2×(3+4)−1", null when it isn't one
export const evaluate = (line: string): number | null => {
    const text = line
        .replace(/\*/g, '×')
        .replace(/\//g, '÷')
        .replace(/\s/g, '');
    let at = 0;
    const value = (): number => {
        if (text[at] === '-') {
            at++;
            return -value();
        }
        let result: number;
        if (text[at] === '(') {
            at++;
            result = sum(1);
            if (text[at++] !== ')') throw new Error('bracket');
        } else {
            const number = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(at));
            if (!number) throw new Error('number');
            at += number[0].length;
            result = parseFloat(number[0]);
        }
        while (text[at] === '%') {
            at++;
            result /= 100;
        }
        return result;
    };
    // everything at this precedence or tighter
    const sum = (level: number): number => {
        let left = value();
        while (OPERATORS[text[at]]?.[0] >= level) {
            const [precedence, apply] = OPERATORS[text[at++]];
            left = apply(left, sum(precedence + 1));
        }
        return left;
    };
    try {
        const result = sum(1);
        return at === text.length && Number.isFinite(result) ? result : null;
    } catch {
        return null;
    }
};

// 0.1 + 0.2 is 0.3 here
export const formatNumber = (value: number) => {
    const rounded = parseFloat(value.toPrecision(12));
    return Math.abs(rounded) >= 1e15
        ? rounded.toExponential(6)
        : String(rounded);
};

export const CALCULATOR_KEYS = [
    ['C', '(', ')', '÷'],
    ['7', '8', '9', '×'],
    ['4', '5', '6', '-'],
    ['1', '2', '3', '+'],
    ['.', '0', '⌫', '='],
];

export default class Calculator {
    line = '';
    // finished sums, the newest last
    tape: { line: string; result: string }[] = [];
    failed = false;
    private solved = false;

    press(key: string) {
        this.failed = false;
        if (key === 'C') {
            this.line = '';
        } else if (key === '⌫') {
            this.line = this.solved ? '' : this.line.slice(0, -1);
        } else if (key === '=') {
            const result = evaluate(this.line);
            if (result === null) {
                this.failed = this.line !== '';
                return;
            }
            const text = formatNumber(result);
            this.tape = [
                ...this.tape.slice(-5),
                { line: this.line, result: text },
            ];
            this.line = text;
            this.solved = true;
            return;
        } else {
            // a digit after a result starts a new sum, an operator goes on
            if (this.solved && /[\d.(]/.test(key)) this.line = '';
            // a second operator replaces the first, a minus can follow one
            if (/[+×÷]/.test(key))
                this.line = this.line.replace(/[-+×÷]+$/, '');
            if (this.line.length < 32) this.line += key;
        }
        this.solved = false;
    }

    // what a keyboard key means here, null for one that isn't the calculator's
    static key(key: string): string | null {
        if (/^[\d.()+-]$/.test(key)) return key;
        const named: Record<string, string> = {
            '*': '×',
            '/': '÷',
            '=': '=',
            Enter: '=',
            Backspace: '⌫',
            Delete: 'C',
        };
        return named[key] ?? null;
    }

    preview() {
        const result = this.solved ? null : evaluate(this.line);
        return result === null ? '' : formatNumber(result);
    }
}
