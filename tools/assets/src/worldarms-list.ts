/** Las armas que se ven de afuera (`worldarms.ts`). Aparte, para que la página de los íconos no arrastre lo demás. */
export const WORLD_DIR = 'models/weapons/world'
/** Triángulos de cada nivel, y de las piezas sueltas todas juntas. */
export const WORLD_LIMITS = [5200, 1725, 420] as const
export const WORLD_PARTS_LIMIT = 5200

/** Los huesos que se mueven aparte; los demás van con el que los lleva. */
export const WORLD_ARMS: Readonly<Record<string, readonly string[]>> = {
  pistol: ['mag', 'slide'],
  pipe_pistol: ['bolt', 'round'],
  shotgun: ['barrels', 'shell_left', 'shell_right'],
  smg: ['mag', 'bolt'],
  bolt_rifle: ['mag', 'bolt'],
  assault_rifle: ['mag', 'bolt'],
  crossbow: ['bolt', 'puller', 'L_wire', 'R_wire', 'L_wiretip', 'R_wiretip'],
  bow: ['limb_up', 'limb_down', 'string_up', 'string_down', 'arrow'],
  // C-1739: el modelo estático va entero al hueso del arma; los huesos del donante siguen para los clips.
  double_barrel: ['barrels', 'shell_left', 'shell_right'],
  sten_mk5: ['mag', 'bolt'],
  hunting_rifle: ['mag', 'bolt'],
  sg553: ['mag', 'bolt'],
}
