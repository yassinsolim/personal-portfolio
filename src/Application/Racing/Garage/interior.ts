// which parts of each car's cabin are upholstery (leather, alcantara, cloth and
// the soft trim), and how to recolour them. a car or material that isn't here
// keeps its factory look: screens, gauges, glass, stitching, badges, belts and
// exterior parts are never listed. most cars have materials of their own for
// the seats, some share a palette with the engine bay (told apart by mesh
// name), and some paint the whole cabin off one atlas, where only the plain
// swatches the leather points at change
import * as THREE from 'three';

// a rectangle of the texture: u0, v0, u1, v1 (v down, as in the file)
type Cell = readonly [number, number, number, number];

export type Upholstery = {
    material: RegExp;
    // only on these meshes, when the exterior uses the same material
    mesh?: RegExp;
    // the texture's usual sRGB grey where it's plain, which takes the picked
    // color as it is: lighter grain comes out lighter, seams darker
    tone?: number;
    // recolour only these parts of the texture
    cells?: Cell[];
    // recolour only neutral texels in this sRGB range, which leaves the
    // icons, red accents, screens and white print
    greys?: readonly [number, number];
    // one more swatch of the same texture, for leather in a second color
    accent?: { cell: Cell; tone: number };
};

// what an atlas or palette's dark leathers and plastics span
const DARK = [28, 76] as const;

const CABINS: Record<string, Upholstery[]> = {
    'amg-one': [
        // the engine and the front end use the same palette
        { material: /^AMGMAT_Details_MAT_016$/, mesh: /SM_Interior/, tone: 60, greys: DARK },
        {
            material: /^AMGMAT_Details_INT1$/,
            tone: 62,
            greys: [40, 80],
            cells: [
                [0.013, 0, 0.975, 0.113],
                [0.838, 0.35, 1, 0.463],
                [0.013, 0.338, 0.287, 0.425],
                [0.7, 0.338, 0.813, 0.388],
            ],
        },
        { material: /^AMGMAT_Details_Add_02$/, tone: 65, greys: [45, 85] },
    ],
    'bmw-e92-m3': [
        { material: /^e92_leather(_paintable)?$/, tone: 22 },
        { material: /^e92_plastic_interior_paintable$/, tone: 22 },
        { material: /^e92_trim$/, tone: 57 },
    ],
    'amg-c63-507': [
        { material: /InteriorA_Material1$/, greys: DARK, cells: [[0.858, 0.145, 0.965, 0.2]] },
    ],
    'amg-c63s-coupe': [
        {
            material: /^c63MAT_Details_MAT1$/,
            // the door cards, not the mirrors and handles on the outside
            mesh: /SM_Interior|D_Body_\d|ANC_SteeringWheel|ANC_Door_L_(1[89]|2\d|3[01])|ANC_Door_R_(19|2\d|3[0-2])/,
            greys: DARK,
            // the red seat inserts
            accent: { cell: [0.27, 0.315, 0.35, 0.385], tone: 143 },
        },
    ],
    'amg-c43-coupe': [
        {
            material: /^c43MAT_Details_MAT1$/,
            mesh: /SM_Interior|D_Body_\d|ANC_SteeringWheel|ANC_Door_L_(1[89]|2\d|3[01])|ANC_Door_R_(19|2\d|3[0-2])/,
            greys: DARK,
        },
        // the brown leather of the front seats
        { material: /^c43MAT_Seat_Leather$/ },
    ],
    'bmw-f82-m4': [
        { material: /^ARm4_(color_interior|INTER_tcz|alcnt)$/ },
    ],
    'bmw-f90-m5-competition': [
        {
            material: /^bMAT_Details_MAT1$/,
            mesh: /SM_Interior|D_Body_\d|ANC_SteeringWheel|ANC_Door_L_(3[1-9]|40)|ANC_Door_R_(29|3[0-8])/,
            greys: DARK,
        },
        {
            material: /^bMAT_Details_INT1$/,
            tone: 66,
            greys: [45, 90],
            cells: [
                [0.013, 0, 0.525, 0.037],
                [0.825, 0.063, 0.925, 0.138],
                [0.838, 0.7, 0.9, 0.787],
            ],
        },
    ],
    'bmw-m8-competition-coupe': [
        { material: /Interior(Tilling)?ColourZoneA_Material1$/ },
        {
            material: /InteriorA_Material1$/,
            greys: DARK,
            cells: [
                [0, 0.195, 0.04, 0.23],
                [0.045, 0.195, 0.082, 0.23],
                [0.16, 0.195, 0.235, 0.23],
                [0.24, 0.155, 0.34, 0.195],
            ],
        },
    ],
    'mercedes-gt63s-edition-one': [
        { material: /^(Leather Black|Leather Perforated|Alcantara Black)$/ },
    ],
    'toyota-crown-platinum': [
        // every black part of the car is one material, this mesh is the cabin
        { material: /^black$/, mesh: /^284_black_0/ },
    ],
    'lamborghini-huracan': [
        { material: /InteriorTillingA_Material$/, tone: 68 },
        {
            material: /InteriorA_Material$/,
            greys: DARK,
            cells: [
                [0.013, 0.12, 0.24, 0.165],
                [0.32, 0.11, 0.38, 0.155],
                [0.485, 0.12, 0.54, 0.19],
            ],
        },
    ],
    'lamborghini-aventador-s': [
        {
            material: /^LamboM_Interior_SetS_Max1$/,
            tone: 36,
            greys: [26, 60],
            cells: [[0.755, 0, 0.965, 0.028]],
        },
    ],
    'ferrari-laferrari': [
        { material: /^Details_MAT$/, mesh: /SM_Interior/, tone: 38, greys: [26, 76] },
        // the red leather: a corner of the badge's background and the strip
        // above it, which the dash band and the console use
        { material: /^Details_INT$/, tone: 79, cells: [[0.585, 0.61, 0.615, 0.64], [0.75, 0.388, 0.88, 0.418]] },
    ],
    'ferrari-sf90-stradale': [
        { material: /InteriorTillingA_Material$/, tone: 36 },
        {
            material: /InteriorA_Material$/,
            greys: DARK,
            cells: [[0.05, 0.95, 0.43, 1], [0.728, 0.95, 0.8, 1]],
        },
    ],
    'mclaren-p1': [
        { material: /^INT_Skin_A$/, tone: 71 },
        { material: /^INT_Velvet$/, tone: 147 },
    ],
    'mclaren-senna': [
        {
            material: /InteriorB_Material1$/,
            greys: DARK,
            cells: [
                // the swatches left of it are the center screen
                [0.078, 0, 0.115, 0.045],
                [0.16, 0, 0.36, 0.045],
                [0, 0.85, 1, 0.885],
            ],
        },
    ],
    'porsche-918-spyder': [
        {
            material: /InteriorA_Material1$/,
            greys: DARK,
            // between them are the center screen and the metal
            cells: [
                [0.87, 0.82, 0.895, 0.875],
                [0.92, 0.825, 1, 0.9],
            ],
        },
    ],
    'bugatti-chiron-super-sport': [
        { material: /^CUERO$/ },
        { material: /InteriorB_Material1$/, greys: DARK, cells: [[0.735, 0.695, 0.875, 0.74]] },
    ],
    'koenigsegg-jesko': [
        { material: /^Tela_Int$/ },
        {
            // the wheels and lights have a 'material' of their own
            material: /^material$/,
            mesh: /LOD_A_INT(?!.*EMISSIVE)/,
            tone: 206,
            cells: [
                [0.82, 0, 0.88, 0.04],
                [0.882, 0, 0.918, 0.045],
            ],
        },
    ],
    'pagani-huayra': [
        { material: /^PAG_HUAYRA_(LEATHER|COCKPIT_FRESNEL)$/ },
    ],
    'aston-martin-valkyrie': [
        // int_color is the harness
        { material: /^alcantara$/ },
    ],
    'toyota-supra-mk4': [
        { material: /^InteriorColour1A$/ },
        {
            material: /^InteriorA$/,
            greys: DARK,
            cells: [
                [0.045, 0.96, 0.2, 1],
                [0.236, 0.96, 0.285, 1],
                [0.32, 0.96, 0.355, 1],
                [0.68, 0.96, 0.72, 1],
            ],
        },
    ],
};

