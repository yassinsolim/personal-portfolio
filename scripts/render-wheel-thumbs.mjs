// usage: node scripts/render-wheel-thumbs.mjs --url http://localhost:8080/ [carId ...]
// the garage's rim pictures: each car's own front left wheel under the garage
// lights, saved as static/images/wheels/<id>.webp. drawn from the wheel the
// rim swap copies, so the spokes, dish and finish are the ones that go on.
// needs a running build (npm run build, then serve build/). CHROME_PATH picks
// the browser, else playwright's own
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import sharp from 'sharp';
import ts from 'typescript';

const args = process.argv.slice(2);
const flag = args.indexOf('--url');
const url = flag >= 0 ? args.splice(flag, 2)[1] : 'http://localhost:8080/';
const SIZE = 192;
const OUT = 'static/images/wheels';

const source = await fs.readFile(new URL('../src/Application/carOptions.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { carOptions } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const cars = carOptions.map((car) => car.id).filter((id) => !args.length || args.includes(id));

const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 720, height: 720 } });
await page.addInitScript((first) => {
    localStorage.setItem('yassinverse:car', first);
    localStorage.setItem('yassinverse:renderMode', 'quality');
    for (const key of Object.keys(localStorage)) if (key.startsWith('yassinverse:garage')) localStorage.removeItem(key);
}, cars[0]);
await page.goto(`${url}?raceDebug=1&raceTier=high`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => performance.getEntriesByName('loader:os').length > 0, null, { timeout: 180000 });
await page.waitForSelector('.garage-launch', { timeout: 60000 });
await page.waitForTimeout(1500);
await page.locator('.garage-launch').click();
await page.waitForFunction(() => window.Application.world.raceManager?.garageStash, null, { timeout: 180000 });
await fs.mkdir(OUT, { recursive: true });

// written at the end: a dev server reloads the page when static/ changes
const pictures = new Map();
for (const id of cars) {
    await page.evaluate((car) => {
        const select = document.querySelector('#car-switcher');
        select.value = car;
        select.dispatchEvent(new Event('change', { bubbles: true }));
    }, id);
    await page.waitForFunction(
        (car) => {
            const vehicle = window.Application.world.raceManager.vehicle;
            return vehicle.currentCarId === car && vehicle.carModel === vehicle.cachedModels.get(car);
        },
        id,
        { timeout: 180000 }
    );
    const shot = await page.evaluate(() => {
        const { world, scene, camera, renderer } = window.Application;
        const { vehicle } = world.raceManager;
        const model = vehicle.carModel;
        const frame = model.parent;
        vehicle.setGarage({ ...vehicle.look }, vehicle.tune, false);
        scene.updateMatrixWorld(true);
        const LAYER = 7;
        const Box = world.raceTransition.pickBox.constructor;
        const toCar = frame.matrixWorld.clone().invert();
        // the wheel's middle and radius in the car's frame, front left. one node
        // can hold a whole axle, so only vertices on the left count
        let best = null;
        for (const { objectName } of model.userData.raceWheelMeta) {
            const root = model.getObjectByName(objectName);
            const meshes = [];
            root.traverse((child) => {
                if (child.isMesh && child.visible && child.userData.garagePart !== 'brake') meshes.push(child);
            });
            const box = new Box();
            const v = camera.instance.position.clone();
            meshes.forEach((mesh) => {
                const at = mesh.geometry.attributes.position;
                const matrix = toCar.clone().multiply(mesh.matrixWorld);
                for (let i = 0; i < at.count; i++) {
                    v.fromBufferAttribute(at, i).applyMatrix4(matrix);
                    if (v.x > 0.2) box.expandByPoint(v);
                }
            });
            if (box.isEmpty()) continue;
            const middle = box.getCenter(v.clone());
            if (middle.z > 0 && (!best || middle.z > best.middle.z))
                best = { meshes, middle, face: box.max.x, back: box.min.x, radius: (box.max.y - box.min.y) / 2 };
        }
        best.meshes.forEach((mesh) => mesh.layers.enable(LAYER));
        // the garage's lights, and a soft one from the viewer so dark rims read
        const lights = [];
        let sample = null;
        scene.traverse((node) => {
            if (!node.isLight) return;
            lights.push([node, node.castShadow]);
            node.layers.enable(LAYER);
            node.castShadow = false;
            if (node.isDirectionalLight || node.isSpotLight) sample = sample || node;
        });
        const cam = camera.instance.clone();
        // the garage shifts its view aside for the panel
        cam.clearViewOffset();
        cam.layers.set(LAYER);
        cam.fov = 16;
        cam.aspect = 1;
        const yaw = 0.4;
        const reach = (best.radius * 1.14) / Math.tan((cam.fov * Math.PI) / 360);
        const hub = cam.position.clone().set(best.face - 0.1, best.middle.y, best.middle.z);
        const place = (ahead, up, away) =>
            frame.localToWorld(
                cam.position.clone().set(hub.x + Math.cos(ahead) * away, hub.y + up, hub.z + Math.sin(ahead) * away)
            );
        const target = frame.localToWorld(hub.clone());
        cam.position.copy(place(yaw, 0.12, reach));
        cam.near = reach * 0.5;
        // ends inside this wheel's back, before the other side of the car
        cam.far = reach + (best.face - best.back) + 0.35;
        cam.updateProjectionMatrix();
        cam.lookAt(target);
        cam.updateMatrixWorld(true);
        const key = sample.clone();
        key.layers.enable(LAYER);
        key.castShadow = false;
        key.intensity = sample.isSpotLight ? sample.intensity * 1.4 : 2.4;
        key.position.copy(place(0.9, 1.6, 2.4));
        const aim = key.target.clone();
        aim.position.copy(target);
        aim.updateMatrixWorld(true);
        key.target = aim;
        scene.add(key);
        key.updateMatrixWorld(true);
        const { background, fog } = scene;
        const gl = renderer.instance;
        const size = gl.getSize({ x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; } });
        const ratio = gl.getPixelRatio();
        const clear = gl.getClearColor(key.color.clone());
        const alpha = gl.getClearAlpha();
        const exposure = gl.toneMappingExposure;
        scene.background = null;
        scene.fog = null;
        gl.setPixelRatio(1);
        gl.setSize(768, 768, false);
        gl.setClearColor(0x4a505b, 1);
        gl.toneMappingExposure = exposure * 1.35;
        gl.setRenderTarget(null);
        gl.clear();
        gl.render(scene, cam);
        const picture = gl.domElement.toDataURL('image/png');
        gl.toneMappingExposure = exposure;
        gl.setClearColor(clear, alpha);
        gl.setPixelRatio(ratio);
        gl.setSize(size.x, size.y, false);
        scene.background = background;
        scene.fog = fog;
        key.removeFromParent();
        best.meshes.forEach((mesh) => mesh.layers.disable(LAYER));
        lights.forEach(([light, cast]) => {
            light.layers.disable(LAYER);
            light.castShadow = cast;
        });
        return picture;
    });
    const picture = await sharp(Buffer.from(shot.split(',')[1], 'base64'))
        .resize(SIZE, SIZE)
        .webp({ quality: 80 })
        .toBuffer();
    pictures.set(path.join(OUT, `${id}.webp`), picture);
}
for (const [out, picture] of pictures) {
    await fs.writeFile(out, picture);
    console.log(`${out} ${(picture.length / 1024).toFixed(1)} KB`);
}
await browser.close();
