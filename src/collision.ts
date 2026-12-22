import {
  carBoundingRadius,
  carCapsuleFrontFwd,
  carCapsuleRadius,
  carCapsuleRearFwd,
  carCenterForwardOffset,
} from "./car";
import type { Car } from "./car";
import { personCollisionRadius } from "./person";
import type { Person } from "./person";

export interface Capsule {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  radius: number;
}

export interface Obb {
  cx: number;
  cy: number;
  rightX: number;
  rightY: number;
  fwdX: number;
  fwdY: number;
  halfW: number;
  halfL: number;
}

export interface CollisionManifold {
  nx: number;
  ny: number;
  overlap: number;
  contactX: number;
  contactY: number;
}

const restitution = 0.15;
const scrapingFriction = 0.65;
const damageSpeedThreshold = 45;
const damagePerSpeed = 0.08;
const maxImpactDamage = 35;
const cellSize = 80;
const broadPhaseDistSq = carBoundingRadius * 2 * (carBoundingRadius * 2);
const personCarBroadPhaseDistSq =
  (carBoundingRadius + personCollisionRadius) *
  (carBoundingRadius + personCollisionRadius);

function positionalCompliance(
  car: Car,
  nx: number,
  ny: number,
  asleep: boolean,
): number {
  const fwdX = Math.sin(car.car_rotation);
  const fwdY = -Math.cos(car.car_rotation);
  const rightX = Math.cos(car.car_rotation);
  const rightY = Math.sin(car.car_rotation);
  const alongRoll = nx * fwdX + ny * fwdY;
  const alongSide = nx * rightX + ny * rightY;
  const rollComp = asleep ? 0.55 : 1.0;
  const sideComp = asleep ? 0.05 : 0.22;
  return alongRoll * alongRoll * rollComp + alongSide * alongSide * sideComp;
}