// whatever a car calls it, these are never upholstery
const KEEP =
    /display|screen|gauge|needle|lcd|glass|window|win_int|decal|symbol|badge|emblem|hazard|affalterbach|plate|stitch|seam|cucitur|belt|mirror|chrome|carpaint|tire|brake|calip|emis/i;
// a car with no entry of its own: only what says it's upholstery
const PLAIN_NAMES: Upholstery = { material: /leather|alcantara|suede|upholster/i };

export const upholsteryOf = (
    carId: string,
    material: string,
    mesh: string
): Upholstery | null => {
    if (!material || KEEP.test(material)) return null;
    const listed = Object.prototype.hasOwnProperty.call(CABINS, carId);
    const cabin = listed ? CABINS[carId] : [PLAIN_NAMES];
    return (
        cabin.find((part) => part.material.test(material) && (!part.mesh || part.mesh.test(mesh))) ||
        null
    );
};

export const INTERIOR_CARS = Object.keys(CABINS);

// leather isn't metal and doesn't shine: some exports give the whole atlas a
// metalness or a gloss, which would leave a bright color dark, or white where
// the sun hits it
const METALNESS = 0.08;
const ROUGHNESS = 0.74;
const PHONG_REFLECTIVITY = 0.03;
const PHONG_SPECULAR = 0.05;
const PHONG_SHININESS = 6;
const DEFAULT_TONE = 44;
// under 1 lifts the dark grain and shading: a seam that disappears in black
// leather would be a black stripe on ivory
const SHADE = 0.6;
const LUMA = [0.2126, 0.7152, 0.0722] as const;
const linear = (grey: number) => new THREE.Color().setRGB(grey / 255, 0, 0, THREE.SRGBColorSpace).r;
const glsl = (value: number) => value.toFixed(6);
const inside = (cell: Cell) => {
    const [u0, v0, u1, v1] = cell.map(glsl);
    return `( cabinUv.x >= ${u0} && cabinUv.y >= ${v0} && cabinUv.x <= ${u1} && cabinUv.y <= ${v1} )`;
};

