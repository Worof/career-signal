
import { AIError, type AIProvider, type AIRequest } from "./provider";
import { postJSON } from "./http";

type GeminiResponse = {
    candidates?: Array<{
        content?: {
            parts?: Array<{ text?: string }>;
        };
    }>;
};

/** Google Gemini provider using the generateContent REST endpoint. */
export class GeminiProvider implements AIProvider {
    readonly name = "gemini";
    readonly supportsVision = true;

    constructor(
        private readonly apiKey: string,
        readonly model: string,
    ) { }

    async completeText(req: AIRequest): Promise<string> {
        const parts: Array<Record<string, unknown>> = [];

        // Put the image first when one is supplied.
        if (req.image) {
            parts.push({
                inline_data: {
                    mime_type: req.image.mediaType,
                    data: req.image.base64,
                },
            });
        }

        parts.push({ text: req.user });

        const modelId = this.model.replace(/^models\//, "");
        const endpoint =
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;

        const body = {
            system_instruction: {
                parts: [{ text: req.system }],
            },
            contents: [
                {
                    role: "user",
                    parts,
                },
            ],
            generationConfig: {
                maxOutputTokens: req.maxTokens ?? 1500,
                responseMimeType: "application/json",
            },
        };

        const raw = await postJSON(endpoint, {
            headers: {
                "x-goog-api-key": this.apiKey,
            },
            body,
            timeoutMs: req.timeoutMs,
            providerLabel: "Gemini",
        });

        const response = raw as GeminiResponse;

        const text = (response.candidates ?? [])
            .flatMap((candidate) => candidate.content?.parts ?? [])
            .map((part) => part.text ?? "")
            .join("\n")
            .trim();

        if (!text) {
            throw new AIError(
                "Gemini returned no text. The response may have been blocked or truncated.",
                "provider",
            );
        }

        return text;
    }
}
