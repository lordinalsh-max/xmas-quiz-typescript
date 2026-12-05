/**
 * Runs once before the integration project. Checks DynamoDB Local is reachable so a missing
 * container produces one clear error instead of dozens of timeouts.
 */
export default async function globalSetup(): Promise<void> {
  const endpoint = process.env['DYNAMODB_ENDPOINT'] ?? 'http://localhost:8000';
  const deadline = Date.now() + 20_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      // DynamoDB Local answers an unsigned GET with HTTP 400 — any response means it's up.
      await fetch(endpoint);
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(
    `DynamoDB Local is not reachable at ${endpoint}. Start it with: docker compose up -d dynamodb\n` +
      `(last error: ${String(lastError)})`,
  );
}
