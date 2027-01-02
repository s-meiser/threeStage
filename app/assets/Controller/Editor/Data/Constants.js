/** Project & document metadata constants. */
export const PROJECT_FILE = 'project.json';
export const SCENE_ID = 'empty-scene';
export const PROJECT_FORMAT = 'empty-project';
export const MULTI_SCENE_PROJECT_FORMAT = 'threestage-project';
export const SUPPORTED_PROJECT_FORMATS = [PROJECT_FORMAT, 'trail-project'];
export const LEGACY_CAMERA_FORMAT = 'scene-editor';
export const DOCUMENT_VERSION = 1;
export const TEMP_PROJECT_STORAGE_KEY = 'scene-editor:temp-project';

/** Asset paths. */
export const MODEL_DIRECTORY = '/build/models/';
export const HQ_MODEL_DIRECTORY = '/editor/models/hq/';
export const ASSET_CATALOG_URL = '/build/models/catalog.json';
export const TERRAIN_MATERIAL_CATALOG_URL = '/build/materials/terrain/catalog.json';
export const TEMPLATE_DIRECTORY = '/build/editor-templates/';

/** Camera & input control constants. */
export const PROJECTION_FIELDS = ['fov', 'aspect', 'near', 'far', 'zoom'];
export const PROJECTION_OVERRIDES = ['aspect', 'fov'];
export const CLIP_GAP = .001;
export const MOVEMENT_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE']);
export const MOVE_SPEED = 6;

export const DEFAULT_CAMERA_POSE = {
    position: [0, 8, 18],
    target: [0, 0, 0]
};

/** Terrain & Waldweg template constants. */
export const DEFAULT_TERRAIN = {
    width: 112,
    height: 112,
    widthSegments: 220,
    heightSegments: 220
};

export const DEFAULT_BACKGROUND_SCENE_COLORS = 0x7d7d7d;

export const DEFAULT_TERRAIN_MESH_MATERIAL = {
    color: 0x4a4a4a,
    roughness: 0.92,
    metalness: 0,
    wireframe: true
}

export const TERRAIN_LIMITS = {
    width: [.1, 2000],
    height: [.1, 2000],
    widthSegments: [1, 512, 1],
    heightSegments: [1, 512, 1]
};

export const TERRAIN_FIELD_LIMITS = {
    x: [-2000, 2000],
    z: [-2000, 2000],
    radius: [.1, 2000],
    strength: [-500, 500]
};

export const TERRAIN_GENERATORS = new Map([
    ['gaussianHill', {
        type: 'gaussianHill',
        label: 'Gauß-Hügel',
        defaults: {x: 0, z: 0, radius: 6, strength: 1.5}
    }]
]);

export const TERRAIN_BRUSH_LAYERS = new Map([
    ['trail', {id: 'trail', label: 'Waldweg (Steinig)', color: '#d8b68c'}],
    ['ground', {id: 'ground', label: 'Waldboden (Moos)', color: '#9ec98a'}],
    ['leaves', {id: 'leaves', label: 'Herbstlaub', color: '#e2a36b'}],
    ['erase', {id: 'erase', label: 'Neutral / Radieren', color: '#c4ccd6'}]
]);

export const GROUND_CENTER_Z = -29;
export const GROUND_TILE_SIZE = 2.8;

/** Scene state serialization allowlists. */
export const ENVIRONMENT_FIELDS = ['fog', 'background', 'exposure', 'shadows'];
export const OBJECT_FIELDS = ['name', 'visible', 'renderOrder', 'castShadow', 'receiveShadow'];
export const LIGHT_FIELDS = ['color', 'groundColor', 'intensity', 'distance', 'decay'];
export const SHADOW_FIELDS = ['intensity', 'bias', 'normalBias', 'radius'];
export const SCENE_MATERIAL_FIELDS = [
    'name', 'color', 'roughness', 'metalness', 'opacity', 'transparent', 'alphaTest',
    'wireframe', 'flatShading', 'depthTest', 'depthWrite', 'bumpScale',
    'emissive', 'emissiveIntensity', 'aoMapIntensity', 'normalScale'
];
export const UV_FIELDS = ['repeat', 'offset', 'center', 'rotation'];
export const MODEL_PREFIX = 'models/';

/** Object & material inspector constants. */
export const AXES_LOWER = ['x', 'y', 'z'];
export const AXES_UPPER = ['X', 'Y', 'Z'];
export const FLOAT_LIMIT = (2 - 2 ** -23) * 2 ** 127;
export const POSITION_LIMIT = FLOAT_LIMIT;

