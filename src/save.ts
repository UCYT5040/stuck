import type { Car, SerializedCar } from "./car";
import type { MusicDirector, SerializedDirector } from "./director";
import type { Person, SerializedPerson } from "./person";
import type { Road, SerializedRoad } from "./road";
import type { SerializedTraffic, TrafficManager } from "./traffic";

export const GLOBAL_SAVE_KEY = "stuck:global";
export const WORLD_SAVE_KEY = "stuck:world";
export const GLOBAL_SAVE_VERSION = 1;
export const WORLD_SAVE_VERSION = 2;

export interface Serializer<T, S> {
  serialize(value: T): S;
  apply(target: T, data: S): void;
}

export interface GlobalSaveData {
  version: number;
  introCompleted: boolean;
}

export interface WorldSaveData {
  version: number;
  savedAt: number;
  player: SerializedPerson;
  playerCar: SerializedCar;
  playerInCar: boolean;
  road: SerializedRoad;
  traffic: SerializedTraffic;
  director: SerializedDirector;
}

export interface WorldSerializable {
  player: Person;
  playerCar: Car;
  road: Road;
  traffic: TrafficManager;
  director: MusicDirector;
}

export const worldSerializer: Serializer<WorldSerializable, WorldSaveData> = {
  serialize(world: WorldSerializable): WorldSaveData {
    return {
      version: WORLD_SAVE_VERSION,
      savedAt: Date.now(),
      player: world.player.serialize(),
      playerCar: world.playerCar.serialize(),
      playerInCar: world.player.vehicle === world.playerCar,
      road: world.road.serialize(),
      traffic: world.traffic.serialize(),
      director: world.director.serialize(),
    };
  },
  apply(world: WorldSerializable, data: WorldSaveData): void {
    world.playerCar.applySerialized(data.playerCar);
    world.player.applySerialized(data.player);
    if (data.playerInCar) {
      world.player.enterCar(world.playerCar);
    } else if (world.player.vehicle === world.playerCar) {
      world.player.exitCar();
    }
    world.road.loadState(data.road);
    world.traffic.loadState(data.traffic);
    world.director.loadState(data.director);
  },
};

function defaultGlobalSave(): GlobalSaveData {
  return {
    version: GLOBAL_SAVE_VERSION,
    introCompleted: false,
  };
}

export function loadGlobalSave(): GlobalSaveData {
  try {
    const raw = localStorage.getItem(GLOBAL_SAVE_KEY);
    if (!raw) return defaultGlobalSave();
    const parsed = JSON.parse(raw) as Partial<GlobalSaveData>;
    if (parsed.version !== GLOBAL_SAVE_VERSION) {
      return defaultGlobalSave();
    }
    return {
      version: GLOBAL_SAVE_VERSION,
      introCompleted: Boolean(parsed.introCompleted),
    };
  } catch {
    return defaultGlobalSave();
  }
}

export function saveGlobalSave(data: GlobalSaveData): void {
  try {
    localStorage.setItem(GLOBAL_SAVE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}

export function updateGlobalSave(
  patch: Partial<Omit<GlobalSaveData, "version">>,
): GlobalSaveData {
  const next: GlobalSaveData = {
    ...loadGlobalSave(),
    ...patch,
    version: GLOBAL_SAVE_VERSION,
  };
  saveGlobalSave(next);
  return next;
}

export function loadWorldSave(): WorldSaveData | null {
  try {
    const raw = localStorage.getItem(WORLD_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorldSaveData>;
    if (
      parsed.version !== WORLD_SAVE_VERSION ||
      !parsed.player ||
      !parsed.playerCar ||
      typeof parsed.playerInCar !== "boolean" ||
      !parsed.road ||
      !parsed.traffic ||
      !Array.isArray(parsed.traffic.npcs) ||
      !parsed.director
    ) {
      return null;
    }
    return parsed as WorldSaveData;
  } catch {
    return null;
  }
}

export function saveWorldSave(data: WorldSaveData): void {
  try {
    localStorage.setItem(WORLD_SAVE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}

export function clearWorldSave(): void {
  try {
    localStorage.removeItem(WORLD_SAVE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function clearAllSaves(): void {
  try {
    localStorage.removeItem(GLOBAL_SAVE_KEY);
    localStorage.removeItem(WORLD_SAVE_KEY);
  } catch {
    // Ignore storage failures.
  }
}
