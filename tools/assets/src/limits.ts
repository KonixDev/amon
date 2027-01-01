import { PIECES as SHARED_PIECES } from '@amon/shared/game'
import { PieceKind } from '@amon/shared/protocol'
import { ANIMALS, animalClips } from './animals.ts'
import { FIRST_PERSON, FIRST_PERSON_ARMS } from './firstperson/weapons.ts'
import { GUARD_RANKS } from './guards.ts'
import { PIECES } from './pieces.ts'
import { PEOPLE } from './player.ts'
import { REEMPLAZOS } from './reemplazos.ts'
import { ACANTILADOS_BASE, ACANTILADOS_VARIANTES, ARBOLES, ARBOLES_BASE, VARIANTES } from './variantes.ts'
import { WILD } from './wild.ts'
import { WORLD_ARMS, WORLD_DIR, WORLD_LIMITS, WORLD_PARTS_LIMIT } from './worldarms-list.ts'

export const MAX_FILE_BYTES = 9 * 1024 * 1024
/** Con el mundo 3, los eventos, el puesto y la primera persona animada eran ~258 MB; C-1739 sumó 18 reemplazos, 21 variantes de props y 7 árboles externos (266,4 MB medidos). */
export const MAX_TOTAL_BYTES = 280 * 1024 * 1024

export interface ModelSpec {
  /** Tope de triángulos por malla: LOD0, LOD1, LOD2. Con tapa, por nivel: cajón y tapa juntos. */
  limits: readonly number[]
  /** Se abre: la tapa va aparte en `LID0..2` y el nodo vacío `hinge` marca el eje. */
  lid?: boolean
  maxMaterials?: number
  /** Triángulos de las piezas sueltas, todas juntas. */
  looseLimit?: number
  impostor?: boolean
  clips?: readonly string[]
  /** Con qué script de Blender se arma (los de la etapa 2; ver `items.ts`). */
  script?: 'arms.py' | 'placeables.py' | 'security.py' | 'events.py'
  collider?: Collider
}

/** Media caja y centro del choque, en metros y en los ejes del juego. */
export interface Collider {
  hx: number
  hy: number
  hz: number
  center: { x: number; y: number; z: number }
}

const tree: ModelSpec = { limits: [40000, 7000, 1400], maxMaterials: 2, impostor: true }
/** Lo de las zonas áridas y la tundra: nada pesa más que el abedul. */
const dryTree: ModelSpec = { limits: [14100, 2050, 350], maxMaterials: 2, impostor: true }
const rock: ModelSpec = { limits: [16000, 3500, 700], maxMaterials: 1 }
const weapon: ModelSpec = { limits: [25000] }
const piece: ModelSpec = { limits: [3000, 1200, 500], maxMaterials: 2 }
/** Lo que va en la mano desde la etapa 2. */
const arm: ModelSpec = { limits: [25000, 5000, 1000], script: 'arms.py' }
/** Herramientas reemplazadas por originales de afuera (C-1739): misma caja y topes, sin script de Blender. */
const externalArm: ModelSpec = { limits: [25000, 5000, 1000], maxMaterials: 3 }

/** Comida y bebida: se mira de cerca al usarla y es chica. */
const food: ModelSpec = { limits: [9000, 2200, 500], script: 'arms.py' }

/** Recursos, munición y polvos: se los lleva en la mano, pero no se los usa de cerca. */
const handful: ModelSpec = { limits: [3600, 1000, 260], script: 'arms.py' }

const PLACED: readonly number[] = [3000, 1000, 300]
/** Cajas con tapa: por dentro también se miran. */
const LIDDED = { limits: [4200, 1500, 450], lid: true } as const
/** Colocable con la caja de choque que usa el servidor (`@amon/shared/game`): el modelo se arma a esa medida. */
function placed(piece: PieceKind): ModelSpec {
  const { hx, hy, hz, centerX, centerY, centerZ } = SHARED_PIECES[piece]
  return { limits: PLACED, script: 'placeables.py', collider: { hx, hy, hz, center: { x: centerX, y: centerY, z: centerZ } } }
}

