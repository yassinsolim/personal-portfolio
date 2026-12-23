// the ids in src/Application/carOptions.ts, so a script that runs over every
// car keeps up with the garage

import fs from 'node:fs';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../../src/Application/carOptions.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { carOptions } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

export const allCarIds = carOptions.map((car) => car.id);

// the cars asked for on the command line, or every car
export const pickCars = (wanted) => {
    const unknown = wanted.filter((id) => !allCarIds.includes(id));
    if (unknown.length) {
        throw new Error(`unknown car: ${unknown.join(', ')}. the cars are ${allCarIds.join(', ')}`);
    }
    return wanted.length ? wanted : allCarIds;
};
