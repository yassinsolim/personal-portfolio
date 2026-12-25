#![no_std]
#![no_main]
mod cart;
use cart::*;

const CELL: i32 = 8;
const COLUMNS: i32 = 20;
const ROWS: i32 = 18;
const TOP: i32 = 16;
const CELLS: usize = (COLUMNS * ROWS) as usize;

struct Snake {
    core: Core,
    // cell numbers, the head at `head`, the rest behind it around the ring
    body: [u16; CELLS],
    head: usize,
    length: usize,
    growing: u32,
    apple: u16,
    direction: (i32, i32),
    // turns made since the last step, so a quick corner isn't lost
    turns: [(i32, i32); 2],
    queued: usize,
    wait: u32,
}

static GAME: Global<Snake> = Global::new(Snake {
    core: Core::new(),
    body: [0; CELLS],
    head: 0,
    length: 0,
    growing: 0,
    apple: 0,
    direction: (1, 0),
    turns: [(0, 0); 2],
    queued: 0,
    wait: 0,
});

impl Snake {
    fn cell(&self, back: usize) -> u16 {
        self.body[(self.head + CELLS - back) % CELLS]
    }

    fn on_body(&self, cell: u16) -> bool {
        (0..self.length).any(|i| self.cell(i) == cell)
    }

    fn drop_apple(&mut self) {
        let mut cell = self.core.random(CELLS as u32) as u16;
        while self.on_body(cell) {
            cell = (cell + 1) % CELLS as u16;
        }
        self.apple = cell;
    }

    fn reset(&mut self) {
        self.length = 4;
        self.head = 3;
        for i in 0..4 {
            self.body[i] = (9 * COLUMNS + 5 + i as i32) as u16;
        }
        self.direction = (1, 0);
        self.queued = 0;
        self.growing = 0;
        self.wait = 12;
        self.drop_apple();
        beep(262, 523, 12, 40, TRIANGLE);
    }

    fn steer(&mut self) {
        let turns = [(LEFT, (-1, 0)), (RIGHT, (1, 0)), (UP, (0, -1)), (DOWN, (0, 1))];
        for (button, turn) in turns {
            if self.core.pressed & button == 0 || self.queued >= 2 {
                continue;
            }
            let last = if self.queued > 0 { self.turns[self.queued - 1] } else { self.direction };
            // no turning back into the neck
            if turn.0 * last.0 + turn.1 * last.1 == 0 {
                self.turns[self.queued] = turn;
                self.queued += 1;
            }
        }
    }

    fn step(&mut self) {
        if self.queued > 0 {
            self.direction = self.turns[0];
            self.turns[0] = self.turns[1];
            self.queued -= 1;
        }
        let head = self.cell(0) as i32;
        let x = head % COLUMNS + self.direction.0;
        let y = head / COLUMNS + self.direction.1;
        let next = (y * COLUMNS + x) as u16;
        if self.growing == 0 {
            self.length -= 1;
        } else {
            self.growing -= 1;
        }
        if x < 0 || y < 0 || x >= COLUMNS || y >= ROWS || self.on_body(next) {
            self.length += 1;
            self.core.over();
            return;
        }
        self.head = (self.head + 1) % CELLS;
        self.body[self.head] = next;
        self.length += 1;
        if next == self.apple {
            self.core.score += 1;
            self.growing += 2;
            beep(520, 880, 8, 50, PULSE);
            self.drop_apple();
        }
    }

    fn draw(&self) {
        for y in 0..ROWS {
            for x in 0..COLUMNS {
                pixel(x * CELL + 4, TOP + y * CELL + 4, 1);
            }
        }
        if self.length > 0 {
            let place = |cell: u16| {
                (cell as i32 % COLUMNS * CELL, TOP + cell as i32 / COLUMNS * CELL)
            };
            let (ax, ay) = place(self.apple);
            let bob = if self.core.frame / 16 % 2 == 0 { 0 } else { 1 };
            sprite(ax, ay - bob, &[0x08, 0x10, 0x6c, 0xfe, 0xfe, 0xfe, 0x7c, 0x38], 3);
            for i in (0..self.length).rev() {
                let (x, y) = place(self.cell(i));
                rect(x, y, CELL, CELL, 2);
                // a thin gap between the coils, none along the body
                if i > 0 {
                    let (nx, ny) = place(self.cell(i - 1));
                    if nx == x {
                        rect(x, y, 1, CELL, 0);
                        rect(x + 7, y, 1, CELL, 0);
                    } else if ny == y {
                        rect(x, y, CELL, 1, 0);
                        rect(x, y + 7, CELL, 1, 0);
                    }
                    if i % 3 == 0 {
                        rect(x + 3, y + 3, 2, 2, 1);
                    }
                } else {
                    let (dx, dy) = self.direction;
                    rect(x + 3 + dx * 2 - dy * 2, y + 3 + dy * 2 - dx * 2, 2, 2, 0);
                    rect(x + 3 + dx * 2 + dy * 2, y + 3 + dy * 2 + dx * 2, 2, 2, 0);
                }
            }
        }
        rect(0, 13, SIZE, 1, 2);
        self.core.hud(b"SNAKE", b"D-PAD TO START");
    }
}

#[no_mangle]
extern "C" fn start() {
    GAME.get().core.load([0x0b1018, 0x1d2b33, 0x4be08a, 0xff5f6d]);
}

#[no_mangle]
extern "C" fn update() {
    let game = GAME.get();
    if game.core.tick() {
        game.reset();
    }
    if game.core.phase == Phase::Playing {
        game.steer();
        game.wait -= 1;
        if game.wait == 0 {
            game.wait = 9 - (game.core.score / 6).min(5);
            game.step();
        }
    }
    game.draw();
}

#[no_mangle]
extern "C" fn score() -> u32 {
    GAME.get().core.score
}
