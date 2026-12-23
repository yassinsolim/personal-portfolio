// the scene export button: a failed export can be tried again, a done one
// isn't repeated
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { default: SceneExportController } = await import('../../src/Application/Utils/SceneExportController.ts');

test('the export runs again after a failure and stops after a success', async (t) => {
    t.mock.method(console, 'error', () => {});
    t.mock.method(console, 'info', () => {});
    globalThis.requestAnimationFrame = (step) => setTimeout(step, 0);
    globalThis.FileReader ??= class {
        readAsArrayBuffer(blob) {
            void blob.arrayBuffer().then((buffer) => {
                this.result = buffer;
                this.onloadend();
            });
        }
    };
    t.after(() => delete globalThis.requestAnimationFrame);

    let tries = 0;
    let broken = true;
    const scene = new THREE.Scene();
    const updateMatrixWorld = scene.updateMatrixWorld;
    scene.updateMatrixWorld = function (force) {
        if (broken) {
            tries++;
            throw new Error('not ready');
        }
        return updateMatrixWorld.call(this, force);
    };
    const controller = Object.create(SceneExportController.prototype);
    Object.assign(controller, {
        application: {
            scene,
            camera: { instance: new THREE.PerspectiveCamera() },
            sizes: { width: 1600, height: 900 },
        },
        hasExported: false,
        flags: { exportOnLoad: false, saveToDisk: false, downloadFile: false, showButton: true },
    });

    await controller.exportOnce('button');
    await controller.exportOnce('button');
    assert.equal(tries, 2);

    broken = false;
    await controller.exportOnce('button');
    const exports = () => console.info.mock.calls.filter((call) => /exported \d+ bytes/.test(call.arguments[0])).length;
    assert.equal(exports(), 1, String(console.error.mock.calls.at(-1)?.arguments[1]));
    await controller.exportOnce('button');
    assert.equal(exports(), 1);
});
