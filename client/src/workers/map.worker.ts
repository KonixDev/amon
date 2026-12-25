/// <reference lib="webworker" />
import {
  createWorld, findSpawn, forestAt, heightAt, sitesOf, waterLevelAt,
} from '@amon/shared/worldgen'
import type { Site, Spawn, WorldParams } from '@amon/shared/worldgen'

export interface MapRequest { params: WorldParams; pixels: number }
export interface MapReply {
  image: Uint8ClampedArray<ArrayBuffer>
  pixels: number
  roads: Float32Array
  rivers: Float32Array
  sites: Site[]
  spawns: Spawn[]
  worldMs: number
  land: number
}

type Rgb = readonly [number, number, number]
const GRASS: Rgb = [104, 116, 74]
const DRY: Rgb = [146, 138, 98]
const FOREST: Rgb = [48, 70, 48]
const ROCK: Rgb = [112, 108, 102]
const SNOW: Rgb = [226, 231, 234]
const SAND: Rgb = [198, 184, 148]

const step = (lo: number, hi: number, v: number): number => {
  const t = Math.min(Math.max((v - lo) / (hi - lo), 0), 1)
  return t * t * (3 - 2 * t)
}

self.onmessage = (event: MessageEvent<MapRequest>) => {
  const { params, pixels } = event.data
  const started = performance.now()
  const world = createWorld(params)
  const worldMs = performance.now() - started
  const metres = params.size / pixels
  const side = pixels + 1
  const heights = new Float32Array(side * side)
  for (let z = 0; z < side; z++) {
    for (let x = 0; x < side; x++) {
      heights[z * side + x] = heightAt(world, x * metres - params.size / 2, z * metres - params.size / 2)
    }
  }
  const image = new Uint8ClampedArray(pixels * pixels * 4)
  let land = 0
  for (let pz = 0; pz < pixels; pz++) {
    for (let px = 0; px < pixels; px++) {
      const i = pz * side + px
      const h = heights[i]!
      const gx = (heights[i + 1]! - h) / metres
      const gz = (heights[i + side]! - h) / metres
      const o = (pz * pixels + px) * 4
      image[o + 3] = 255
      if (h <= 0) {
        const deep = Math.min(-h / 40, 1)
        image[o] = 74 - 52 * deep
        image[o + 1] = 122 - 74 * deep
        image[o + 2] = 134 - 62 * deep
        continue
      }
      land++
      const wx = px * metres - params.size / 2
      const wz = pz * metres - params.size / 2
      const slope = Math.sqrt(gx * gx + gz * gz)
      const color: [number, number, number] = [...GRASS]
      const cover = (c: Rgb, a: number): void => {
        for (let k = 0; k < 3; k++) color[k] = color[k]! + (c[k]! - color[k]!) * a
      }
      cover(DRY, step(60, 130, h))
      cover(FOREST, forestAt(world, wx, wz, h) * 0.9)
      cover(SAND, 1 - step(2.4, 4.6, h))
      cover(ROCK, Math.max(step(0.5, 0.95, slope), step(120, 165, h) * 0.6))
      cover(SNOW, step(155, 185, h) * (1 - step(0.8, 1.2, slope)))
      // Sol desde el noroeste.
      const light = 0.42 + (0.72 * (0.62 + gx * 0.75 + gz * 0.75)) / Math.sqrt(1 + slope * slope)
      const shade = Math.min(Math.max(light, 0.3), 1.45)
      for (let k = 0; k < 3; k++) image[o + k] = color[k]! * shade
      if (waterLevelAt(world, wx, wz) !== null) {
        image[o] = 72
        image[o + 1] = 118
        image[o + 2] = 134
      }
    }
  }
  const { roads, rivers } = world.globals
  const reply: MapReply = {
    image, pixels, roads, rivers, worldMs,
    sites: sitesOf(world),
    spawns: Array.from({ length: 24 }, (_, k) => findSpawn(world, k)),
    land: land / (pixels * pixels),
  }
  self.postMessage(reply, { transfer: [image.buffer] })
}
