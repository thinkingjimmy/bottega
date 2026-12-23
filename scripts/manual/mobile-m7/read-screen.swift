/**
 * [INPUT]: A screenshot of the dedicated iOS simulator.
 * [OUTPUT]: Recognized English text with normalized centers relative to the top left.
 * [POS]: Fallback for native sheet rows omitted from the accessibility hierarchy.
 * [PROTOCOL]: Update this header when making changes.
 */

import Foundation
import Vision

struct Line: Encodable {
    let text: String
    let x: Double
    let y: Double
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["en-US"]
request.usesLanguageCorrection = false
let image = URL(fileURLWithPath: CommandLine.arguments[1])
try VNImageRequestHandler(url: image).perform([request])
let lines: [Line] = (request.results ?? []).compactMap { observation in
    guard let result = observation.topCandidates(1).first else { return nil }
    let frame = observation.boundingBox
    return Line(text: result.string, x: frame.midX, y: 1 - frame.midY)
}
FileHandle.standardOutput.write(try JSONEncoder().encode(lines))
