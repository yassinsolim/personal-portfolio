// what the four carts share. they use the WASM-4 memory map and calls
// (https://wasm4.org/docs/reference/memory): 160x160, four colors, 2 bits a
// pixel, one byte of buttons, 60 updates a second. the host side is
// src/Application/World/thor/WasmGame.ts
use core::cell::UnsafeCell;

const PALETTE: *mut [u32; 4] = 0x04 as *mut [u32; 4];
const GAMEPAD: *const u8 = 0x16 as *const u8;
const FRAMEBUFFER: *mut [u8; 6400] = 0xa0 as *mut [u8; 6400];

pub const SIZE: i32 = 160;
pub const BUTTON_1: u8 = 1;
pub const BUTTON_2: u8 = 2;
pub const LEFT: u8 = 16;
pub const RIGHT: u8 = 32;
pub const UP: u8 = 64;
pub const DOWN: u8 = 128;

mod host {
    #[link(wasm_import_module = "env")]
    extern "C" {
        pub fn tone(frequency: u32, duration: u32, volume: u32, flags: u32);
        pub fn diskr(dest: *mut u8, size: u32) -> u32;
        pub fn diskw(src: *const u8, size: u32) -> u32;
    }
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// a cart is one thread, called from one place
pub struct Global<T>(UnsafeCell<T>);
unsafe impl<T> Sync for Global<T> {}
impl<T> Global<T> {
    pub const fn new(value: T) -> Self {
        Global(UnsafeCell::new(value))
    }
    #[allow(clippy::mut_from_ref)]
    pub fn get(&self) -> &mut T {
        unsafe { &mut *self.0.get() }
    }
}

pub const PULSE: u32 = 0;
pub const TRIANGLE: u32 = 2;
pub const NOISE: u32 = 3;

pub fn beep(from: u32, to: u32, frames: u32, volume: u32, channel: u32) {
    // half held, half fading
    let half = frames / 2;
    unsafe { host::tone(from | to << 16, half | (frames - half) << 8, volume, channel) }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Phase {
    Ready,
    Playing,
    Over,
}

pub struct Core {
    pub phase: Phase,
    pub frame: u32,
    pub score: u32,
    pub best: u32,
    pub held: u8,
    pub pressed: u8,
    since: u32,
    seed: u32,
}

impl Core {
    pub const fn new() -> Self {
        Core {
            phase: Phase::Ready,
            frame: 0,
            score: 0,
            best: 0,
            held: 0,
            pressed: 0,
            since: 0,
            seed: 0x9e37_79b9,
        }
    }

    pub fn load(&mut self, palette: [u32; 4]) {
        let mut saved = [0u8; 4];
        unsafe {
            *PALETTE = palette;
            if host::diskr(saved.as_mut_ptr(), 4) == 4 {
                self.best = u32::from_le_bytes(saved);
            }
        }
    }

    // reads the buttons. true when a new round should start
    pub fn tick(&mut self) -> bool {
        let held = unsafe { GAMEPAD.read_volatile() };
        self.pressed = held & !self.held;
        self.held = held;
        self.frame = self.frame.wrapping_add(1);
        self.since += 1;
        if self.pressed != 0 {
            // when the player presses is the only chance a cart gets
            self.seed ^= self.frame.wrapping_mul(0x85eb_ca6b);
        }
        let start = match self.phase {
            Phase::Ready => self.pressed != 0,
            Phase::Over => self.since > 40 && self.pressed & (BUTTON_1 | BUTTON_2) != 0,
            Phase::Playing => false,
        };
        if start {
            self.score = 0;
            self.phase = Phase::Playing;
            self.since = 0;
        }
        start
    }

    pub fn over(&mut self) {
        self.phase = Phase::Over;
        self.since = 0;
        beep(300, 60, 40, 60, PULSE);
        if self.score > self.best {
            self.best = self.score;
            let saved = self.best.to_le_bytes();
            unsafe { host::diskw(saved.as_ptr(), 4) };
        }
    }

    pub fn random(&mut self, below: u32) -> u32 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        self.seed % below
    }

    // the score line, and what to press when no round is on
    pub fn hud(&self, title: &[u8], keys: &[u8]) {
        rect(0, 0, SIZE, 13, 1);
        number(4, 3, self.score, 3);
        let digits = count_digits(self.best);
        number(SIZE - 3 - digits * 6, 3, self.best, 2);
        text(SIZE - 30 - digits * 6, 3, b"BEST", 2);
        if self.phase == Phase::Playing {
            return;
        }
        rect(16, 56, 128, 50, 0);
        frame(16, 56, 128, 50, 2);
        let heading = if self.phase == Phase::Over { b"GAME OVER" } else { title };
        text((SIZE - heading.len() as i32 * 12 + 2) / 2, 64, heading, 3 | WIDE);
        let line: &[u8] = if self.phase == Phase::Over { b"A TO PLAY AGAIN" } else { keys };
        if self.frame / 30 % 2 == 0 {
            text((SIZE - line.len() as i32 * 6) / 2, 88, line, 2);
        }
    }
}

pub fn pixel(x: i32, y: i32, color: u8) {
    if !(0..SIZE).contains(&x) || !(0..SIZE).contains(&y) {
        return;
    }
    let shift = (x as u32 & 3) * 2;
    unsafe {
        let byte = &mut (*FRAMEBUFFER)[(y * SIZE + x) as usize >> 2];
        *byte = *byte & !(3 << shift) | (color & 3) << shift;
    }
}

pub fn rect(x: i32, y: i32, w: i32, h: i32, color: u8) {
    for py in y..y + h {
        for px in x..x + w {
            pixel(px, py, color);
        }
    }
}

pub fn frame(x: i32, y: i32, w: i32, h: i32, color: u8) {
    rect(x, y, w, 1, color);
    rect(x, y + h - 1, w, 1, color);
    rect(x, y, 1, h, color);
    rect(x + w - 1, y, 1, h, color);
}

// one bit a pixel, the top bit is the left one
pub fn sprite(x: i32, y: i32, rows: &[u8], color: u8) {
    for (dy, row) in rows.iter().enumerate() {
        for dx in 0..8 {
            if row & (0x80 >> dx) != 0 {
                pixel(x + dx, y + dy as i32, color);
            }
        }
    }
}

// added to a color: twice the size, or only twice the height
pub const WIDE: u8 = 0x10;
pub const TALL: u8 = 0x20;

pub fn text(x: i32, y: i32, line: &[u8], style: u8) {
    let sx = if style & WIDE != 0 { 2 } else { 1 };
    let sy = if style & (WIDE | TALL) != 0 { 2 } else { 1 };
    for (i, c) in line.iter().enumerate() {
        let index = c.wrapping_sub(b' ') as usize;
        let Some(glyph) = FONT.get(index) else { continue };
        for (dx, column) in glyph.iter().enumerate() {
            for dy in 0..7 {
                if column >> dy & 1 != 0 {
                    rect(
                        x + (i as i32 * 6 + dx as i32) * sx,
                        y + dy * sy,
                        sx,
                        sy,
                        style & 3,
                    );
                }
            }
        }
    }
}

pub fn count_digits(mut value: u32) -> i32 {
    let mut digits = 1;
    while value >= 10 {
        value /= 10;
        digits += 1;
    }
    digits
}

pub fn number(x: i32, y: i32, mut value: u32, style: u8) {
    let mut line = [b'0'; 10];
    let digits = count_digits(value) as usize;
    for i in (0..digits).rev() {
        line[i] = b'0' + (value % 10) as u8;
        value /= 10;
    }
    if let Some(shown) = line.get(..digits) {
        text(x, y, shown, style);
    }
}

// the usual 5x7 font, space to Z, a byte a column with the top pixel in bit 0
const FONT: [[u8; 5]; 59] = [
    [0x00, 0x00, 0x00, 0x00, 0x00],
    [0x00, 0x00, 0x5f, 0x00, 0x00],
    [0x00, 0x07, 0x00, 0x07, 0x00],
    [0x14, 0x7f, 0x14, 0x7f, 0x14],
    [0x24, 0x2a, 0x7f, 0x2a, 0x12],
    [0x23, 0x13, 0x08, 0x64, 0x62],
    [0x36, 0x49, 0x56, 0x20, 0x50],
    [0x00, 0x08, 0x07, 0x03, 0x00],
    [0x00, 0x1c, 0x22, 0x41, 0x00],
    [0x00, 0x41, 0x22, 0x1c, 0x00],
    [0x2a, 0x1c, 0x7f, 0x1c, 0x2a],
    [0x08, 0x08, 0x3e, 0x08, 0x08],
    [0x00, 0x40, 0x30, 0x00, 0x00],
    [0x08, 0x08, 0x08, 0x08, 0x08],
    [0x00, 0x00, 0x60, 0x60, 0x00],
    [0x20, 0x10, 0x08, 0x04, 0x02],
    [0x3e, 0x51, 0x49, 0x45, 0x3e],
    [0x00, 0x42, 0x7f, 0x40, 0x00],
    [0x72, 0x49, 0x49, 0x49, 0x46],
    [0x21, 0x41, 0x49, 0x4d, 0x33],
    [0x18, 0x14, 0x12, 0x7f, 0x10],
    [0x27, 0x45, 0x45, 0x45, 0x39],
    [0x3c, 0x4a, 0x49, 0x49, 0x31],
    [0x41, 0x21, 0x11, 0x09, 0x07],
    [0x36, 0x49, 0x49, 0x49, 0x36],
    [0x46, 0x49, 0x49, 0x29, 0x1e],
    [0x00, 0x00, 0x14, 0x00, 0x00],
    [0x00, 0x40, 0x34, 0x00, 0x00],
    [0x00, 0x08, 0x14, 0x22, 0x41],
    [0x14, 0x14, 0x14, 0x14, 0x14],
    [0x00, 0x41, 0x22, 0x14, 0x08],
    [0x02, 0x01, 0x59, 0x09, 0x06],
    [0x3e, 0x41, 0x5d, 0x59, 0x4e],
    [0x7c, 0x12, 0x11, 0x12, 0x7c],
    [0x7f, 0x49, 0x49, 0x49, 0x36],
    [0x3e, 0x41, 0x41, 0x41, 0x22],
    [0x7f, 0x41, 0x41, 0x41, 0x3e],
    [0x7f, 0x49, 0x49, 0x49, 0x41],
    [0x7f, 0x09, 0x09, 0x09, 0x01],
    [0x3e, 0x41, 0x41, 0x51, 0x73],
    [0x7f, 0x08, 0x08, 0x08, 0x7f],
    [0x00, 0x41, 0x7f, 0x41, 0x00],
    [0x20, 0x40, 0x41, 0x3f, 0x01],
    [0x7f, 0x08, 0x14, 0x22, 0x41],
    [0x7f, 0x40, 0x40, 0x40, 0x40],
    [0x7f, 0x02, 0x1c, 0x02, 0x7f],
    [0x7f, 0x04, 0x08, 0x10, 0x7f],
    [0x3e, 0x41, 0x41, 0x41, 0x3e],
    [0x7f, 0x09, 0x09, 0x09, 0x06],
    [0x3e, 0x41, 0x51, 0x21, 0x5e],
    [0x7f, 0x09, 0x19, 0x29, 0x46],
    [0x26, 0x49, 0x49, 0x49, 0x32],
    [0x03, 0x01, 0x7f, 0x01, 0x03],
    [0x3f, 0x40, 0x40, 0x40, 0x3f],
    [0x1f, 0x20, 0x40, 0x20, 0x1f],
    [0x3f, 0x40, 0x38, 0x40, 0x3f],
    [0x63, 0x14, 0x08, 0x14, 0x63],
    [0x03, 0x04, 0x78, 0x04, 0x03],
    [0x61, 0x59, 0x49, 0x4d, 0x43],
];
