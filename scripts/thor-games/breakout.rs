#![no_std]
#![no_main]
mod cart;
use cart::*;

const COLUMNS: i32 = 10;
const ROWS: i32 = 7;
const BRICK_W: i32 = 15;
const BRICK_H: i32 = 6;
const LEFT_EDGE: i32 = 5;
const BRICKS_TOP: i32 = 24;
const PADDLE_Y: i32 = 148;
const PADDLE_W: f32 = 28.0;
const BALL: f32 = 4.0;

struct Breakout {
    core: Core,
    bricks: [u16; ROWS as usize],
    paddle: f32,
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    speed: f32,
    stuck: bool,
    lives: u32,
    level: u32,
    // where the last bricks broke, fading out
    dust: [(i32, i32, u32); 4],
}

static GAME: Global<Breakout> = Global::new(Breakout {
    core: Core::new(),
    bricks: [0; ROWS as usize],
    paddle: 66.0,
    x: 78.0,
    y: 140.0,
    vx: 0.0,
    vy: 0.0,
    speed: 0.0,
    stuck: true,
    lives: 3,
    level: 0,
    dust: [(0, 0, 0); 4],
});

impl Breakout {
    fn next_level(&mut self) {
        self.level += 1;
        self.bricks = [(1 << COLUMNS) - 1; ROWS as usize];
        self.serve();
    }

    fn serve(&mut self) {
        self.stuck = true;
        self.speed = 1.5 + self.level as f32 * 0.2;
    }

    fn aim(&mut self, sideways: f32) {
        let sideways = sideways.clamp(-0.85, 0.85);
        self.vx = sideways * self.speed;
        // newton's square root, no_std has none and this is close to 1
        let square = 1.0 - sideways * sideways;
        let root = (0..4).fold(1.0, |root: f32, _| (root + square / root) / 2.0);
        self.vy = -root * self.speed;
    }

    // the brick under a point, if there is one
    fn brick_at(&self, x: f32, y: f32) -> Option<(usize, i32)> {
        let column = (x as i32 - LEFT_EDGE).div_euclid(BRICK_W);
        let row = (y as i32 - BRICKS_TOP).div_euclid(BRICK_H);
        if !(0..COLUMNS).contains(&column) || !(0..ROWS).contains(&row) {
            return None;
        }
        (self.bricks[row as usize] & 1 << column != 0).then_some((row as usize, column))
    }

    fn hit(&mut self, x: f32, y: f32) -> bool {
        let Some((row, column)) = self.brick_at(x, y) else { return false };
        self.bricks[row] &= !(1 << column);
        self.core.score += (ROWS as u32 - row as u32) * 5;
        self.speed = (self.speed + 0.012).min(3.4);
        self.dust.rotate_right(1);
        self.dust[0] = (
            LEFT_EDGE + column * BRICK_W,
            BRICKS_TOP + row as i32 * BRICK_H,
            10,
        );
        beep(700 - row as u32 * 50, 900 - row as u32 * 50, 5, 45, PULSE);
        true
    }

    fn fly(&mut self) {
        // half a pixel at a time would be too fine, twice an update is enough
        // for a ball this slow
        for _ in 0..2 {
            let half = BALL / 2.0;
            self.x += self.vx / 2.0;
            let side = if self.vx > 0.0 { self.x + BALL } else { self.x };
            if self.x < 0.0 || self.x > SIZE as f32 - BALL {
                self.x = self.x.clamp(0.0, SIZE as f32 - BALL);
                self.vx = -self.vx;
                beep(220, 220, 3, 25, TRIANGLE);
            } else if self.hit(side, self.y + half) {
                self.vx = -self.vx;
            }
            self.y += self.vy / 2.0;
            let end = if self.vy > 0.0 { self.y + BALL } else { self.y };
            if self.y < 14.0 {
                self.y = 14.0;
                self.vy = -self.vy;
                beep(220, 220, 3, 25, TRIANGLE);
            } else if self.hit(self.x + half, end) {
                self.vy = -self.vy;
            }
            let over_paddle = self.x + BALL > self.paddle && self.x < self.paddle + PADDLE_W;
            if self.vy > 0.0
                && over_paddle
                && self.y + BALL >= PADDLE_Y as f32
                && self.y < PADDLE_Y as f32 + 3.0
            {
                self.y = PADDLE_Y as f32 - BALL;
                let offset = self.x + half - self.paddle - PADDLE_W / 2.0;
                self.aim(offset / (PADDLE_W / 2.0) * 0.8);
                beep(330, 440, 5, 45, TRIANGLE);
            }
        }
        if self.y > SIZE as f32 {
            self.lives -= 1;
            if self.lives == 0 {
                self.core.over();
            } else {
                beep(200, 90, 20, 50, NOISE);
                self.serve();
            }
        }
        if self.bricks.iter().all(|row| *row == 0) {
            beep(523, 1046, 24, 50, PULSE);
            self.next_level();
        }
    }

