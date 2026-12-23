export { GpsApp } from "./gps";
export { PecrApp } from "./pecr";
export { TxtApp } from "./txt";
export { createDefaultPhoneState, renderPlaceholderApp } from "./types";
export type {
  AppId,
  GpsState,
  PecrState,
  PhoneApp,
  PhoneContext,
  PhoneScreenRect,
  PhoneState,
  TxtState,
} from "./types";

import { GpsApp } from "./gps";
import { PecrApp } from "./pecr";
import { TxtApp } from "./txt";
import type { PhoneApp, PhoneContext, PhoneState } from "./types";

export function createPhoneApps(
  state: PhoneState,
  context: PhoneContext,
): PhoneApp[] {
  return [new GpsApp(state, context), new PecrApp(state), new TxtApp(state)];
}