export const INSPECTOR_MATERIAL_FIELDS = [
    ['name', 'Materialname', 'text'],
    ['color', 'Farbe', 'color'],
    ['roughness', 'Rauheit', 'number', {min: 0, max: 1}],
    ['metalness', 'Metallanteil', 'number', {min: 0, max: 1}],
    ['opacity', 'Deckkraft', 'number', {min: 0, max: 1}],
    ['transparent', 'Transparenz', 'checkbox'],
    ['alphaTest', 'Alpha-Schwelle', 'number', {min: 0, max: 1}],
    ['wireframe', 'Drahtgitter', 'checkbox'],
    ['flatShading', 'Flache Schattierung', 'checkbox'],
    ['depthTest', 'Tiefentest', 'checkbox'],
    ['depthWrite', 'Tiefenwerte schreiben', 'checkbox'],
    ['bumpScale', 'Reliefstärke', 'number'],
    ['emissive', 'Leuchtfarbe', 'color'],
    ['emissiveIntensity', 'Leuchtstärke', 'number', {min: 0}]
];

export const TEXTURE_LABELS = {
    map: 'Farbtextur',
    bumpMap: 'Relieftextur',
    normalMap: 'Normalentextur',
    emissiveMap: 'Leuchttextur',
    roughnessMap: 'Rauheitstextur',
    metalnessMap: 'Metalltextur',
    aoMap: 'Umgebungsschatten-Textur',
    alphaMap: 'Alpha-Textur'
};

/** Placement & scatter constants. */
export const PLACEMENT_FORMAT = 'trail-placements';
export const GRASS_GROUP = 'grass';
export const STONE_ASSET = 'scatter-stone';

export const MATERIAL_NUMBERS = {
    roughness: [0, 1],
    metalness: [0, 1],
    opacity: [0, 1],
    alphaTest: [0, 1],
    emissiveIntensity: [0, Infinity]
};