export function getCarCapsule(car: Car): Capsule {
  const fwdX = Math.sin(car.car_rotation);
  const fwdY = -Math.cos(car.car_rotation);
  return {
    ax: car.x + fwdX * carCapsuleRearFwd,
    ay: car.y + fwdY * carCapsuleRearFwd,
    bx: car.x + fwdX * carCapsuleFrontFwd,
    by: car.y + fwdY * carCapsuleFrontFwd,
    radius: carCapsuleRadius,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function closestPointsBetweenSegments(
  a1x: number,
  a1y: number,
  a2x: number,
  a2y: number,
  b1x: number,
  b1y: number,
  b2x: number,
  b2y: number,
): { ax: number; ay: number; bx: number; by: number } {
  const d1x = a2x - a1x;
  const d1y = a2y - a1y;
  const d2x = b2x - b1x;
  const d2y = b2y - b1y;
  const rx = a1x - b1x;
  const ry = a1y - b1y;

  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;

  let s = 0;
  let t = 0;

  if (a <= 1e-6 && e <= 1e-6) {
    return { ax: a1x, ay: a1y, bx: b1x, by: b1y };
  }

  if (a <= 1e-6) {
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= 1e-6) {
      s = clamp01(-c / a);
    } else {
      const b = d1x * d2x + d1y * d2y;
      const denom = a * e - b * b;

      if (denom < 1e-5 * a * e) {
        // Nearly parallel segments: pick the midpoint of their shared overlap
        // so flat sideswipes / inline bumps don't apply asymmetric spin.
        const sB0 = ((b1x - a1x) * d1x + (b1y - a1y) * d1y) / a;
        const sB1 = ((b2x - a1x) * d1x + (b2y - a1y) * d1y) / a;
        const minB = Math.min(sB0, sB1);
        const maxB = Math.max(sB0, sB1);
        if (maxB < 0) {
          s = 0;
        } else if (minB > 1) {
          s = 1;
        } else {
          s = (Math.max(0, minB) + Math.min(1, maxB)) * 0.5;
        }
        t = clamp01((b * s + f) / e);
      } else {
        s = clamp01((b * f - c * e) / denom);
        t = (b * s + f) / e;
        if (t < 0) {
          t = 0;
          s = clamp01(-c / a);
        } else if (t > 1) {
          t = 1;
          s = clamp01((b - c) / a);
        }
      }
    }
  }

  return {
    ax: a1x + d1x * s,
    ay: a1y + d1y * s,
    bx: b1x + d2x * t,
    by: b1y + d2y * t,
  };
}

export function testCapsule(a: Capsule, b: Capsule): CollisionManifold | null {
  const cp = closestPointsBetweenSegments(
    a.ax,
    a.ay,
    a.bx,
    a.by,
    b.ax,
    b.ay,
    b.bx,
    b.by,
  );
  const dx = cp.bx - cp.ax;
  const dy = cp.by - cp.ay;
  const distSq = dx * dx + dy * dy;
  const minDist = a.radius + b.radius;

  if (distSq >= minDist * minDist) {
    return null;
  }

  const dist = Math.sqrt(distSq);
  let nx: number;
  let ny: number;
  if (dist > 1e-5) {
    nx = dx / dist;
    ny = dy / dist;
  } else {
    const cxA = (a.ax + a.bx) * 0.5;
    const cyA = (a.ay + a.by) * 0.5;
    const cxB = (b.ax + b.bx) * 0.5;
    const cyB = (b.ay + b.by) * 0.5;
    const cdx = cxB - cxA;
    const cdy = cyB - cyA;
    const cLen = Math.hypot(cdx, cdy);
    if (cLen > 1e-5) {
      nx = cdx / cLen;
      ny = cdy / cLen;
    } else {
      nx = 1;
      ny = 0;
    }
  }

  const overlap = minDist - dist;
  const contactX = 0.5 * (cp.ax + nx * a.radius + cp.bx - nx * b.radius);
  const contactY = 0.5 * (cp.ay + ny * a.radius + cp.by - ny * b.radius);

  return { nx, ny, overlap, contactX, contactY };
}

export function resolveCarAgainstStaticObb(car: Car, obstacle: Obb): boolean {
  const cap = getCarCapsule(car);
  let bestDistSq = Infinity;
  let bestNx = 0;
  let bestNy = 0;
  let bestOverlap = 0;
  let bestContactX = 0;
  let bestContactY = 0;
  let hit = false;

  for (let i = 0; i <= 4; i++) {
    const f = i * 0.25;
    const px = cap.ax + (cap.bx - cap.ax) * f;
    const py = cap.ay + (cap.by - cap.ay) * f;
    const relX = px - obstacle.cx;
    const relY = py - obstacle.cy;
    const lx = relX * obstacle.rightX + relY * obstacle.rightY;
    const ly = relX * obstacle.fwdX + relY * obstacle.fwdY;

    const clampedX = Math.max(-obstacle.halfW, Math.min(obstacle.halfW, lx));
    const clampedY = Math.max(-obstacle.halfL, Math.min(obstacle.halfL, ly));
    const dx = clampedX - lx;
    const dy = clampedY - ly;
    const distSq = dx * dx + dy * dy;

    if (distSq === 0) {
      // Point is inside the OBB: push out along nearest face
      const penX = obstacle.halfW - Math.abs(lx);
      const penY = obstacle.halfL - Math.abs(ly);
      let lnx = 0;
      let lny = 0;
      let overlap = cap.radius;
      if (penX < penY) {
        lnx = lx >= 0 ? -1 : 1;
        overlap += penX;
      } else {
        lny = ly >= 0 ? -1 : 1;
        overlap += penY;
      }
      if (!hit || overlap > bestOverlap) {
        hit = true;
        bestDistSq = -overlap;
        bestOverlap = overlap;
        bestNx = lnx * obstacle.rightX + lny * obstacle.fwdX;
        bestNy = lnx * obstacle.rightY + lny * obstacle.fwdY;
        bestContactX =
          obstacle.cx + obstacle.rightX * clampedX + obstacle.fwdX * clampedY;
        bestContactY =
          obstacle.cy + obstacle.rightY * clampedX + obstacle.fwdY * clampedY;
      }
    } else if (distSq < cap.radius * cap.radius && distSq < bestDistSq) {
      hit = true;
      bestDistSq = distSq;
      const dist = Math.sqrt(distSq);
      const lnx = dx / dist;
      const lny = dy / dist;
      bestOverlap = cap.radius - dist;
      bestNx = lnx * obstacle.rightX + lny * obstacle.fwdX;
      bestNy = lnx * obstacle.rightY + lny * obstacle.fwdY;
      bestContactX =
        obstacle.cx + obstacle.rightX * clampedX + obstacle.fwdX * clampedY;
      bestContactY =
        obstacle.cy + obstacle.rightY * clampedX + obstacle.fwdY * clampedY;
    }
  }

  if (!hit) {
    return false;
  }

  car.x -= bestNx * bestOverlap;
  car.y -= bestNy * bestOverlap;

  const vel = car.getWorldVelocity();
  const velAlongNormal = -vel.vx * bestNx - vel.vy * bestNy;
  if (velAlongNormal < 0) {
    const closingSpeed = -velAlongNormal;
    const j = (1 + restitution) * closingSpeed;
    car.applyImpact(-bestNx * j, -bestNy * j, bestContactX, bestContactY);

    if (closingSpeed > damageSpeedThreshold) {
      const dmg = Math.min(
        maxImpactDamage,
        (closingSpeed - damageSpeedThreshold) * damagePerSpeed,
      );
      car.applyDamage(dmg);
    }
  }

  return true;
}

export function resolvePersonAgainstCar(person: Person, car: Car): boolean {
  const cap = getCarCapsule(car);
  const midX = (cap.ax + cap.bx) * 0.5;
  const midY = (cap.ay + cap.by) * 0.5;
  const bdx = person.x - midX;
  const bdy = person.y - midY;
  if (bdx * bdx + bdy * bdy >= personCarBroadPhaseDistSq) {
    return false;
  }

  const abx = cap.bx - cap.ax;
  const aby = cap.by - cap.ay;
  const abLenSq = abx * abx + aby * aby;
  const t =
    abLenSq > 1e-6
      ? clamp01(((person.x - cap.ax) * abx + (person.y - cap.ay) * aby) / abLenSq)
      : 0;
  const cx = cap.ax + abx * t;
  const cy = cap.ay + aby * t;

  const dx = person.x - cx;
  const dy = person.y - cy;
  const distSq = dx * dx + dy * dy;
  const minDist = cap.radius + personCollisionRadius;
  if (distSq >= minDist * minDist) {
    return false;
  }

  const dist = Math.sqrt(distSq);
  let nx: number;
  let ny: number;
  if (dist > 1e-5) {
    nx = dx / dist;
    ny = dy / dist;
  } else {
    nx = Math.cos(car.car_rotation);
    ny = Math.sin(car.car_rotation);
  }

  const overlap = minDist - dist;
  person.x += nx * overlap;
  person.y += ny * overlap;
  return true;
}

export class CollisionSystem {
  private readonly grid: Map<number, Car[]> = new Map();
  private readonly pool: Car[][] = [];
  private readonly usedCells: Car[][] = [];
  private readonly collidedCars: Car[] = [];
  private readonly collidedIds: Set<number> = new Set();

  private cellKey(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  private recordCollided(car: Car): void {
    if (!this.collidedIds.has(car.id)) {
      this.collidedIds.add(car.id);
      this.collidedCars.push(car);
    }
  }

  resolveCars(
    cars: readonly Car[],
    player: Car,
    staticObstacles?: readonly Obb[],
  ): void {
    // Return previous frame's cell arrays to the pool (zero per-frame allocations)
    for (let i = 0; i < this.usedCells.length; i++) {
      const cell = this.usedCells[i];
      cell.length = 0;
      this.pool.push(cell);
    }
    this.usedCells.length = 0;
    this.grid.clear();
    this.collidedCars.length = 0;
    this.collidedIds.clear();

    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const cx = car.x + Math.sin(car.car_rotation) * carCenterForwardOffset;
      const cy = car.y - Math.cos(car.car_rotation) * carCenterForwardOffset;
      const key = this.cellKey(
        Math.floor(cx / cellSize),
        Math.floor(cy / cellSize),
      );
      let cell = this.grid.get(key);
      if (!cell) {
        cell = this.pool.pop() ?? [];
        this.usedCells.push(cell);
        this.grid.set(key, cell);
      }
      cell.push(car);
    }

    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const carIsActive = car === player || car.isAwake();
      if (!carIsActive) {
        continue;
      }

      if (staticObstacles) {
        for (let s = 0; s < staticObstacles.length; s++) {
          resolveCarAgainstStaticObb(car, staticObstacles[s]);
        }
      }

      const capA = getCarCapsule(car);
      const centerAx = (capA.ax + capA.bx) * 0.5;
      const centerAy = (capA.ay + capA.by) * 0.5;
      const cellX = Math.floor(centerAx / cellSize);
      const cellY = Math.floor(centerAy / cellSize);

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cell = this.grid.get(this.cellKey(cellX + ox, cellY + oy));
          if (!cell) continue;

          for (let j = 0; j < cell.length; j++) {
            const other = cell[j];
            if (other === car) continue;

            const otherIsActive = other === player || other.isAwake();
            if (otherIsActive && car.id > other.id) {
              continue;
            }

            const capB = getCarCapsule(other);
            const dx = (capB.ax + capB.bx) * 0.5 - centerAx;
            const dy = (capB.ay + capB.by) * 0.5 - centerAy;
            if (dx * dx + dy * dy >= broadPhaseDistSq) {
              continue;
            }

            const m = testCapsule(capA, capB);
            if (!m) continue;

            const compA = positionalCompliance(car, m.nx, m.ny, !carIsActive);
            const compB = positionalCompliance(
              other,
              m.nx,
              m.ny,
              !otherIsActive,
            );
            const totalComp = compA + compB;
            const pushA = totalComp > 1e-6 ? compA / totalComp : 0.5;
            const pushB = totalComp > 1e-6 ? compB / totalComp : 0.5;

            const sepAx = m.nx * m.overlap * pushA;
            const sepAy = m.ny * m.overlap * pushA;
            car.x -= sepAx;
            car.y -= sepAy;
            other.x += m.nx * m.overlap * pushB;
            other.y += m.ny * m.overlap * pushB;

            capA.ax -= sepAx;
            capA.ay -= sepAy;
            capA.bx -= sepAx;
            capA.by -= sepAy;

            this.recordCollided(car);
            this.recordCollided(other);

            const va = car.getWorldVelocity();
            const vb = other.getWorldVelocity();
            const velAlongNormal =
              (vb.vx - va.vx) * m.nx + (vb.vy - va.vy) * m.ny;
            const closingSpeed = velAlongNormal < 0 ? -velAlongNormal : 0;

            if (closingSpeed > 0) {
              const totalImpulse = (1 + restitution) * closingSpeed;
              car.applyImpact(
                -m.nx * totalImpulse * pushA,
                -m.ny * totalImpulse * pushA,
                m.contactX,
                m.contactY,
              );
              other.applyImpact(
                m.nx * totalImpulse * pushB,
                m.ny * totalImpulse * pushB,
                m.contactX,
                m.contactY,
              );

              if (closingSpeed > damageSpeedThreshold) {
                const dmg = Math.min(
                  maxImpactDamage,
                  (closingSpeed - damageSpeedThreshold) * damagePerSpeed,
                );
                car.applyDamage(dmg);
                other.applyDamage(dmg);
              }
            }

            // Tangential scraping friction so squeezing between cars bleeds off speed
            const tx = -m.ny;
            const ty = m.nx;
            const vt = (vb.vx - va.vx) * tx + (vb.vy - va.vy) * ty;
            const normalLoad = Math.max(closingSpeed, m.overlap * 30);
            const frictionMag = Math.min(
              Math.abs(vt),
              normalLoad * scrapingFriction,
            );
            if (frictionMag > 0.01) {
              const sign = vt >= 0 ? 1 : -1;
              car.applyLinearImpulse(
                tx * sign * frictionMag * pushA,
                ty * sign * frictionMag * pushA,
              );
              other.applyLinearImpulse(
                -tx * sign * frictionMag * pushB,
                -ty * sign * frictionMag * pushB,
              );
            }
          }
        }
      }
    }

    // 2nd pass: positional-only relaxation so shoved cars brace against parked neighbors
    for (let i = 0; i < this.collidedCars.length; i++) {
      const car = this.collidedCars[i];
      const carIsActive = car === player || car.isAwake();
      const capA = getCarCapsule(car);
      const centerAx = (capA.ax + capA.bx) * 0.5;
      const centerAy = (capA.ay + capA.by) * 0.5;
      const cellX = Math.floor(centerAx / cellSize);
      const cellY = Math.floor(centerAy / cellSize);

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cell = this.grid.get(this.cellKey(cellX + ox, cellY + oy));
          if (!cell) continue;

          for (let j = 0; j < cell.length; j++) {
            const other = cell[j];
            if (other === car) continue;

            const otherInPass = this.collidedIds.has(other.id);
            if (otherInPass && car.id > other.id) {
              continue;
            }

            const capB = getCarCapsule(other);
            const dx = (capB.ax + capB.bx) * 0.5 - centerAx;
            const dy = (capB.ay + capB.by) * 0.5 - centerAy;
            if (dx * dx + dy * dy >= broadPhaseDistSq) {
              continue;
            }

            const m = testCapsule(capA, capB);
            if (!m) continue;

            const otherIsActive = other === player || other.isAwake();
            const compA = positionalCompliance(car, m.nx, m.ny, !carIsActive);
            const compB = positionalCompliance(
              other,
              m.nx,
              m.ny,
              !otherIsActive,
            );
            const totalComp = compA + compB;
            const pushA = totalComp > 1e-6 ? compA / totalComp : 0.5;
            const pushB = totalComp > 1e-6 ? compB / totalComp : 0.5;

            const sepAx = m.nx * m.overlap * pushA;
            const sepAy = m.ny * m.overlap * pushA;
            car.x -= sepAx;
            car.y -= sepAy;
            other.x += m.nx * m.overlap * pushB;
            other.y += m.ny * m.overlap * pushB;

            capA.ax -= sepAx;
            capA.ay -= sepAy;
            capA.bx -= sepAx;
            capA.by -= sepAy;
          }
        }
      }
    }
  }

  resolvePersonsAgainstCars(persons: readonly Person[]): void {
    for (let i = 0; i < persons.length; i++) {
      const person = persons[i];
      if (!person.active || person.vehicle !== null) {
        continue;
      }

      for (let pass = 0; pass < 2; pass++) {
        let hitAny = false;
        const cellX = Math.floor(person.x / cellSize);
        const cellY = Math.floor(person.y / cellSize);

        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const cell = this.grid.get(this.cellKey(cellX + ox, cellY + oy));
            if (!cell) continue;
            for (let j = 0; j < cell.length; j++) {
              if (resolvePersonAgainstCar(person, cell[j])) {
                hitAny = true;
              }
            }
          }
        }

        if (!hitAny) {
          break;
        }
      }
    }
  }
}
