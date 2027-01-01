/** A turn whose history holds this text hits a provider limit that resets in two hours. */
export const PROVIDER_LIMIT_PROMPT = "Scratch provider limit fixture";
/** The same limit, reported so that bb queues its own retry. */
export const RETRIED_LIMIT_PROMPT = `${PROVIDER_LIMIT_PROMPT}, retried`;

/** Wait for the provider's turn before stopping it. A stop during provisioning can miss it. */
export async function finishFixtureTurn(cli, id, whileRunning) {
  await cli(["thread", "wait", id, "--event", "turn/started", "--timeout", "30s"]);
  try {
    await whileRunning?.();
  } finally {
    await cli(["thread", "stop", id]);
  }
  await cli(["thread", "wait", id, "--status", "idle", "--timeout", "30s"]);
  const { thread } = await cli(["thread", "get", id]);
  if (!thread.environmentId || thread.queuedMessageCount !== 0) throw new Error("Idle fixture is not initialized");
  const events = await cli(["thread", "log", id]);
  const unexpected = events.filter((event) => {
    if (event.type.startsWith("item/")) return true;
    if (!event.type.startsWith("provider/")) return false;
    return (
      event.type !== "provider/warning" &&
      event.type !== "provider/rateLimits/updated" &&
      !(event.type === "provider/unhandled" && event.data.rawType === "account/updated")
    );
  });
  if (unexpected.length) {
    throw new Error(
      `Fixture unexpectedly produced agent output or provider errors: ${unexpected.map((e) => e.type).join(", ")}`,
    );
  }
}
