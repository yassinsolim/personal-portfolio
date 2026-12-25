#![no_std]
#![no_main]
mod cart;
use cart::*;

const TILE: i32 = 33;
const GAP: i32 = 2;
const BOARD_X: i32 = 9;
const BOARD_Y: i32 = 15;
const SLIDE: i32 = 6;

#[derive(Clone, Copy)]
struct Move {
    from: usize,
    to: usize,
    value: u8,
}

struct Tiles {
    core: Core,
    // the power of two on each cell, 0 for none
    board: [u8; 16],
    moves: [Move; 16],
    moving: usize,
    // frames left of the slide, then of the pop of the new and merged ones
    slide: i32,
    pop: i32,
    popped: u16,
    won: bool,
}

static GAME: Global<Tiles> = Global::new(Tiles {
    core: Core::new(),
    board: [0, 0, 1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 0, 0, 11, 10],
    moves: [Move { from: 0, to: 0, value: 0 }; 16],
    moving: 0,
    slide: 0,
    pop: 0,
    popped: 0,
    won: false,
});

// the cell `depth` in from the edge the tiles move to, on one of four lines
fn cell(button: u8, line: usize, depth: usize) -> usize {
    match button {
        LEFT => line * 4 + depth,
        RIGHT => line * 4 + 3 - depth,
        UP => depth * 4 + line,
        _ => (3 - depth) * 4 + line,
    }
}

impl Tiles {
    fn spawn(&mut self) {
        let empty = self.board.iter().filter(|value| **value == 0).count() as u32;
        if empty == 0 {
            return;
        }
        let pick = self.core.random(empty) as usize;
        let value = if self.core.random(10) == 0 { 2 } else { 1 };
        let free = self.board.iter().enumerate().filter(|(_, value)| **value == 0);
        if let Some(index) = free.map(|(index, _)| index).nth(pick) {
            self.board[index] = value;
            self.popped |= 1 << index;
            self.pop = 6;
        }
    }

    fn push(&mut self, button: u8) {
        let mut next = [0u8; 16];
        let mut moved = false;
        let mut merged = 0u16;
        self.moving = 0;
        for line in 0..4 {
            let mut filled = 0;
            for depth in 0..4 {
                let from = cell(button, line, depth);
                let value = self.board[from];
                if value == 0 {
                    continue;
                }
                // onto the last one if it's the same and hasn't merged yet
                let last = (filled > 0).then(|| cell(button, line, filled - 1));
                let to = match last {
                    Some(last) if next[last] == value && merged & 1 << last == 0 => {
                        next[last] += 1;
                        merged |= 1 << last;
                        self.core.score += 1 << next[last];
                        last
                    }
                    _ => {
                        filled += 1;
                        let to = cell(button, line, filled - 1);
                        next[to] = value;
                        to
                    }
                };
                moved |= to != from;
                self.moves[self.moving] = Move { from, to, value };
                self.moving += 1;
            }
        }
        if !moved {
            return;
        }
        self.board = next;
        self.popped = merged;
        self.slide = SLIDE;
        if merged != 0 {
            beep(330, 660, 8, 45, TRIANGLE);
        } else {
            beep(200, 240, 4, 30, TRIANGLE);
        }
    }

    fn stuck(&self) -> bool {
        (0..16).all(|i| {
            let value = self.board[i];
            value != 0
                && (i % 4 == 3 || self.board[i + 1] != value)
                && (i / 4 == 3 || self.board[i + 4] != value)
        })
    }

    fn settle(&mut self) {
        self.slide = 0;
        self.spawn();
        self.pop = 6;
        if !self.won && self.board.contains(&11) {
            self.won = true;
            beep(523, 1046, 40, 50, PULSE);
        }
        if self.stuck() {
            self.core.over();
        }
    }

    fn play(&mut self) {
        for button in [LEFT, RIGHT, UP, DOWN] {
            if self.core.pressed & button != 0 {
                // a new push finishes the one still sliding
                if self.slide > 0 {
                    self.settle();
                }
                if self.core.phase == Phase::Playing {
                    self.push(button);
                }
                return;
            }
        }
        if self.slide > 0 {
            self.slide -= 1;
            if self.slide == 0 {
                self.settle();
            }
        } else {
            self.pop = (self.pop - 1).max(0);
        }
    }

    fn draw(&self) {
        rect(BOARD_X - 2, BOARD_Y - 1, 146, 144, 1);
        for i in 0..16 {
            let (x, y) = place(i);
            rect(x, y, TILE, TILE, 0);
        }
        if self.slide > 0 {
            for step in &self.moves[..self.moving] {
                let (ax, ay) = place(step.from);
                let (bx, by) = place(step.to);
                let x = bx + (ax - bx) * self.slide / SLIDE;
                let y = by + (ay - by) * self.slide / SLIDE;
                tile(x, y, step.value, 0);
            }
        } else {
            for (i, value) in self.board.iter().enumerate() {
                if *value == 0 {
                    continue;
                }
                let (x, y) = place(i);
                let inset = if self.popped & 1 << i != 0 { self.pop } else { 0 };
                tile(x, y, *value, inset);
            }
        }
        self.core.hud(b"2048", b"D-PAD TO START");
    }
}

fn place(index: usize) -> (i32, i32) {
    let step = TILE + GAP;
    (BOARD_X + index as i32 % 4 * step, BOARD_Y + 1 + index as i32 / 4 * step)
}

// four colors for eleven tiles: three fills with three borders each, then
// dithered borders for the top two
fn tile(x: i32, y: i32, value: u8, inset: i32) {
    let index = value as i32 - 1;
    let fill = (index / 3 % 3 + 1) as u8;
    let border = (index % 3 + 1) as u8;
    let ink = if fill == 1 { 3 } else { 0 };
    let size = TILE - inset * 2;
    let (x, y) = (x + inset, y + inset);
    for py in 0..size {
        for px in 0..size {
            let edge = px.min(py).min(size - 1 - px).min(size - 1 - py);
            let corner = (px == 0 || px == size - 1) && (py == 0 || py == size - 1);
            if corner {
                continue;
            }
            let color = if edge >= 3 {
                if index >= 9 { 3 } else { fill }
            } else if index >= 9 {
                if (px + py) % 4 < 2 { index as u8 % 2 + 1 } else { 3 }
            } else {
                border
            };
            pixel(x + px, y + py, color);
        }
    }
    if inset > 2 {
        return;
    }
    let ink = if index >= 9 { 0 } else { ink };
    let shown = 1u32 << value;
    let digits = count_digits(shown);
    let (width, style) = if digits < 3 { (digits * 12 - 2, WIDE) } else { (digits * 6 - 1, TALL) };
    number(x + (size - width) / 2, y + (size - 14) / 2, shown, ink | style);
}

#[no_mangle]
extern "C" fn start() {
    GAME.get().core.load([0x1b1730, 0x4b3f7a, 0xf08a5d, 0xffe9c7]);
}

#[no_mangle]
extern "C" fn update() {
    let game = GAME.get();
    if game.core.tick() {
        game.board = [0; 16];
        game.popped = 0;
        game.won = false;
        game.slide = 0;
        game.spawn();
        game.spawn();
        game.core.pressed = 0;
    }
    if game.core.phase == Phase::Playing {
        game.play();
    }
    game.draw();
}

#[no_mangle]
extern "C" fn score() -> u32 {
    GAME.get().core.score
}
