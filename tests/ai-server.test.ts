import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiConfigured, AiUnavailableError, askModel, resetAiClient } from "@/lib/aiServer";

const mocks = vi.hoisted(() => ({ send: vi.fn(), clientConfigs: [] as unknown[] }));
vi.mock("@aws-sdk/client-bedrock-runtime", () => ({
  BedrockRuntimeClient: class { constructor(config: unknown) { mocks.clientConfigs.push(config); } send = mocks.send; },
  ConverseCommand: class { constructor(public input: Record<string, unknown>) {} },
}));

beforeEach(() => {
  vi.unstubAllEnvs();
  mocks.send.mockReset();
  mocks.clientConfigs.length = 0;
  resetAiClient();
});

describe("AI configuration", () => {
  it("is off unless a model id is set, and can be switched off explicitly", () => {
    expect(aiConfigured()).toBe(false);
    vi.stubEnv("AI_MODEL_ID", "  ");
    expect(aiConfigured()).toBe(false);
    vi.stubEnv("AI_MODEL_ID", "some.model-v1:0");
    expect(aiConfigured()).toBe(true);
    vi.stubEnv("AI_ENABLED", "false");
    expect(aiConfigured()).toBe(false);
  });
});

describe("Bedrock call", () => {
  it("refuses to run when AI is not enabled", async () => {
    await expect(askModel({ system: "s", text: "t" })).rejects.toBeInstanceOf(AiUnavailableError);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("sends a deterministic, bounded request with the system prompt, the text and an optional image", async () => {
    vi.stubEnv("AI_MODEL_ID", "some.model-v1:0");
    vi.stubEnv("AI_REGION", "eu-west-1");
    mocks.send.mockResolvedValue({ output: { message: { content: [{ text: '{"ok":' }, { text: "true}" }] } } });
    const bytes = new Uint8Array([9, 8, 7]);

    const reply = await askModel({ system: "SYSTEM", text: "USER", image: { bytes, format: "jpeg" } });

    expect(reply).toBe('{"ok":true}');
    const command = mocks.send.mock.calls[0][0] as { input: Record<string, unknown> };
    expect(command.input).toMatchObject({
      modelId: "some.model-v1:0", system: [{ text: "SYSTEM" }], inferenceConfig: { maxTokens: 700, temperature: 0 },
      messages: [{ role: "user", content: [{ image: { format: "jpeg", source: { bytes } } }, { text: "USER" }] }],
    });
    expect(mocks.send.mock.calls[0][1]).toMatchObject({ abortSignal: expect.anything() });
    expect(mocks.clientConfigs[0]).toEqual({ region: "eu-west-1" });
  });

  it("omits the image block for text-only requests and reuses one client", async () => {
    vi.stubEnv("AI_MODEL_ID", "some.model-v1:0");
    mocks.send.mockResolvedValue({ output: { message: { content: [{ text: "{}" }] } } });
    await askModel({ system: "S", text: "T" });
    await askModel({ system: "S", text: "T" });
    expect(((mocks.send.mock.calls[0][0] as { input: { messages: Array<{ content: unknown[] }> } }).input.messages[0].content)).toEqual([{ text: "T" }]);
    expect(mocks.clientConfigs).toHaveLength(1);
    expect(mocks.clientConfigs[0]).toEqual({ region: "us-east-1" });
  });

  it("treats an empty or non-text reply as a failure instead of passing silence along", async () => {
    vi.stubEnv("AI_MODEL_ID", "some.model-v1:0");
    mocks.send.mockResolvedValue({ output: { message: { content: [{ image: {} }] } } });
    await expect(askModel({ system: "S", text: "T" })).rejects.toThrow("no text");
    mocks.send.mockResolvedValue({});
    await expect(askModel({ system: "S", text: "T" })).rejects.toThrow("no text");
  });
});
