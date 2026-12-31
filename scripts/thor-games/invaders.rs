#![no_std]
#![no_main]
mod cart;
use cart::*;

const COLUMNS: i32 = 8;
const ROWS: i32 = 4;
const GAP_X: i32 = 14;
const GAP_Y: i32 = 12;
const SHIP_Y: i32 = 146;
const SHIELDS_Y: i32 = 124;
const SHIELDS: usize = 4;
const BOMBS: usize = 4;

const ALIENS: [[[u8; 8]; 2]; 3] = [
    [
        [0x18, 0x3c, 0x7e, 0xdb, 0xff, 0x24, 0x5a, 0xa5],
        [0x18, 0x3c, 0x7e, 0xdb, 0xff, 0x5a, 0x81, 0x42],
    ],
    [
        [0x42, 0x24, 0x7e, 0xdb, 0xff, 0xbd, 0xa5, 0x18],
        [0x42, 0xa5, 0xbd, 0xdb, 0xff, 0x7e, 0x24, 0x42],
    ],
    [
        [0x3c, 0x7e, 0xff, 0x99, 0xff, 0x66, 0x5a, 0x81],
        [0x3c, 0x7e, 0xff, 0x99, 0xff, 0x66, 0xa5, 0x42],
    ],
];
const SHIP: [u8; 6] = [0x10, 0x38, 0x38, 0xfe, 0xfe, 0xfe];
const BURST: [u8; 8] = [0x91, 0x52, 0x00, 0xc3, 0x00, 0x4a, 0x89, 0x10];
const SHIELD: [u16; 10] = [
    0x0ff0, 0x3ffc, 0x7ffe, 0xffff, 0xffff, 0xffff, 0xffff, 0xfc3f, 0xf81f, 0xf00f,
];

struct Invaders {
    core: Core,
    aliens: [u8; ROWS as usize],
    x: i32,
    y: i32,
    direction: i32,
    step: u32,
    wait: u32,
    ship: i32,
    shot: Option<(i32, i32)>,
    bombs: [Option<(i32, i32)>; BOMBS],
    shields: [[u16; 10]; SHIELDS],
    burst: (i32, i32, u32),
    lives: u32,
    // frames the ship blinks after a hit
    safe: u32,
    wave: u32,
}

static GAME: Global<Invaders> = Global::new(Invaders {
    core: Core::new(),
    aliens: [0xff; ROWS as usize],
    x: 20,
    y: 34,
    direction: 1,
    step: 0,
    wait: 30,
    ship: 76,
    shot: None,
    bombs: [None; BOMBS],
    shields: [SHIELD; SHIELDS],
    burst: (0, 0, 0),
    lives: 3,
    safe: 0,
    wave: 0,
});

impl Invaders {
    fn next_wave(&mut self) {
        self.wave += 1;
        self.aliens = [0xff; ROWS as usize];
        self.x = 20;
        self.y = 22 + (self.wave as i32 * 4).min(28);
        self.direction = 1;
        self.wait = 30;
        self.shot = None;
        self.bombs = [None; BOMBS];
        self.shields = [SHIELD; SHIELDS];
    }

    fn alive(&self) -> u32 {
        self.aliens.iter().map(|row| row.count_ones()).sum()
    }

    fn march(&mut self) {
        self.wait -= 1;
        if self.wait > 0 {
            return;
        }
        // fewer of them, faster
        self.wait = (self.alive() + 6).saturating_sub(self.wave * 2).max(3);
        self.step += 1;
        beep([98, 87, 78, 82][self.step as usize % 4], 70, 6, 30, TRIANGLE);
        let columns = self.aliens.iter().fold(0u8, |all, row| all | row);
        let first = columns.trailing_zeros() as i32;
        let last = 7 - columns.leading_zeros() as i32;
        let left = self.x + first * GAP_X + self.direction * 3;
        let right = self.x + last * GAP_X + 8 + self.direction * 3;
        if left < 2 || right > SIZE - 2 {
            self.direction = -self.direction;
            self.y += 5;
        } else {
            self.x += self.direction * 3;
        }
        let lowest = (0..ROWS).rev().find(|row| self.aliens[*row as usize] != 0).unwrap_or(0);
        if self.y + lowest * GAP_Y + 8 >= SHIP_Y {
            self.core.over();
        }
    }

    fn drop_bomb(&mut self) {
        let chance = 70u32.saturating_sub(self.wave * 6).max(24);
        if self.core.random(chance) != 0 {
            return;
        }
        let column = self.core.random(COLUMNS as u32) as i32;
        let Some(row) = (0..ROWS).rev().find(|row| self.aliens[*row as usize] & 1 << column != 0)
        else {
            return;
        };
        let bomb = (self.x + column * GAP_X + 3, self.y + row * GAP_Y + 8);
        if let Some(slot) = self.bombs.iter_mut().find(|slot| slot.is_none()) {
            *slot = Some(bomb);
        }
    }

    // takes a bite out of a shield. true when something was there
    fn chip(&mut self, x: i32, y: i32) -> bool {
        for (i, shield) in self.shields.iter_mut().enumerate() {
            let (dx, dy) = (x - shield_x(i), y - SHIELDS_Y);
            if !(0..16).contains(&dx) || !(0..10).contains(&dy) {
                continue;
            }
            if shield[dy as usize] & 0x8000 >> dx == 0 {
                return false;
            }
            for (row, bits) in shield.iter_mut().enumerate() {
                let reach = 3 - (row as i32 - dy).abs();
                for bite in dx - reach..=dx + reach {
                    if reach >= 0 && (0..16).contains(&bite) {
                        *bits &= !(0x8000 >> bite);
                    }
                }
            }
            return true;
        }
        false
    }

