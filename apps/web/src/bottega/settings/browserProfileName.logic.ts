/**
 * [INPUT]: A proposed browser profile name and the profiles already on this device.
 * [OUTPUT]: The first available name, with a numeric suffix on collisions.
 * [POS]: Shared by the import preview and browser profile creation in Settings.
 * [PROTOCOL]: Update this header when making changes.
 */

export function nextBrowserProfileName(
  baseName: string,
  profiles: ReadonlyArray<{ readonly name: string }>,
): string {
  const taken = new Set(profiles.map((profile) => profile.name));
  let name = baseName;
  for (let index = 2; taken.has(name); index += 1) name = `${baseName} ${index}`;
  return name;
}
