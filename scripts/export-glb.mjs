// npm run export:glb: the dev server with the scene export turned on. set here
// rather than in package.json, where EXPORT_SCENE=1 in front of a command
// isn't a command to windows' shell
import { spawnSync } from 'node:child_process';

const { status } = spawnSync('npm run dev', {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, EXPORT_SCENE: '1' },
});
process.exitCode = status ?? 1;
