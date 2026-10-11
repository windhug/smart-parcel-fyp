export function mockDeviceEventsEnabled(
  nodeEnvironment: string | undefined,
  enableFlag: string | undefined,
): boolean {
  const isDevelopmentOrTest = nodeEnvironment === "development" || nodeEnvironment === "test";
  return isDevelopmentOrTest && enableFlag === "true";
}