// the picked color takes the texture's place, times how much lighter or darker
// than its plain tone each texel is. the factory color is written into the
// program rather than kept in a uniform, so a new pick only moves the diffuse
// color and never compiles
const program = (part: Upholstery, stock: THREE.Color) => {
    const cells = (part.cells || []).map(inside).join(' || ');
    const [low, high] = part.greys || [];
    const luma = `vec3( ${LUMA.map(glsl).join(', ')} )`;
    const map = /* glsl */ `
    float cabinMask = 0.0;
#ifdef USE_MAP
    {
        vec4 cabinTexel = texture2D( map, vMapUv );
        vec2 cabinUv = fract( vMapUv );
        float cabinLuma = dot( cabinTexel.rgb, ${luma} );
        float cabinHigh = max( cabinTexel.r, max( cabinTexel.g, cabinTexel.b ) );
        float cabinLow = min( cabinTexel.r, min( cabinTexel.g, cabinTexel.b ) );
        cabinMask = ${cells ? `( ${cells} ) ? 1.0 : 0.0` : '1.0'};
        ${
            low === undefined || high === undefined
                ? ''
                : `if ( cabinHigh - cabinLow > 0.5 * cabinHigh + 0.004 || cabinLuma < ${glsl(linear(low))} || cabinLuma > ${glsl(linear(high))} ) cabinMask = 0.0;`
        }
        float cabinTone = ${glsl(linear(part.tone ?? DEFAULT_TONE))};${
            part.accent
                ? `
        if ( ${inside(part.accent.cell)} ) {
            cabinMask = 1.0;
            cabinTone = ${glsl(linear(part.accent.tone))};
        }`
                : ''
        }
        float cabinShade = cabinLuma / cabinTone;
        cabinShade = cabinShade < 1.0 ? pow( cabinShade, ${glsl(SHADE)} ) : 1.0 + 0.3 * ( 1.0 - exp( 1.0 - cabinShade ) );
        vec3 cabinStock = cabinTexel.rgb * vec3( ${[stock.r, stock.g, stock.b].map(glsl).join(', ')} );
        diffuseColor.rgb = mix( cabinStock, min( diffuseColor.rgb * cabinShade, vec3( 1.0 ) ), cabinMask );
        diffuseColor.a *= cabinTexel.a;
    }
#endif
`;
    return {
        key: `garage-interior|${map}`,
        compile: (shader: { fragmentShader: string }) => {
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <map_fragment>', map)
                // some cars bake shading in the vertex colors, tinted by the
                // factory leather: keep how dark it is, not its color
                .replace(
                    '#include <color_fragment>',
                    `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
    diffuseColor *= vec4( mix( vColor.rgb, vec3( pow( max( dot( vColor.rgb, ${luma} ), 0.0 ), ${glsl(SHADE)} ) ), cabinMask ), vColor.a );
#endif`
                )
                .replace(
                    '#include <roughnessmap_fragment>',
                    `#include <roughnessmap_fragment>
    roughnessFactor = mix( roughnessFactor, max( roughnessFactor, ${glsl(ROUGHNESS)} ), cabinMask );`
                )
                .replace(
                    '#include <metalnessmap_fragment>',
                    `#include <metalnessmap_fragment>
    metalnessFactor = mix( metalnessFactor, min( metalnessFactor, ${glsl(METALNESS)} ), cabinMask );`
                );
        },
    };
};

type CabinMaterial = THREE.MeshStandardMaterial | THREE.MeshPhongMaterial;

// the weak tier's cheap sky reflection and highlights make leather look like
// wet plastic, and wash a picked color out
export const matte = (material: THREE.MeshPhongMaterial) => {
    material.reflectivity = Math.min(material.reflectivity, PHONG_REFLECTIVITY);
    material.shininess = Math.min(material.shininess, PHONG_SHININESS);
    material.specular.setScalar(PHONG_SPECULAR);
};

// null puts the factory program back; the caller restores the color and the
// rest. material has to be this model's own copy, at its factory values
export const tintInterior = (material: CabinMaterial, part: Upholstery, hex: string | null) => {
    if (hex && material.map) {
        const { key, compile } = program(part, material.color);
        material.onBeforeCompile = compile;
        material.customProgramCacheKey = () => key;
    } else {
        material.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
        material.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey;
        // a plain color has no grain to keep, the pick is what shows
        if (hex && 'metalness' in material) {
            material.metalness = Math.min(material.metalness, METALNESS);
            material.roughness = Math.max(material.roughness, ROUGHNESS);
        }
    }
    if (hex) {
        material.color.set(hex);
        // leather has no lacquer over it
        if ('clearcoat' in material) material.clearcoat = 0;
        if (material instanceof THREE.MeshPhongMaterial) matte(material);
    }
    material.needsUpdate = true;
};
