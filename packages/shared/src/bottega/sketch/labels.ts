/**
 * [INPUT]: The current client's message resolver.
 * [OUTPUT]: Localized drawing controls and status messages for the editor.
 * [POS]: Supplies the same language to the browser and the offline native WebView.
 * [PROTOCOL]: Update this header when making changes.
 */
import { msg } from "gt-i18n";

export function sketchLabels(m: (message: string) => string) {
  return {
    "common.close": m(msg("Close")),
    "sketch.title": m(msg("Sketch")),
    "sketch.done": m(msg("Done")),
    "sketch.processing": m(msg("Saving sketch…")),
    "sketch.discardTitle": m(msg("Discard changes?")),
    "sketch.continueEditing": m(msg("Keep editing")),
    "sketch.discardChanges": m(msg("Discard changes")),
    "sketch.edit": m(msg("Edit sketch")),
    "sketch.select": m(msg("Select")),
    "sketch.pen": m(msg("Pen")),
    "sketch.text": m(msg("Text")),
    "sketch.shapeTool": m(msg("Shapes")),
    "sketch.eraser": m(msg("Eraser")),
    "sketch.undo": m(msg("Undo")),
    "sketch.redo": m(msg("Redo")),
    "sketch.delete": m(msg("Delete")),
    "sketch.canvas": m(msg("Sketch canvas")),
    "sketch.canvasHelp": m(msg("Draw with a pointer. Use the arrow keys to move the selection.")),
    "sketch.penWidth": m(msg("Pen width")),
    "sketch.eraserWidth": m(msg("Eraser diameter")),
    "sketch.color": m(msg("Color")),
    "sketch.customColor": m(msg("Custom color")),
    "sketch.sampleColor": m(msg("Pick from canvas")),
    "sketch.red": m(msg("Red")),
    "sketch.green": m(msg("Green")),
    "sketch.blue": m(msg("Blue")),
    "sketch.textInput": m(msg("Sketch text")),
    "sketch.busyErasing": m(msg("Finishing erasure…")),
    "sketch.historyTrimmed": m(msg("Earlier undo steps were cleared.")),
    "sketch.error": m(msg("Could not save the sketch. Try again.")),
    "sketch.sourceMissing": m(msg("Could not open the editable sketch.")),
    "sketch.ownerExpired": m(msg("This draft changed. Reopen the sketch.")),
    "sketch.attachmentLimit": m(msg("This message has reached the attachment limit.")),
    "sketch.imageTooLarge": m(msg("This sketch is too large to attach.")),
    "sketch.budget": m(msg("This edit is too large. Try a smaller selection.")),
    "sketch.workerFailed": m(msg("Could not finish erasing. Try again.")),
    "sketch.textOverflow": m(msg("The text extends beyond the canvas.")),
    "sketch.handle": m(msg("Resize")),
    "sketch.shape.line": m(msg("Line")),
    "sketch.shape.arrow": m(msg("Arrow")),
    "sketch.shape.rectangle": m(msg("Rectangle")),
    "sketch.shape.circle": m(msg("Circle")),
    "sketch.shape.triangle": m(msg("Triangle")),
    "sketch.shape.diamond": m(msg("Diamond")),
    "sketch.shape.star": m(msg("Star")),
    "sketch.shape.heart": m(msg("Heart")),
  };
}

export type SketchLabels = ReturnType<typeof sketchLabels>;
