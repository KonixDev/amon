/**
 * Los originales de la primera persona: de quién son y cómo se llaman. Sketchfab pide cuenta para bajarlos, así que no se bajan
 * solos: se comprueba que el archivo sea el mismo. Todos son CC BY 4.0: hay que nombrar al autor, enlazar y decir qué se cambió.
 */
export interface Origin { title: string; author: string; url: string; sha256: string }

export const CC_BY = 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)'

export const ORIGINS = {
  'A1-fps-animated-carbine.glb': {
    title: 'fps animated carbine', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/fps-animated-carbine-62977bb4c53047a185b9f3a0cdf56b87',
    sha256: '2a649cb707fe6cd3a6e6fbcfdb7768362640a7a68274aad9ba255e85fbb293b6',
  },
  'A2-first-person-arms.glb': {
    title: 'First Person arms', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/first-person-arms-e3c42c05b22944e5839deb8e003f0987',
    sha256: 'dabd1f058ae859a988f7c2f4ba1fcb42eb695cef943620525592a06d4a4f60fd',
  },
  'A3-knife-animated.glb': {
    title: 'knife Animated', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/knife-animated-f3140db917cc43389c14b5b2536c1dc8',
    sha256: '75db23c67db2ffc70e86475e7a64437eedf71adc600606a3a239a0b897581cde',
  },
  'C1-hand-made-pistol.glb': {
    title: 'Hand Made Pistol', author: 'Lyndschoko', url: 'https://sketchfab.com/3d-models/hand-made-pistol-1e83dccd8d6e43a183fe48410750dfb4',
    sha256: '0013f7ff7ae8e1457ef1679cfe40c6f651e3635eb40bf2e9630984a59bd9b93e',
  },
  'C3-sawnoff-animated.glb': {
    title: 'sawnoff animated', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/sawnoff-animated-806f8327bed34fc3b0e3911d01f0566d',
    sha256: 'c7e357fe2fa9c325c8c48e3bc18f6e95672a6c7f0a7ded36bc19f94686d8a7b0',
  },
  'C5-handmade-smg.glb': {
    title: 'Handmade SMG', author: 'MadeByYeshe', url: 'https://sketchfab.com/3d-models/handmade-smg-003a8d19189a42afaec228d6db185755',
    sha256: 'b48f2fd2e52bb5fca89096ad7733ee2048ad63d3cea89651cda01cf3112a4247',
  },
  'C7-crossbow-animated.glb': {
    title: 'crossbow animated', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/crossbow-animated-0716aa86b0d1433ea9e4689d06b37ae7',
    sha256: '4b7f43fcca090b8385f7863c9dc01676b00746d9ca868043ebd25b3da281b14f',
  },
  'M1-animated-pistol.glb': {
    title: 'animated pistol', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/animated-pistol-bd896167e7ca44f19597d3afe6a8d83f',
    sha256: '6d0418e8144fbaae0fec394d76a0716caf8adcd7ae5bfc42c0c63a526fc1305e',
  },
  'M3-lee-enfield.glb': {
    title: 'Lee Enfield MKIII', author: 'Giuliano.Sgroi (Moony_State)', url: 'https://sketchfab.com/3d-models/lee-enfield-mkiii-f6a2160daf134071a84e3cae5f831875',
    sha256: '0cc91c059b91541cb522d59bbe586f58eadb6bc287cf99e60f323e7889d41670',
  },
  'M5-fps-animations-sniper-rifle.glb': {
    title: 'FPS animations sniper rifle', author: 'Cransh', url: 'https://sketchfab.com/3d-models/fps-animations-sniper-rifle-c15ae8393d824f5b929e3f69691cdd31',
    sha256: 'e40814ed74b08f76ac82ad4456205da27b9c0d8738a7d93945df151b56f4e36e',
  },

  'E1-shotgun-artem-goyko.glb': {
    title: 'Shotgun', author: 'Artem Goyko', url: 'https://sketchfab.com/models/f608de1a0c594297908d6a300832ee73',
    sha256: '0cdbdd1d3ce33c6576938d7c49235313e4cd107c07d6837af25d3dbac284f420',
  },
  'E2-sten-mk5-alexander-kirby.glb': {
    title: 'STEN Mk5', author: 'Alexander Kirby', url: 'https://sketchfab.com/models/746a00d1a1bd4278927839fdc903dff6',
    sha256: '373e41a9a048ea479a4594e198cb0eaa8951438550e6638deaf04cae840188a6',
  },
  'E3-hunting-rifle-charlie-tinley.glb': {
    title: 'Hunting Rifle', author: 'Charlie Tinley', url: 'https://sketchfab.com/models/5df7cc598b134b1cb19d41669df05c4b',
    sha256: '98a0077d9c7cdb6ce0a2d225de732cf6408f11a77d156092951f40936b9b15dd',
  },
  'E4-sg553-wburton.glb': {
    title: 'SG553 Assault Rifle', author: 'wburton', url: 'https://sketchfab.com/models/92a2efa3086b4eec8ee93b910ce77aa1',
    sha256: '93d7e11182d4af647afbbb3826536f89f30c00c0c107902dce8ecb6a5473bec7',
  },
  'M6-fps-ak-animated.glb': {
    title: 'fps AK animated', author: 'DJMaesen', url: 'https://sketchfab.com/3d-models/fps-ak-animated-b0b1bae40337449189483f6187cf7af7',
    sha256: '2f080f660075dfbcfa2d50fad4c6b1d8f454dceb246b90269fb466258557f4cc',
  },
} as const satisfies Readonly<Record<string, Origin>>
export type OriginFile = keyof typeof ORIGINS
