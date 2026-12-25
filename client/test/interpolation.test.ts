import { expect, test } from 'bun:test'
import { ItemId } from '@amon/shared/protocol'
import { PoseBuffer, createPose, lerpAngle } from '../src/game/interpolation.ts'

const at = (x: number, yaw = 0, flags = 1) => ({ x, y: 0, z: 0, yaw, pitch: 0, flags, item: ItemId.None })

test('entre dos estados mezcla posición y gira por el camino corto', () => {
  const buffer = new PoseBuffer()
  const pose = createPose()
  expect(buffer.sample(0, pose)).toBe(false)
  buffer.push(100, at(0, 3))
  buffer.push(150, at(1, -3))
  expect(buffer.sample(125, pose)).toBe(true)
  expect(pose.x).toBeCloseTo(0.5)
  expect(Math.abs(pose.yaw)).toBeCloseTo(Math.PI, 1)
  expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 5)
  buffer.sample(50, pose)
  expect(pose.x).toBe(0)
})

test('sin estados nuevos sigue como mucho 100 ms y se queda quieto', () => {
  const buffer = new PoseBuffer()
  const pose = createPose()
  buffer.push(100, at(0))
  buffer.push(150, at(0.5))
  buffer.sample(200, pose)
  expect(pose.x).toBeCloseTo(1)
  buffer.sample(250, pose)
  const limit = pose.x
  expect(limit).toBeCloseTo(1.5)
  buffer.sample(5000, pose)
  expect(pose.x).toBe(limit)
})

test('los repetidos y los que llegan tarde no cuentan; una reaparición no cruza el mapa', () => {
  const buffer = new PoseBuffer()
  const pose = createPose()
  buffer.push(100, at(0))
  buffer.push(150, at(1))
  buffer.push(120, at(99))
  buffer.push(150, at(99))
  buffer.sample(150, pose)
  expect(pose.x).toBe(1)
  buffer.push(200, at(500))
  buffer.sample(160, pose)
  expect(pose.x).toBe(500)
  buffer.sample(260, pose)
  expect(pose.x).toBe(500)
})

test('a ráfagas (cuatro estados juntos cada 200 ms, 75 ms de atraso) se mueve sin volver atrás', () => {
  const buffer = new PoseBuffer()
  const pose = createPose()
  const speed = 5.8 / 1000
  const queue = Array.from({ length: 80 }, (_, i) => ({ time: i * 50, arrives: Math.ceil((i * 50 + 75) / 200) * 200 }))
  let last = -Infinity
  for (let now = 400; now < 3500; now += 16) {
    while (queue.length > 0 && queue[0].arrives <= now) buffer.push(queue[0].time, at(queue.shift()!.time * speed))
    buffer.sample(now - 100, pose)
    expect(pose.x).toBeGreaterThanOrEqual(last - 1e-9)
    expect(Math.abs(pose.x - (now - 100) * speed)).toBeLessThan(1)
    last = pose.x
  }
})
