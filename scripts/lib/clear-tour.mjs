// --out can be any folder, so an old tour is removed by name and the rest stays

import fs from 'node:fs';
import path from 'node:path';

const TOUR_FILE = /^(tour\.(webm|mp4)|\d\d_\w+\.png)$/;

export const clearTour = (dir) => {
    fs.mkdirSync(dir, { recursive: true });
    for (const file of fs.readdirSync(dir)) {
        if (TOUR_FILE.test(file)) fs.rmSync(path.join(dir, file));
    }
};
