/** Cómo se ve hecha en un taller cada arma casera: ver `workshop.ts`. Centímetros, en los ejes del arma. */
import type { Look } from './workshop.ts'

export const LOOKS = {
  pipe_pistol: {
    rust: 0.55, iron: { mix: 0.45, tone: [0.20, 0.19, 0.18] }, keep: [[0, 0.5, 0.26, 0.76]],
    bands: [{ kind: 'weld', z: [-9.9, -9.1], y: [4.5, 9] }, { kind: 'wire', z: [-14.8, -13.2], y: [5.5, 8.2] }],
  },
  shotgun: {
    rust: 0.72, iron: { mix: 0.35, tone: [0.24, 0.23, 0.21] }, wood: { tone: [0.20, 0.098, 0.044], mix: 0.95 }, keep: [[0.66, 0.2, 0.93, 0.44], [0.92, 0.65, 1, 0.75], [0, 0, 0.16, 0.09], [0.86, 0, 0.93, 0.08]],
    bands: [{ kind: 'wire', z: [-41.5, -39] }, { kind: 'weld', z: [-14.4, -13.4], y: [3, 6.5] }],
  },
  smg: {
    rust: 0.35, bands: [{ kind: 'wire', z: [-19.2, -17.2] }, { kind: 'weld', z: [-26.9, -26.1], y: [6.5, 13] }],
  },
  crossbow: {
    rust: 0.6, iron: { mix: 0.88, tone: [0.21, 0.20, 0.185] }, wood: { tone: [0.215, 0.122, 0.060], mix: 0.85 },
    bands: [{ kind: 'wire', z: [-37.5, -35.5], y: [0, 8] }, { kind: 'cloth', z: [-26, -14], y: [-9, 4.5] }],
  },
} satisfies Readonly<Record<string, Look>>
