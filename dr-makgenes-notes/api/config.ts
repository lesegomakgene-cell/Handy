import { accountsOn, env, json } from "./_guard";

export const config = { runtime: "edge" };

/**
 * Which services the practice provides, so doctors need no keys of their own,
 * and whether doctors need an access code to use them.
 */
export default function handler(): Response {
  return json({
    claude: !!env("ANTHROPIC_API_KEY"),
    google: !!env("GOOGLE_API_KEY"),
    azure: !!env("AZURE_SPEECH_KEY"),
    accounts: accountsOn(),
  });
}
