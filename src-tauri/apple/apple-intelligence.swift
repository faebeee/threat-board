// Lets the app use Apple's on-device language model, which only has a Swift interface.
// Reads {"instructions", "prompt"} from standard input and answers with JSON. The model runs on this
// Mac; this program opens no network connection.
import Foundation
#if canImport(FoundationModels)
import FoundationModels

@available(macOS 26.0, *)
@Generable struct Point {
  @Guide(description: "Number of the fact this point is about")
  var fact: Int
  @Guide(description: "One plain sentence for the developer, based only on that fact")
  var text: String
}
@available(macOS 26.0, *)
@Generable struct Brief {
  @Guide(description: "One specific sentence about the most important fact, not a title")
  var headline: String
  @Guide(description: "One point for every fact, in the same order", .maximumCount(8))
  var points: [Point]
}
#endif

struct Ask: Decodable { var instructions: String; var prompt: String }

func out(_ o: [String: Any]) { FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: o)) }

@main struct Main {
  static func main() async {
    #if canImport(FoundationModels)
    guard #available(macOS 26.0, *) else { return out(["available": false, "reason": "Needs macOS 26 or later"]) }
    let model = SystemLanguageModel(guardrails: .permissiveContentTransformations)
    switch model.availability {
    case .available: break
    case .unavailable(let why):
      let reason = switch why {
      case .deviceNotEligible: "This Mac does not support Apple Intelligence"
      case .appleIntelligenceNotEnabled: "Apple Intelligence is turned off in System Settings"
      case .modelNotReady: "Apple Intelligence is still downloading its model"
      @unknown default: "Apple Intelligence is not available"
      }
      return out(["available": false, "reason": reason])
    }
    if CommandLine.arguments.contains("--check") { return out(["available": true]) }
    do {
      let ask = try JSONDecoder().decode(Ask.self, from: FileHandle.standardInput.readDataToEndOfFile())
      let session = LanguageModelSession(model: model, instructions: ask.instructions)
      let r = try await session.respond(to: ask.prompt, generating: Brief.self, options: GenerationOptions(temperature: 0.2))
      out(["available": true, "headline": r.content.headline, "points": r.content.points.map { ["fact": $0.fact, "text": $0.text] as [String: Any] }])
    } catch { out(["available": true, "error": "\(error.localizedDescription)"]) }
    #else
    out(["available": false, "reason": "This build has no Apple Intelligence support"])
    #endif
  }
}
