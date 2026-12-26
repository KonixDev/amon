/** Todos los textos visibles del cliente. */
import { ActionCode, ItemId, PieceKind, RejectCode, Tier } from '@amon/shared/protocol'
import type { SiteKind } from '@amon/shared/worldgen'
import type { RecipeGroup } from './game/crafting.ts'
import type { HammerReason } from './game/hammer.ts'
import type { UseLabel } from './game/look.ts'
import type { DropProblem } from './game/stash.ts'
import type { HostError } from './net/desktop.ts'

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] as const

export const TEXTOS = {
  seed: 'Semilla',
  size: 'Tamaño',
  draw: 'Dibujar',
  random: 'Otra al azar',
  drawing: 'Generando el mapa…',
  badSeed: 'La semilla tiene que ser un número entre 0 y 4294967295.',
  failed: 'No se pudo generar el mapa.',
  spawn: 'Aparición',
  km: (metres: number): string => `${Math.round(metres / 1024)} × ${Math.round(metres / 1024)} km`,
  ready: (ms: number, land: number): string => `Mundo generado en ${Math.round(ms)} ms. ${Math.round(land * 100)} % es tierra.`,
  fly: {
    loading: { world: 'Generando el mundo…', assets: 'Cargando recursos…', terrain: 'Armando el terreno…', shaders: 'Preparando la luz…', ready: 'Listo' },
    help: 'WASD para moverte · Shift rápido · Espacio y C para subir y bajar · clic para mirar · [ y ] cambian la hora',
    failed: 'No se pudo abrir el mundo. Puede que esta PC o este navegador no tenga WebGL 2.',
    hud: (s: {
      fps: number; frameMs: number; uploadMs: number; uploadMaxMs: number; calls: number; triangles: number
      sectorsReady: number; sectorsPending: number
    }, at: { x: number; y: number; z: number }, day: number): string =>
      `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(1)} ms · subida ${s.uploadMs.toFixed(1)}/${s.uploadMaxMs.toFixed(1)} ms\n` +
      `${s.calls} dibujos · ${(s.triangles / 1e6).toFixed(2)} M triángulos · ${s.sectorsReady} sectores (${s.sectorsPending})\n` +
      `${at.x.toFixed(0)}, ${at.y.toFixed(0)}, ${at.z.toFixed(0)} · hora ${day.toFixed(2)}`,
  },
  sites: {
    Lighthouse: 'Faro',
    FuelStop: 'Estación de servicio',
    RailStation: 'Estación de tren',
    MeatPlant: 'Frigorífico',
    Quarry: 'Cantera',
    RadarBase: 'Base de radar',
  } satisfies Record<SiteKind, string>,
  entry: {
    tagline: 'Un archipiélago frío, vacío de golpe. Lo que quede es de quien lo junte.',
    name: 'Nombre',
    server: 'Servidor',
    password: 'Clave',
    enter: 'Entrar',
    join: 'Conectar por IP',
    looking: 'Buscando el servidor…',
    info: (name: string, players: number, max: number): string => `${name} · ${players} de ${max} jugando`,
    noInfo: 'No contesta ningún servidor en esa dirección.',
    wrongVersion: 'Ese servidor usa otra versión del juego.',
  },
  host: {
    title: 'Crear partida',
    password: 'Clave para entrar (vacía: entra cualquiera)',
    port: 'Puerto',
    size: 'Tamaño del mundo',
    create: 'Crear y entrar',
    resume: 'Seguir la partida',
    starting: 'Abriendo tu servidor…',
    close: 'Guardar y cerrar la partida',
    serverName: (player: string): string => `Partida de ${player}`,
    share: 'Los demás entran con esta dirección: ',
    noNetwork: 'Esta PC no está en una red: por ahora vas a jugar solo.',
    internet: (port: string): string => `Vale dentro de tu red. Para que entren desde internet hay que abrir el puerto ${port} (TCP) en el router y pasarles tu IP pública.`,
    errors: {
      port: (port: string): string => `El puerto ${port} está ocupado por otro programa. Cerralo o elegí otro puerto.`,
      timeout: (): string => 'Tu servidor tardó demasiado en abrir. Probá de nuevo.',
      failed: (): string => 'Tu servidor no pudo abrir.',
      invalid: (): string => 'Revisá los datos: el puerto va de 1024 a 65535.',
    } satisfies Record<HostError, (port: string) => string>,
  },
  loading: {
    connect: 'Conectando…', world: 'Generando el mundo…', assets: 'Cargando recursos…', terrain: 'Armando el terreno…',
    shaders: 'Preparando la luz…', ready: 'Listo',
  },
  errors: {
    offline: 'No se pudo conectar. Fijate la dirección y que el servidor esté prendido.',
    address: 'Esa dirección no sirve. Tiene que ser como 192.168.0.10 o 192.168.0.10:28900.',
    name: 'Escribí un nombre para entrar.',
    webgl: 'No se pudo abrir el mundo: esta PC o este navegador no tiene WebGL 2.',
  },
  reject: {
    [RejectCode.Version]: 'Tu versión del juego no es la de este servidor. Actualizá los dos.',
    [RejectCode.Password]: 'La clave no es correcta.',
    [RejectCode.Full]: 'El servidor está lleno. Probá en un rato.',
    [RejectCode.Name]: 'Ese nombre no se puede usar. Probá con otro.',
    [RejectCode.Kicked]: 'Te sacaron del servidor.',
    [RejectCode.Other]: 'El servidor cerró la conexión.',
  } satisfies Record<RejectCode, string>,
  retrying: (attempt: number): string => `Se cortó la conexión. Volviendo a entrar… (intento ${attempt})`,
  pause: {
    title: 'Clic para jugar',
    leave: 'Salir de la partida',
    keys: [
      ['WASD', 'moverse'], ['Shift', 'correr'], ['C o Ctrl', 'agacharse'], ['Espacio', 'saltar'], ['Clic', 'usar'], ['Clic derecho', 'apuntar'],
      ['1–6 o rueda', 'elegir'], ['R', 'recargar'], ['E', 'usar y juntar'], ['Q y G', 'cambiar y rotar la pieza'], ['Tab', 'inventario y fabricar'], ['T o Enter', 'chat'],
    ] as const,
  },
  hud: {
    hp: 'Vida', thirst: 'Sed', hunger: 'Hambre',
    reload: 'Recargando',
    healing: {
      [ItemId.Bandage]: 'Poniendo la venda', [ItemId.Syringe]: 'Poniendo la jeringa', [ItemId.Medkit]: 'Usando el botiquín',
    } as Partial<Record<ItemId, string>>,
    take: 'Juntar la bolsa',
    points: POINTS,
    build: 'Clic para construir',
    buildKeys: 'Q cambia de pieza · G la rota',
    place: 'Clic para colocar',
    placeKeys: 'G gira',
    use: {
      open: 'Abrir', openDoor: 'Abrir puerta', closeDoor: 'Cerrar puerta', turnOn: 'Prender', turnOff: 'Apagar', craft: 'Fabricar', addLock: 'Poner la cerradura',
    } satisfies Record<UseLabel, string>,
    pickUp: 'Levantar',
    pickUpHold: 'mantené',
    lockMenu: 'Cerradura',
    cost: (count: number, item: string, have: number): string => `${count} de ${item.toLowerCase()} (tenés ${have})`,
    hammerKeys: 'Clic repara · Q opciones',
    hammerMenuKey: 'Q opciones',
    hpOf: (hp: number, max: number): string => `${hp} / ${max}`,
  },
  tiers: {
    [Tier.Twig]: 'Paja', [Tier.Wood]: 'Madera', [Tier.Stone]: 'Piedra', [Tier.Metal]: 'Metal',
  } satisfies Record<Tier, string>,
  plan: {
    title: 'Elegir pieza',
    help: 'Clic para elegir · rueda para cambiar · Esc para cerrar',
  },
  hammer: {
    upgradeTo: (tier: string): string => `Mejorar a ${tier.toLowerCase()}`,
    repair: 'Reparar',
    demolish: 'Demoler',
    holdDemolish: 'Mantené apretado para demoler',
    demolishNote: 'No devuelve materiales.',
    damagedRecently: 'La dañaron hace poco, esperá unos segundos',
    demolishExpired: 'Solo se puede demoler durante los primeros 10 minutos',
    reasons: {
      foreign: 'Zona ajena',
      noResources: 'Faltan materiales',
      full: 'Está entera',
      maxTier: 'No tiene más niveles',
    } satisfies Record<HammerReason, string>,
  },
  claim: {
    own: 'Zona propia',
    foreign: 'Zona ajena',
    noMaterials: 'Sin materiales',
    upkeep: (sec: number): string => {
      if (sec <= 0) return 'Sin materiales'
      if (sec < 60) return '< 1 min'
      const days = Math.floor(sec / 86_400)
      const hours = Math.floor((sec % 86_400) / 3600)
      const mins = Math.floor((sec % 3600) / 60)
      if (days > 0) return hours > 0 ? `${days} d ${hours} h` : `${days} d`
      if (hours > 0) return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`
      return `${mins} min`
    },
  },
  cupboard: {
    authorize: 'Autorizarme',
    clear: 'Borrar a los demás',
    confirmText: '¿Sacar a los demás autorizados?',
    confirm: 'Sí, borrarlos',
    cancel: 'Cancelar',
    upkeep: 'Mantenimiento',
    notAuthorized: 'No estás autorizado acá.',
  },
  lock: {
    title: 'Cerradura',
    lockedState: 'Trabada',
    unlockedState: 'Destrabada',
    lock: 'Trabar',
    unlock: 'Destrabar',
    changeCode: 'Cambiar el código',
    enterCode: 'Escribir el código',
    pickUp: 'Levantar',
    wrongCode: 'Código equivocado (−5 de vida)',
    wait: 'Demasiados intentos, esperá 60 segundos',
  },
  inventory: { title: 'Inventario', belt: 'En la mano', help: 'Clic derecho lleva la mitad. Soltá afuera del panel para tirar.' },
  container: {
    help: 'Shift y clic lo manda al otro lado.',
    input: 'Entrada', output: 'Salida',
    turnOn: 'Prender', turnOff: 'Apagar', on: 'Prendido', off: 'Apagado',
    /** Por qué no prende. */
    idle: { oven: 'Le falta madera para prender.', recycler: 'Poné en la entrada algo para reciclar.' },
    drop: { outOnly: 'De acá solo se puede sacar.', taken: 'Ahí no entra.' } satisfies Record<DropProblem, string>,
    notes: {
      [PieceKind.ScrapCrate]: 'De acá solo se puede sacar.', [PieceKind.ToolCupboard]: 'Con materiales adentro, la base no se desgasta.',
      [PieceKind.Campfire]: 'Quema madera y deja carbón.', [PieceKind.Furnace]: 'Con madera, funde mineral y azufre.',
      [PieceKind.Recycler]: 'Devuelve la mitad de los materiales y algo de chatarra.',
    } as Partial<Record<PieceKind, string>>,
  },
  crafting: {
    title: 'Fabricar',
    search: 'Buscar',
    all: 'Todo',
    groups: { tools: 'Herramientas', weapons: 'Armas', ammo: 'Munición', medical: 'Curación', base: 'Base' } satisfies Record<RecipeGroup, string>,
    nothing: 'No hay nada con ese nombre.',
    yields: (count: number): string => `Salen ${count}`,
    bench: (level: number, near: boolean): string => `Mesa de trabajo ${level}${near ? ', al lado' : ': no hay una cerca'}`,
    noBench: 'Se hace en cualquier lado',
    has: (have: number, need: number): string => `${have} / ${need}`,
    lacks: (count: number): string => `faltan ${count}`,
    max: 'Máx.',
    amount: 'Cantidad',
    make: (count: number): string => (count > 1 ? `Fabricar ${count}` : 'Fabricar'),
    learn: (scrap: number): string => `Aprender por ${scrap} de chatarra`,
    unknown: 'Todavía no lo aprendiste.',
    /** `have` = la chatarra que hay. */
    noScrap: (have: number): string => `Te falta chatarra: tenés ${have}.`,
    learnFar: (level: number): string => `Para aprenderlo tenés que estar al lado de una mesa de trabajo ${level}.`,
    needsBench: (level: number): string => `Acercate a una mesa de trabajo ${level}.`,
    missing: (names: string[]): string => `Te falta ${names.join(' y ').toLowerCase()}.`,
    queue: 'En la cola',
    empty: 'Lo que fabriques aparece acá.',
    cancel: (item: string): string => `Cancelar ${item.toLowerCase()}`,
  },
  seconds: (ms: number): string => {
    const total = Math.ceil(ms / 1000)
    return total < 60 ? `${total} s` : `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} min`
  },
  code: {
    set: 'Elegí un código', enter: 'Escribí el código',
    setHelp: 'Cuatro cifras. La cerradura queda trabada y te recuerda.', enterHelp: 'Si le errás, te lastima.',
    label: 'Código de 4 cifras', send: 'Listo', erase: 'Borrar',
  },
  chat: { placeholder: 'Escribí y apretá Enter', system: 'Servidor' },
  death: {
    title: 'Moriste',
    by: (killer: string, item: string, metres: number): string => `Te mató ${killer} con ${item.toLowerCase()}, a ${metres} m.`,
    byCodeLock: 'Te mató la descarga de una cerradura con código.',
    byExplosive: (item: string): string => `Te mató una ${item.toLowerCase()}.`,
    byOwnExplosive: (item: string): string => `Te mató tu propia ${item.toLowerCase()}.`,
    alone: 'Quedó una bolsa con tus cosas en el lugar.',
    respawn: 'Reaparecer en la costa',
    respawnOnly: 'Reaparecer',
    beds: 'Tus bolsas de dormir',
    bed: (n: number, metres: number, point: number): string => `Bolsa ${n}, a ${metres} m al ${POINTS[point]}`,
    bedReady: 'Lista',
    bedWait: (left: string): string => `En ${left}`,
    bedCooling: 'Esa bolsa todavía se está enfriando',
  },
  items: {
    [ItemId.None]: 'Nada', [ItemId.Rock]: 'Piedra de mano', [ItemId.StoneHatchet]: 'Hacha de piedra', [ItemId.BuildingPlan]: 'Plano de construcción',
    [ItemId.Bow]: 'Arco', [ItemId.Pistol9mm]: 'Pistola 9 mm', [ItemId.Arrow]: 'Flecha', [ItemId.Ammo9mm]: 'Bala 9 mm', [ItemId.Bandage]: 'Venda',
    [ItemId.Wood]: 'Madera', [ItemId.Stone]: 'Piedra', [ItemId.MetalOre]: 'Mineral de metal', [ItemId.Sulfur]: 'Azufre', [ItemId.Cloth]: 'Tela',
    [ItemId.Hammer]: 'Martillo', [ItemId.StonePickaxe]: 'Pico de piedra', [ItemId.MetalHatchet]: 'Hacha de metal', [ItemId.MetalPickaxe]: 'Pico de metal',
    [ItemId.Torch]: 'Antorcha', [ItemId.Spear]: 'Lanza', [ItemId.Machete]: 'Machete', [ItemId.Crossbow]: 'Ballesta',
    [ItemId.PipePistol]: 'Pistola de caño', [ItemId.Shotgun]: 'Escopeta', [ItemId.Smg]: 'Subfusil', [ItemId.BoltRifle]: 'Fusil de cerrojo',
    [ItemId.Shell]: 'Cartucho', [ItemId.Ammo762]: 'Bala 7,62', [ItemId.Syringe]: 'Jeringa', [ItemId.Medkit]: 'Botiquín',
    [ItemId.Scrap]: 'Chatarra', [ItemId.Metal]: 'Metal', [ItemId.SulfurPowder]: 'Azufre en polvo', [ItemId.Charcoal]: 'Carbón',
    [ItemId.Gunpowder]: 'Pólvora', [ItemId.SmallBox]: 'Caja chica', [ItemId.LargeBox]: 'Caja grande', [ItemId.SleepingBag]: 'Bolsa de dormir',
    [ItemId.ToolCupboard]: 'Armario de herramientas', [ItemId.CodeLock]: 'Cerradura con código', [ItemId.Campfire]: 'Fogata', [ItemId.Furnace]: 'Horno',
    [ItemId.Workbench1]: 'Mesa de trabajo 1', [ItemId.Workbench2]: 'Mesa de trabajo 2', [ItemId.Workbench3]: 'Mesa de trabajo 3', [ItemId.Lantern]: 'Farol',
    [ItemId.HomemadeBomb]: 'Bomba casera', [ItemId.ExplosiveCharge]: 'Carga explosiva',
  } satisfies Record<ItemId, string>,
  pieces: {
    [PieceKind.Foundation]: 'Cimiento', [PieceKind.Wall]: 'Pared', [PieceKind.FoundationTri]: 'Cimiento triangular', [PieceKind.HalfWall]: 'Media pared',
    [PieceKind.DoorFrame]: 'Marco de puerta', [PieceKind.WindowFrame]: 'Pared con ventana', [PieceKind.Floor]: 'Piso', [PieceKind.FloorTri]: 'Piso triangular',
    [PieceKind.Roof]: 'Techo', [PieceKind.Stairs]: 'Escalera', [PieceKind.Door]: 'Puerta', [PieceKind.SmallBox]: 'Caja chica',
    [PieceKind.LargeBox]: 'Caja grande', [PieceKind.SleepingBag]: 'Bolsa de dormir', [PieceKind.ToolCupboard]: 'Armario de herramientas', [PieceKind.Campfire]: 'Fogata',
    [PieceKind.Furnace]: 'Horno', [PieceKind.Workbench1]: 'Mesa de trabajo 1', [PieceKind.Workbench2]: 'Mesa de trabajo 2', [PieceKind.Workbench3]: 'Mesa de trabajo 3',
    [PieceKind.Lantern]: 'Farol', [PieceKind.HomemadeBomb]: 'Bomba casera', [PieceKind.ExplosiveCharge]: 'Carga explosiva', [PieceKind.Recycler]: 'Reciclador',
    [PieceKind.ScrapCrate]: 'Caja de chatarra',
  } satisfies Record<PieceKind, string>,
  codes: {
    [ActionCode.Ok]: '', [ActionCode.NoResources]: 'Te faltan materiales', [ActionCode.NoSnap]: 'Tiene que ir pegada a otra pieza',
    [ActionCode.Occupied]: 'Ya hay una pieza ahí', [ActionCode.Slope]: 'El terreno está muy inclinado', [ActionCode.TooFar]: 'Está muy lejos',
    [ActionCode.NoAmmo]: 'No te quedan municiones', [ActionCode.TooFast]: 'Muy rápido', [ActionCode.Water]: 'No se puede construir en el agua',
    [ActionCode.NoSpace]: 'No te entra nada más', [ActionCode.Invalid]: 'Eso no se puede', [ActionCode.Dead]: 'Estás muerto',
    [ActionCode.Obstructed]: 'Hay algo en el medio', [ActionCode.PlayerInWay]: 'Hay alguien en el medio',
    [ActionCode.NotAuthorized]: 'Esta zona es de otro', [ActionCode.NeedsWorkbench]: 'Te falta una mesa de trabajo cerca', [ActionCode.NotLearned]: 'Todavía no lo aprendiste',
    [ActionCode.WrongCode]: 'El código no es ese', [ActionCode.QueueFull]: 'La cola está llena', [ActionCode.Unstable]: 'No tiene apoyo suficiente',
    [ActionCode.Locked]: 'Está trabada', [ActionCode.NotEmpty]: 'Primero vaciala',
  } satisfies Record<ActionCode, string>,
}
