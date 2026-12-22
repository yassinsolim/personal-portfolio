// the browser for the playwright scripts: CHROME_PATH, else the newest chrome
// for testing playwright installed on a mac, else undefined, which has
// playwright use its own
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const findChromium = () => {
    if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
    const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
    if (!fs.existsSync(cache)) return undefined;
    return fs
        .readdirSync(cache)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
        .map((d) =>
            path.join(
                cache,
                d,
                'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
            )
        )
        .find((exe) => fs.existsSync(exe));
};