export const MATERIAL_FLAGS = ['transparent', 'wireframe', 'flatShading', 'depthTest', 'depthWrite'];
export const TEXTURE_SLOTS = ['map', 'emissiveMap'];
export const IMAGE_DATA = /^data:image\/(?:png|jpeg|webp|avif|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

export const MATERIAL_LABELS = {
    roughness: 'Rauheit',
    metalness: 'Metallanteil',
    opacity: 'Deckkraft',
    alphaTest: 'Alpha-Schwelle',
    emissiveIntensity: 'Leuchtstärke',
    transparent: 'Transparenz',
    wireframe: 'Drahtgitter',
    flatShading: 'Flache Schattierung',
    depthTest: 'Tiefentest',
    depthWrite: 'Tiefenwerte schreiben'
};

/** Marker & modeling workspace constants. */
export const MARKER_PIN_SCALE = 1 / 62;
export const MARKER_BADGE_MAX_LENGTH = 8;
export const MARKER_TEXTURES = new Map([['none', 'Glatt'], ['brushed', 'Gebürstet']]);
export const MARKER_STYLE_LIMITS = {size: [.1, 6], roughness: [0, 1], glow: [0, 3]};

export const MARKER_STYLE = {
    size: 1,
    color: '#7b5424',
    texture: 'none',
    roughness: .85,
    emissive: '#ffbd66',
    glow: .45,
    castShadow: false,
    receiveShadow: false
};

export const OBJECT_TEMPLATES = new Map([
    ['marker', {label: 'Wegmarke', type: 'marker', name: 'Wegmarke', style: MARKER_STYLE}]
]);

/** Declarative runtime interaction actions for 3D objects and waypoints. */
export const INTERACTION_ACTIONS = new Map([
    ['section', 'Kapitel / Anker'],
    ['scene', 'Szene wechseln'],
    ['url', 'Link öffnen'],
    ['event', 'Benutzerdefiniertes Event']
]);

/** UI constants. */
export const STATUS_HIDE_DELAY_MS = 5000;
export const HOVER_OUTLINE_COLOR = '#ffbd66';
export const HISTORY_LIMIT = 50;

/** Keyframe animation workspace & runtime constants. */
export const ANIMATION_FORMAT = 'threestage-animation';
export const ANIMATION_VERSION = 1;
export const ANIMATION_EASING_MODES = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bezier', 'step'];
export const ANIMATION_EASING_LABELS = new Map([
    ['linear', 'Linear'],
    ['easeIn', 'Ease In'],
    ['easeOut', 'Ease Out'],
    ['easeInOut', 'Ease In / Out'],
    ['bezier', 'Cubic Bezier'],
    ['step', 'Sprung (Step)']
]);

/** Scripting workspace & runtime constants. */
export const SCRIPT_FORMAT = 'threestage-scripts';
export const SCRIPT_VERSION = 1;

export const SCRIPT_TEMPLATES = [
    {
        id: 'lifecycle',
        label: 'Leeres Lifecycle-Skript',
        description: 'Grundgerüst mit onStart, onUpdate und onClick',
        code: `// ThreeStage Lifecycle-Skript
// Verfügbar: ctx.scene, ctx.camera, ctx.target, ctx.state, ctx.ui,
// ctx.getObject(name), ctx.playAnimation(clip), ctx.switchScene(id), ctx.log(...)

function onStart(ctx) {
    ctx.log('Szene gestartet!');
}

function onUpdate(ctx, dt) {
    // Wird in jedem Frame ausgeführt (dt = Sekunden seit letztem Frame)
}

function onClick(ctx, hit) {
    if (hit?.name) {
        ctx.ui.toast('Angeklickt: ' + hit.name);
    }
}
`
    },
    {
        id: 'rotate-object',
        label: 'Objekt / Planet drehen',
        description: 'Kontinuierliche 3D-Rotation eines Zielobjekts in onUpdate',
        code: `// Dreht das gebundene Zielobjekt (oder das erste Modell der Szene) sanft um die Y-Achse
const SPEED_DEG_PER_SEC = 28;

function onStart(ctx) {
    ctx.state.rotTarget = ctx.target || ctx.listObjects()[0] || null;
    if (ctx.state.rotTarget) {
        ctx.log('Rotation aktiv für:', ctx.state.rotTarget.name);
    } else {
        ctx.warn('Kein Zielobjekt in der Szene gefunden.');
    }
}

function onUpdate(ctx, dt) {
    const obj = ctx.state.rotTarget;
    if (!obj) return;
    obj.rotation.y += THREE.MathUtils.degToRad(SPEED_DEG_PER_SEC * dt);
}
`
    },
    {
        id: 'click-scene-animation',
        label: 'Klick → Animation & Szene wechseln',
        description: 'Startet per Klick eine Animation oder wechselt in eine andere Szene',
        code: `// Reagiert auf 3D-Klicks und blendet einen schnellen Steuerungs-Button ein
function onStart(ctx) {
    ctx.ui.button({
        id: 'play-clip-btn',
        label: 'Animation starten',
        position: 'bottom-right',
        variant: 'primary',
        onClick: () => {
            const started = ctx.playAnimation();
            ctx.ui.toast(started ? 'Animation läuft!' : 'Keine Animations-Spuren vorhanden.');
        }
    });
}

function onClick(ctx, hit) {
    if (!hit?.object) return;
    ctx.ui.toast('Treffer: ' + hit.name);
    // Beispiel für Szenenwechsel bei Multi-Szenen-Projekten:
    // if (hit.name === 'Planet') ctx.switchScene('Planetenansicht');
}
`
    },
    {
        id: 'nova-celestial-hud',
        label: 'Nova Celestial: 4X-HUD & Infokarte',
        description: 'Ressourcen-Leiste oben, Runden-Menü unten & Klick-Infokarte über dem 3D-Canvas',
        code: `// Beispiel-HUD für ein 4X-Weltraumspiel (Nova Celestial) direkt über dem 3D-Canvas
function onStart(ctx) {
    ctx.state.turn = 1;
    ctx.state.credits = 1250;
    ctx.state.research = 42;

    const topBar = ctx.ui.bar({
        id: 'top-resources',
        position: 'top',
        items: [
            {id: 'title', label: 'Nova Celestial', variant: 'accent'},
            {id: 'turn', label: 'Runde', value: String(ctx.state.turn)},
            {id: 'credits', label: 'Credits', value: String(ctx.state.credits)},
            {id: 'research', label: 'Forschung', value: '+' + ctx.state.research}
        ]
    });

    ctx.ui.bar({
        id: 'bottom-menu',
        position: 'bottom',
        items: [
            {
                id: 'galaxie',
                label: 'Galaxie',
                onClick: () => ctx.ui.toast('Galaxiekarte aktiv')
            },
            {
                id: 'flotte',
                label: 'Flotte',
                onClick: () => ctx.ui.card({
                    id: 'fleet-card',
                    title: '1. Aufklärungsflotte',
                    subtitle: 'Orbit · Einsatzbereit',
                    position: 'right',
                    rows: [
                        {label: 'Schiffe', value: '3 Scouts, 1 Kolonieschiff'},
                        {label: 'Reichweite', value: '6 Parsec'}
                    ],
                    actions: [
                        {label: 'Animation starten', variant: 'primary', onClick: () => ctx.playAnimation()}
                    ]
                })
            },
            {
                id: 'next-turn',
                label: 'Nächste Runde ▶',
                variant: 'primary',
                onClick: () => {
                    ctx.state.turn += 1;
                    ctx.state.credits += 180;
                    topBar.setValue('turn', String(ctx.state.turn));
                    topBar.setValue('credits', String(ctx.state.credits));
                    ctx.ui.toast('Runde ' + ctx.state.turn + ' gestartet (+180 Credits)');
                }
            }
        ]
    });
}

function onClick(ctx, hit) {
    if (!hit?.object) return;
    ctx.ui.card({
        id: 'selection-card',
        title: hit.name || 'Sektor-Objekt',
        subtitle: 'Ausgewähltes 3D-Objekt',
        position: 'right',
        rows: [
            {label: 'Position X', value: hit.object.position.x.toFixed(1)},
            {label: 'Position Y', value: hit.object.position.y.toFixed(1)},
            {label: 'Position Z', value: hit.object.position.z.toFixed(1)}
        ]
    });
}
`
    }
];