/** Lo mismo para las piezas que existen solo en Blood (`blood/game/pieces.blood`): ancho, alto y fondo. */
function fixed(width: number, height: number, depth: number, limits = PLACED): ModelSpec {
  return { limits, script: 'placeables.py', collider: { hx: width / 2, hy: height / 2, hz: depth / 2, center: { x: 0, y: height / 2, z: 0 } } }
}
/** Lo de las salas cerradas existe solo en Blood: la caja (ancho, alto, fondo) es la de `blood/game/pieces.blood`. */
export const CARD_COLORS = ['green', 'blue', 'red'] as const
function secured(width: number, height: number, depth: number, x = 0): ModelSpec {
  return { limits: PLACED, script: 'security.py', collider: { hx: width / 2, hy: height / 2, hz: depth / 2, center: { x, y: height / 2, z: 0 } } }
}
/** Colocable externo (C-1739): misma caja y choque que `placed`, sin script de Blender. */
function externalPlaced(piece: PieceKind): ModelSpec {
  const spec = placed(piece)
  if (!spec.collider) throw new Error(`Colocable sin choque: ${piece}`)
  return { limits: spec.limits, collider: spec.collider }
}
/** Pieza que existe solo en Blood (`blood/game/pieces.blood`), con sus medidas enteras. */
const event = (width: number, height: number, depth: number): ModelSpec =>
  ({ limits: PLACED, script: 'events.py', collider: { hx: width / 2, hy: height / 2, hz: depth / 2, center: { x: 0, y: height / 2, z: 0 } } })

