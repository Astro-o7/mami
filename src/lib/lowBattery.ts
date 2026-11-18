/** Below this, without a charger, the map suggests 2D instead of 3D. */
export const LOW_BATTERY = 50;
export const lowBatteryTip = (b: { level: number; charging: boolean }) => !b.charging && b.level < LOW_BATTERY;