    fn play(&mut self) {
        let mut push = 0.0;
        if self.core.held & LEFT != 0 {
            push -= 2.6;
        }
        if self.core.held & RIGHT != 0 {
            push += 2.6;
        }
        self.paddle = (self.paddle + push).clamp(0.0, SIZE as f32 - PADDLE_W);
        if self.stuck {
            self.x = self.paddle + PADDLE_W / 2.0 - BALL / 2.0;
            self.y = PADDLE_Y as f32 - BALL;
            if self.core.pressed & (BUTTON_1 | BUTTON_2 | UP) != 0 {
                self.stuck = false;
                self.aim(if push < 0.0 { -0.5 } else { 0.5 });
                beep(440, 660, 8, 45, TRIANGLE);
            }
        } else {
            self.fly();
        }
    }

    fn draw(&self) {
        for row in 0..ROWS {
            for column in 0..COLUMNS {
                if self.bricks[row as usize] & 1 << column == 0 {
                    continue;
                }
                let x = LEFT_EDGE + column * BRICK_W;
                let y = BRICKS_TOP + row * BRICK_H;
                let color = [3, 3, 2, 2, 2, 1, 1][row as usize];
                rect(x, y, BRICK_W - 1, BRICK_H - 1, color);
                // striped rows tell the three colors' rows apart
                if row % 2 == 1 {
                    for stripe in 0..3 {
                        rect(x + 3 + stripe * 4, y + 2, 1, 1, 0);
                    }
                }
            }
        }
        for (x, y, left) in self.dust {
            if left > 0 {
                frame(x, y, BRICK_W - 1, BRICK_H - 1, if left > 5 { 3 } else { 1 });
            }
        }
        let paddle = self.paddle as i32;
        rect(paddle + 1, PADDLE_Y, PADDLE_W as i32 - 2, 4, 3);
        rect(paddle, PADDLE_Y + 1, PADDLE_W as i32, 2, 3);
        rect(paddle + 8, PADDLE_Y + 1, PADDLE_W as i32 - 16, 2, 2);
        let (x, y) = (self.x as i32, self.y as i32);
        rect(x + 1, y, 2, 4, 3);
        rect(x, y + 1, 4, 2, 3);
        self.core.hud(b"BREAKOUT", b"A TO START");
        if self.core.phase == Phase::Playing {
            for life in 0..self.lives as i32 {
                rect(62 + life * 8, 5, 5, 3, 3);
            }
            if self.stuck {
                text(47, 100, b"A TO SERVE", 2);
            }
        }
        rect(0, 13, SIZE, 1, 2);
    }
}

#[no_mangle]
extern "C" fn start() {
    GAME.get().core.load([0x0a0b1c, 0x3b4a9c, 0x3fc1e8, 0xffd166]);
}

#[no_mangle]
extern "C" fn update() {
    let game = GAME.get();
    if game.core.tick() {
        game.lives = 3;
        game.level = 0;
        game.next_level();
        // the press that started the round doesn't serve too
        game.core.pressed = 0;
    }
    for dust in &mut game.dust {
        dust.2 = dust.2.saturating_sub(1);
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