    fn shoot(&mut self) {
        if self.shot.is_none() && self.core.held & (BUTTON_1 | BUTTON_2 | UP) != 0 {
            self.shot = Some((self.ship + 3, SHIP_Y - 4));
            beep(900, 300, 9, 35, PULSE);
        }
        let Some((x, mut y)) = self.shot else { return };
        for _ in 0..4 {
            y -= 1;
            if y < 15 || self.chip(x, y) {
                self.shot = None;
                return;
            }
            let (dx, dy) = (x - self.x, y - self.y);
            let (column, row) = (dx.div_euclid(GAP_X), dy.div_euclid(GAP_Y));
            let inside = dx.rem_euclid(GAP_X) < 8 && dy.rem_euclid(GAP_Y) < 8;
            if inside
                && (0..COLUMNS).contains(&column)
                && (0..ROWS).contains(&row)
                && self.aliens[row as usize] & 1 << column != 0
            {
                self.aliens[row as usize] &= !(1 << column);
                self.core.score += (ROWS - row) as u32 * 10;
                self.burst = (self.x + column * GAP_X, self.y + row * GAP_Y, 12);
                self.shot = None;
                beep(400, 80, 12, 45, NOISE);
                return;
            }
        }
        self.shot = Some((x, y));
    }

    fn fall(&mut self) {
        for i in 0..BOMBS {
            let Some((x, y)) = self.bombs[i] else { continue };
            // every other frame an extra pixel, 1.5 a frame
            let y = y + 1 + (self.core.frame & 1) as i32;
            let hit = self.safe == 0
                && y + 3 >= SHIP_Y
                && y < SHIP_Y + 6
                && x >= self.ship
                && x < self.ship + 7;
            if hit {
                self.lives -= 1;
                self.safe = 90;
                self.bombs = [None; BOMBS];
                self.burst = (self.ship, SHIP_Y - 1, 20);
                beep(300, 40, 30, 60, NOISE);
                if self.lives == 0 {
                    self.core.over();
                }
                return;
            }
            let gone = y > SIZE || self.chip(x, y + 3) || self.chip(x, y + 2);
            self.bombs[i] = if gone { None } else { Some((x, y)) };
        }
    }

    fn play(&mut self) {
        if self.core.held & LEFT != 0 {
            self.ship -= 2;
        }
        if self.core.held & RIGHT != 0 {
            self.ship += 2;
        }
        self.ship = self.ship.clamp(2, SIZE - 9);
        self.safe = self.safe.saturating_sub(1);
        self.shoot();
        self.drop_bomb();
        self.fall();
        if self.core.phase == Phase::Playing {
            self.march();
        }
        if self.alive() == 0 {
            beep(392, 784, 24, 50, PULSE);
            self.next_wave();
        }
    }

    fn draw(&self) {
        // stars, always the same ones
        for i in 0..40 {
            let y = (i * 53 + self.core.frame as i32 / (2 + i % 3)) % 146 + 14;
            pixel(i * 37 % SIZE, y, 1);
        }
        for row in 0..ROWS {
            let kind = [0, 1, 1, 2][row as usize];
            let color = [3, 2, 2, 1][row as usize];
            for column in 0..COLUMNS {
                if self.aliens[row as usize] & 1 << column != 0 {
                    sprite(
                        self.x + column * GAP_X,
                        self.y + row * GAP_Y,
                        &ALIENS[kind][self.step as usize % 2],
                        color,
                    );
                }
            }
        }
        for (i, shield) in self.shields.iter().enumerate() {
            for (dy, bits) in shield.iter().enumerate() {
                for dx in 0..16 {
                    if bits & 0x8000 >> dx != 0 {
                        pixel(shield_x(i) + dx, SHIELDS_Y + dy as i32, 2);
                    }
                }
            }
        }
        if self.safe / 6 % 2 == 0 {
            sprite(self.ship, SHIP_Y, &SHIP, 3);
        }
        if let Some((x, y)) = self.shot {
            rect(x, y, 1, 4, 3);
        }
        for (x, y) in self.bombs.iter().flatten() {
            let side = (y / 3) % 2;
            rect(x + side, *y, 1, 2, 3);
            rect(x + 1 - side, y + 2, 1, 2, 3);
        }
        if self.burst.2 > 0 {
            sprite(self.burst.0, self.burst.1, &BURST, 3);
        }
        self.core.hud(b"INVADERS", b"A TO START");
        if self.core.phase == Phase::Playing {
            for life in 0..self.lives as i32 {
                sprite(56 + life * 10, 3, &SHIP, 3);
            }
        }
        rect(0, 13, SIZE, 1, 2);
        rect(0, 156, SIZE, 1, 1);
    }
}

fn shield_x(index: usize) -> i32 {
    15 + index as i32 * 38
}

#[no_mangle]
extern "C" fn start() {
    GAME.get().core.load([0x08070f, 0x7a4fd0, 0x3ddc97, 0xf4f1ff]);
}

#[no_mangle]
extern "C" fn update() {
    let game = GAME.get();
    if game.core.tick() {
        game.lives = 3;
        game.safe = 60;
        game.wave = 0;
        game.next_wave();
    }
    game.burst.2 = game.burst.2.saturating_sub(1);
    if game.core.phase == Phase::Playing {
        game.play();
    }
    game.draw();
}

#[no_mangle]
extern "C" fn score() -> u32 {
    GAME.get().core.score
}
