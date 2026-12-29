/**
 * [INPUT]: File sizes in decimal megabytes, connection speed in megabits per second.
 * [OUTPUT]: Shared sheet calculations and the example data for the charts and simulator.
 * [POS]: Weekend Atlas on the All-in-one feature page.
 * [PROTOCOL]: Update this header when making changes.
 */

export const trails = ["Pine Loop", "River Walk", "Lookout Trail", "Lake Circuit", "Fern Path"];
// Map, elevation and photos, in the same order as columns B–D.
export const initialRows = [
  [14.2, 8.6, 10],
  [9.4, 2.3, 6.2],
  [21.3, 6.7, 12.4],
  [16.8, 4.1, 8.7],
  [7.1, 1.8, 4.4],
];

export function total(values: number[]) {
  return values.reduce((sum, n) => sum + Math.round(n * 10), 0) / 10;
}

export function duration(mb: number, mbps: number) {
  const seconds = Math.round((mb * 8) / mbps);
  if (mb > 0 && !seconds) return "<1s";
  if (seconds < 60) return seconds + "s";
  return Math.floor(seconds / 60) + "m" + (seconds % 60 ? " " + (seconds % 60) + "s" : "");
}

const wifi = [800, 620, 558, 528],
  cellular = [600, 450, 240, 198];
export const sessions = [wifi.map((n, i) => n + cellular[i]), wifi, cellular];
export function biggestDrop(counts: number[]) {
  const losses = counts.slice(1).map((n, i) => 1 - n / counts[i]);
  return losses.indexOf(Math.max(...losses)) + 1;
}
