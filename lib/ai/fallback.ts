
import { AIError, type AIProvider, type AIRequest } from "./provider";

/** Tries configured providers in order and falls through on provider failures. */
export class FallbackProvider implements AIProvider {
  private lastUsedProvider: string | null = null;

  readonly supportsVision: boolean;

  constructor(private readonly providers: readonly AIProvider[]) {
    this.supportsVision = providers.some(
      (provider) => provider.supportsVision === true
    );
  }

  get name(): string {
    return this.providers.map((provider) => provider.name).join(" → ") || "fallback";
  }

  get model(): string {
    return this.providers
      .map((provider) => `${provider.name}:${provider.model}`)
      .join(" → ");
  }

  /** Returns the provider/model that most recently answered successfully. */
  lastUsed(): string | null {
    return this.lastUsedProvider;
  }

  async completeText(req: AIRequest): Promise<string> {
    this.lastUsedProvider = null;

    if (this.providers.length === 0) {
      throw new AIError("No AI provider is configured.", "not_configured");
    }

    if (req.image && !this.supportsVision) {
      throw new AIError(
        "No configured AI provider supports image input. Add a Gemini key (GEMINI_API_KEY) to enable screenshot extraction.",
        "provider"
      );
    }

    let lastError: AIError | null = null;

    for (const provider of this.providers) {
      // Do not send screenshots to providers that cannot process images.
      if (req.image && provider.supportsVision !== true) {
        continue;
      }

      try {
        const result = await provider.completeText(req);

        if (result.trim()) {
          this.lastUsedProvider = `${provider.name}:${provider.model}`;
          return result;
        }

        lastError = new AIError(
          `${provider.name} returned an empty response.`,
          "provider"
        );
      } catch (error) {
        // Only provider errors should trigger fallback.
        // Programmer errors must remain visible.
        if (!(error instanceof AIError)) {
          throw error;
        }

        lastError = error;
      }
    }

    if (lastError) {
      throw lastError;
    }

    throw new AIError("All configured AI providers failed.", "provider");
  }
}
