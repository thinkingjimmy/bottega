/**
 * [INPUT]: Thumb movement and a stream of speech hypotheses.
 * [OUTPUT]: Regression coverage for cancellation, corrections and repeated samples.
 * [POS]: Tests how the composer shows and discards unfinished speech.
 * [PROTOCOL]: Update this header when making changes.
 */
import { expect, it } from "vite-plus/test";
import { DictationPreview, shouldDiscardDictation } from "./dictation.logic";

it("highlights just the new words when the recognizer repeats the whole sentence", () => {
  const preview = new DictationPreview();
  preview.update({ stable: "", pending: "Make" });
  preview.update({ stable: "", pending: "Make a plan" });
  const reading = preview.getSnapshot();
  expect(reading).toEqual({ stable: "Make", pending: " a plan" });
  preview.update({ stable: "", pending: "Make a plan" });
  expect(preview.getSnapshot()).toBe(reading);
  preview.update({ stable: "", pending: "Make a map" });
  expect(preview.getSnapshot()).toEqual({ stable: "", pending: "Make a map" });
  preview.update(null);
  preview.update({ stable: "", pending: "Make a map today" });
  expect(preview.getSnapshot()?.stable).toBe("");
});

it("holds cancellation through a small wobble and resumes on a deliberate return", () => {
  let discarding = false;
  const states = [0, 59, 60, 57, 36, 35, 37, -12].map((distance) => {
    discarding = shouldDiscardDictation(distance, discarding);
    return discarding;
  });
  expect(states).toEqual([false, false, true, true, true, false, false, false]);
});
