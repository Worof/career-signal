
import { AIError, type AIProvider, type AIRequest } from "./provider";
import { postJSON } from "./http";

export interface OpenAICompatibleOptions {
    name: string;
    baseUrl: string;
    model: string;
    apiKey?: string;
    supportsVision?: boolean;
    jsonMode?: boolean;
    extraHeaders?: Record<string, string>;
}

type ChatCompletionResponse = {
    choices?: Array<{
        message?: {
            content?: string | Array<{ type?: string; text?: string }> | null;
        };
    }>;
};

/** Adapter for Groq, OpenRouter and OpenAI-compatible local servers such as Ollama. */
export class OpenAICompatibleProvider implements AIProvider {
    readonly name: string;
    readonly model: string;
    readonly supportsVision: boolean;

    private readonly baseUrl: string;
    private readonly apiKey?: string;
    private readonly jsonMode: boolean;
    private readonly extraHeaders: Record<string, string>;

    constructor(options: OpenAICompatibleOptions) {
        this.name = options.name;
        this.model = options.model;
        this.baseUrl = options.baseUrl.replace(/\/+$/, "");
        this.apiKey = options.apiKey;
        this.supportsVision = options.supportsVision ?? false;
        this.jsonMode = options.jsonMode ?? false;
        this.extraHeaders = options.extraHeaders ?? {};
    }

    async completeText(req: AIRequest): Promise<string> {
        if (req.image && !this.supportsVision) {
            throw new AIError(
                `${this.name} is configured as a text-only provider.`,
                "provider",
            );
        }

        const userContent:
            | string
            | Array<Record<string, unknown>> = req.image
                ? [
                    {
                        type: "image_url",
                        image_url: {
                            url: `data:${req.image.mediaType};base64,${req.image.base64}`,
                        },
                    },
                    {
                        type: "text",
                        text: req.user,
                    },
                ]
                : req.user;

        const body: Record<string, unknown> = {
            model: this.model,
            messages: [
                {
                    role: "system",
                    content: req.system,
                },
                {
                    role: "user",
                    content: userContent,
                },
            ],
            max_tokens: req.maxTokens ?? 1500,
        };

        if (this.jsonMode) {
            body.response_format = { type: "json_object" };
        }

        const headers: Record<string, string> = {
            ...this.extraHeaders,
        };

        // Ollama can work without an API key.
        if (this.apiKey) {
            headers.authorization = `Bearer ${this.apiKey}`;
        }

        const raw = await postJSON(
            `${this.baseUrl}/chat/completions`,
            {
                headers,
                body,
                timeoutMs: req.timeoutMs,
                providerLabel: this.name,
            },
        );

        const response = raw as ChatCompletionResponse;
        const content = response.choices?.[0]?.message?.content;

        const text =
            typeof content === "string"
                ? content.trim()
                : Array.isArray(content)
                    ? content
                        .map((part) => part.text ?? "")
                        .join("\n")
                        .trim()
                    : "";

        if (!text) {
            throw new AIError(
                `${this.name} returned an empty response.`,
                "provider",
            );
        }

        return text;
    }
}
