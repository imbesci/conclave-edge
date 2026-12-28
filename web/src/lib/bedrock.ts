// Core (model_pool.py) and the agents service (bedrock-models.ts) check the same shapes.
const ID = String.raw`[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::[a-z0-9]+)*`;
const ID_RE = new RegExp(`^${ID}$`);
const ARN_RE = new RegExp(
  String.raw`^arn:aws(?:-[a-z]+)*:bedrock:[a-z]{2,4}(?:-[a-z]+)+-[0-9]{1,2}:` +
    `(?::foundation-model/${ID}` +
    String.raw`|[0-9]{12}:(?:inference-profile/[A-Za-z0-9.:-]+` +
    String.raw`|(?<opaque>application-inference-profile/[A-Za-z0-9.:-]+|(?:provisioned-model|custom-model-deployment)/[a-z0-9]{12})))$`,
);

export const isBedrockArn = (id: string) => id.startsWith("arn:");

/** An ARN that doesn't say which model it runs. */
export const hidesItsModel = (id: string) => Boolean(ARN_RE.exec(id)?.groups?.opaque);

export function bedrockIdProblem(id: string): string | null {
  if (ID_RE.test(id) || ARN_RE.test(id)) return null;
  if (!isBedrockArn(id)) return "Use a Bedrock model ID, such as us.anthropic.claude-sonnet-4-6, or a full ARN.";
  if (/:(?:imported-model|custom-model)\//.test(id))
    return "Conclave can't call this kind of ARN. For a custom model, use the ARN of its deployment or provisioned model.";
  return "This ARN isn't complete. Use the full ARN of a foundation model, inference profile, application inference profile, provisioned model or custom model deployment.";
}

/** Why the base model given for `id` can't be saved, or null. Only an ARN that hides its model has one, and needs it. */
export function baseModelProblem(id: string, base: string): string | null {
  if (!hidesItsModel(id) || ID_RE.test(base)) return null;
  return base
    ? "Enter the base model as a model ID, such as anthropic.claude-sonnet-4-6."
    : "This ARN doesn't say which model it runs. Enter its base model ID, so its limits and its cost are known.";
}