/** Todo lo que tiene que existir. El test y el manifiesto salen de acá. */
export const MODELS: Readonly<Record<string, ModelSpec>> = {
  'models/trees/pine_a.glb': tree,
  'models/trees/pine_b.glb': tree,
  'models/trees/pine_c.glb': tree,
  'models/trees/dead_tree.glb': tree,
  'models/trees/bush.glb': tree,
  'models/trees/birch.glb': tree,
  'models/trees/broadleaf.glb': tree,
  'models/trees/acacia.glb': dryTree,
  'models/trees/cactus.glb': dryTree,
  'models/trees/dry_shrub.glb': dryTree,
  'models/trees/fallen_log.glb': rock,
  'models/trees/stump.glb': rock,
  'models/rocks/rock_small.glb': rock,
  'models/rocks/rock_medium.glb': rock,
  'models/rocks/rock_large.glb': rock,
  'models/rocks/stone_node.glb': rock,
  'models/rocks/metal_node.glb': rock,
  'models/rocks/sulfur_node.glb': rock,
  'models/weapons/pistol.glb': weapon,
  'models/weapons/hatchet.glb': weapon,
  'models/weapons/rock_tool.glb': weapon,
  'models/weapons/bow.glb': weapon,
  'models/weapons/arrow.glb': weapon,
  'models/weapons/hammer.glb': externalArm,
  'models/weapons/stone_pickaxe.glb': externalArm,
  'models/weapons/metal_hatchet.glb': externalArm,
  'models/weapons/metal_pickaxe.glb': arm,
  'models/weapons/torch.glb': externalArm,
  'models/weapons/spear.glb': externalArm,
  'models/weapons/machete.glb': externalArm,
  'models/weapons/crossbow.glb': arm,
  'models/weapons/pipe_pistol.glb': arm,
  'models/weapons/shotgun.glb': arm,
  'models/weapons/smg.glb': arm,
  'models/weapons/bolt_rifle.glb': arm,
  'models/weapons/can.glb': food,
  'models/weapons/hot_can.glb': food,
  'models/weapons/berries.glb': food,
  'models/weapons/raw_meat.glb': food,
  'models/weapons/roast_meat.glb': food,
  'models/weapons/potato.glb': food,
  'models/weapons/roast_potato.glb': food,
  'models/weapons/canteen.glb': food,
  'models/weapons/wood.glb': handful,
  'models/weapons/stone.glb': handful,
  'models/weapons/metal_ore.glb': handful,
  'models/weapons/sulfur.glb': handful,
  'models/weapons/cloth.glb': handful,
  'models/weapons/metal.glb': handful,
  'models/weapons/sulfur_powder.glb': handful,
  'models/weapons/charcoal.glb': handful,
  'models/weapons/gunpowder.glb': handful,
  'models/weapons/scrap.glb': handful,
  'models/weapons/arrows.glb': handful,
  'models/weapons/ammo_9mm.glb': handful,
  'models/weapons/shell.glb': handful,
  'models/weapons/ammo_762.glb': handful,
  'models/weapons/leather.glb': handful,
  'models/weapons/animal_fat.glb': handful,
  // Ropa en miniatura: la arma `clothes.py` sobre el cuerpo.
  'models/weapons/wool_hat.glb': { limits: [7000, 1000, 260] },
  'models/weapons/straw_hat.glb': { limits: [7000, 1000, 260] },
  'models/weapons/coat.glb': { limits: [7000, 1000, 260] },
  'models/weapons/metal_vest.glb': { limits: [7000, 1000, 260] },
  'models/weapons/pants.glb': { limits: [7000, 1000, 260] },
  'models/weapons/boots.glb': { limits: [7000, 1000, 260] },
  'models/props/loot_bag.glb': { limits: [3000] },
  'models/props/small_box.glb': { ...placed(PieceKind.SmallBox), ...LIDDED },
  'models/props/large_box.glb': { ...placed(PieceKind.LargeBox), ...LIDDED },
  'models/props/sleeping_bag.glb': placed(PieceKind.SleepingBag),
  'models/props/tool_cupboard.glb': placed(PieceKind.ToolCupboard),
  'models/props/campfire.glb': placed(PieceKind.Campfire),
  'models/props/furnace.glb': placed(PieceKind.Furnace),
  'models/props/workbench_1.glb': placed(PieceKind.Workbench1),
  'models/props/workbench_2.glb': placed(PieceKind.Workbench2),
  'models/props/workbench_3.glb': placed(PieceKind.Workbench3),
  'models/props/lantern.glb': placed(PieceKind.Lantern),
  'models/props/homemade_bomb.glb': externalPlaced(PieceKind.HomemadeBomb),
  'models/props/explosive_charge.glb': externalPlaced(PieceKind.ExplosiveCharge),
  'models/props/code_lock.glb': { limits: PLACED, script: 'placeables.py' },
  'models/props/recycler.glb': placed(PieceKind.Recycler),
  'models/props/scrap_crate.glb': { ...placed(PieceKind.ScrapCrate), ...LIDDED },
  'models/props/sentry.glb': fixed(1.0, 1.5, 1.0, [5000, 1600, 400]),
  'models/props/pit_engine.glb': fixed(2.0, 1.5, 1.0, [8000, 2400, 500]),
  'models/props/pit_hopper.glb': fixed(2.0, 1.3, 1.6, [5000, 1600, 400]),
  'models/props/parcel.glb': fixed(0.6, 0.4, 0.45),
  'models/props/fuel_can.glb': { limits: PLACED, script: 'placeables.py' },
  // Curarse: se miran de cerca, y por dentro.
  'models/weapons/syringe.glb': { limits: [6000, 1800, 420], script: 'arms.py' },
  'models/weapons/bandage.glb': { limits: [4000, 1100, 300], script: 'arms.py' },
  'models/weapons/medkit.glb': { limits: [14000, 3000, 700], script: 'arms.py' },
  'models/weapons/iodine.glb': { limits: [3000, 1000, 300], script: 'arms.py' },
  'models/props/military_crate.glb': { ...secured(1.1, 0.6, 0.6), ...LIDDED },
  'models/props/elite_crate.glb': { ...secured(1.1, 0.7, 0.65), ...LIDDED },
  ...Object.fromEntries(CARD_COLORS.flatMap((color) => [
    [`models/props/card_reader_${color}.glb`, secured(0.22, 0.34, 0.1)],
    // El origen es la bisagra.
    [`models/props/security_door_${color}.glb`, secured(1.2, 2.2, 0.1, 0.6)],
    [`models/props/pickup_${color}.glb`, secured(0.32, 0.12, 0.28)],
  ])),
  'models/props/pickup_fuse.glb': secured(0.32, 0.12, 0.28),
  'models/props/fuse_box.glb': secured(0.5, 0.7, 0.18),
  'models/props/timed_switch.glb': secured(0.28, 0.42, 0.16),
  'models/props/exit_button.glb': secured(0.2, 0.26, 0.08),
  'models/props/beacon.glb': secured(0.26, 0.22, 0.2),
  'models/props/supply_drop.glb': event(1.6, 1.3, 1.6),
  'models/props/locked_crate.glb': event(1.8, 1.1, 1),
  'models/props/signal_smoke.glb': event(0.24, 0.12, 0.12),
  'models/props/parachute.glb': { limits: [4000, 1400, 500], script: 'events.py' },
  'models/props/plane.glb': { limits: [9000, 3000, 900], script: 'events.py' },
  ...Object.fromEntries(PIECES.map((name) => [`models/build/${name}.glb`, piece])),
  // Piel en seis partes y pelo en dos. Los movimientos de todos vienen en la primera.
  ...Object.fromEntries(PEOPLE.map((name) => [`models/player/${name}.glb`, {
    limits: [23500, 5500, 1650], maxMaterials: 8,
    clips: name === 'player' ? ['idle', 'walk', 'run', 'crouch_idle', 'crouch_walk', 'jump', 'aim', 'death', 'swing', 'hurt'] : [],
  }])),
  ...Object.fromEntries(ANIMALS.map((name) => [`models/animals/${name}.glb`, { limits: [15600, 5300, 1300], maxMaterials: 1, clips: animalClips(name) }])),
  // Un guardia entero: uniforme, manos y, el pesado, armadura.
  ...Object.fromEntries(Object.values(GUARD_RANKS).map((path) => [path, { limits: [15000, 4300, 1250], maxMaterials: 3 }])),
  // Primera persona: una malla con huesos por arma y los brazos aparte, iguales para todas (`firstperson/rig.ts`).
  ...Object.fromEntries(Object.keys(FIRST_PERSON_ARMS).map((name) => [`models/firstperson/${name}.glb`, { limits: [14000], maxMaterials: 1, clips: [] }])),
  ...Object.fromEntries(Object.entries(FIRST_PERSON).map(([name, { cuts }]) => [`models/firstperson/${name}.glb`, { limits: [20000], maxMaterials: 1, clips: Object.keys(cuts) }])),
  'models/firstperson/bow.glb': {
    limits: [20000], maxMaterials: 1,
    clips: ['idle', 'idle_empty', 'draw', 'stow', 'fire', 'reload', 'reload_empty', 'pull', 'hold', 'cancel'],
  },
  // Las mismas, vistas de afuera: tres niveles, y las piezas sueltas (`part_…`) con el tope de todas juntas.
  ...Object.fromEntries(Object.keys(WORLD_ARMS).map((name) => [`${WORLD_DIR}/${name}.glb`, { limits: WORLD_LIMITS, looseLimit: WORLD_PARTS_LIMIT, maxMaterials: 1 }])),
  // Lo suelto del campo se repite por miles: un material, una llamada de dibujo (la chatarra externa trae dos).
  ...Object.fromEntries(Object.entries(WILD).map(([name, { limits }]) => [`models/wild/${name}.glb`, { limits, maxMaterials: name === 'junk' ? 2 : name.startsWith('cliff') || name === 'fallen_block' || name === 'rubble' || name === 'sea_arch' ? 8 : 1 }])),
  // Variantes visuales de C-1739: misma caja y topes que el slot base.
  ...Object.fromEntries(VARIANTES.map((variant) => {
    const slot = REEMPLAZOS[variant.slot]
    if (!slot) throw new Error(`Variante sin slot: ${variant.target}`)
    return [variant.target, { limits: slot.limits, maxMaterials: variant.maxMaterials ?? 2 }]
  })),
  ...Object.fromEntries(ARBOLES.map((variant) => {
    const slot = ARBOLES_BASE[variant.slot]
    if (!slot) throw new Error(`Árbol sin base: ${variant.target}`)
    return [variant.target, { limits: slot.limits, maxMaterials: variant.maxMaterials ?? 4 }]
  })),
  ...Object.fromEntries(ACANTILADOS_VARIANTES.map((variant) => {
    const slot = ACANTILADOS_BASE[variant.slot]
    if (!slot) throw new Error(`Acantilado sin base: ${variant.target}`)
    return [variant.target, { limits: slot.limits, maxMaterials: variant.maxMaterials ?? 8 }]
  })),
}
